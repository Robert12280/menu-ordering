import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createServerClient } from "@supabase/ssr";
import {
  createClient,
  type RealtimeChannel,
  type Session,
  type SupabaseClient,
} from "@supabase/supabase-js";
import {
  buildLoadReport,
  type MutationConfirmation,
  type MutationObservation,
} from "./lib/load-report";
import {
  createCoalescedTrigger,
  type CoalescedTrigger,
  shouldDropInvalidation,
} from "./lib/load-simulation";
import { waitForRpcSchema } from "./e2e-host-harness.mjs";
import type { RoomSnapshot } from "../src/features/rooms/domain/room-snapshot";
import type { Database } from "../src/types/database";

const CLIENT_COUNT = 20;
const MUTATIONS_PER_CLIENT = 5;
const APP_PORT = Number(process.env.LOAD_APP_PORT ?? "3100");
const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
const SIMULATED_RTT_MS = readNonnegativeNumber("SIMULATED_RTT_MS", 0);
const SIMULATED_PACKET_LOSS = readProbability("SIMULATED_PACKET_LOSS", 0);
const REPORT_PATH = resolve("artifacts/load-room/report.json");
const CATEGORY_ID = "81000000-0000-4000-8000-000000000001";
const ITEM_ID = "82000000-0000-4000-8000-000000000002";
const GROUP_ID = "83000000-0000-4000-8000-000000000003";
const OPTION_ID = "84000000-0000-4000-8000-000000000004";

interface LocalEnvironment {
  apiUrl: string;
  publishableKey: string;
  secretKey: string;
}

interface JoinedClient {
  clientId: string;
  participantId: string;
  jar: CookieJar;
  realtime: SupabaseClient<Database>;
  channel?: RealtimeChannel;
  latestSnapshot?: RoomSnapshot;
  invalidation?: CoalescedTrigger;
  refreshTail: Promise<void>;
}

interface AuthenticatedSession {
  session: Session;
  userId: string;
}

class CookieJar {
  readonly values = new Map<string, string>();

  absorb(response: Response) {
    const getSetCookie = (
      response.headers as Headers & { getSetCookie?: () => string[] }
    ).getSetCookie;
    const headers = getSetCookie?.call(response.headers) ??
      (response.headers.get("set-cookie")
        ? [response.headers.get("set-cookie")!]
        : []);
    for (const header of headers) {
      const pair = header.split(";", 1)[0];
      const separator = pair?.indexOf("=") ?? -1;
      if (!pair || separator <= 0) continue;
      this.values.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
  }

  header() {
    return [...this.values].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  getAll() {
    return [...this.values].map(([name, value]) => ({ name, value }));
  }

  setAll(cookies: { name: string; value: string }[]) {
    for (const { name, value } of cookies) this.values.set(name, value);
  }
}

function readNonnegativeNumber(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a nonnegative number`);
  }
  return value;
}

function readProbability(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${name} must be between 0 and 1`);
  }
  return value;
}

function parseStatus(output: string): LocalEnvironment {
  const values = Object.fromEntries(
    output
      .split(/\r?\n/u)
      .map((line) => line.match(/^([A-Z][A-Z0-9_]*)="(.*)"$/u))
      .filter((match): match is RegExpMatchArray => match !== null)
      .map((match) => [match[1], match[2]]),
  );
  const apiUrl = values.API_URL;
  const publishableKey = values.PUBLISHABLE_KEY ?? values.ANON_KEY;
  const secretKey = values.SECRET_KEY ?? values.SERVICE_ROLE_KEY;
  if (!apiUrl || !publishableKey || !secretKey) {
    throw new Error("Local Supabase status did not provide API URL and test keys");
  }
  const hostname = new URL(apiUrl).hostname;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(hostname)) {
    throw new Error("Load test refuses to use a non-local Supabase instance");
  }
  return { apiUrl, publishableKey, secretKey };
}

function supabaseCommand(args: string[], capture = false) {
  return execFileSync("npm", ["run", "supabase", "--", ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" },
    stdio: capture ? "pipe" : "inherit",
  });
}

async function waitFor(
  description: string,
  probe: () => Promise<boolean>,
  timeoutMs = 60_000,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await probe()) return;
    } catch {
      // Services may reset connections while becoming ready.
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function stopProcess(child: ChildProcess | undefined) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
  await Promise.race([
    new Promise<void>((resolveExit) => child.once("exit", () => resolveExit())),
    sleep(3_000).then(() => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // Process already exited.
      }
    }),
  ]);
}

function startApplication(environment: LocalEnvironment) {
  const child = spawn(
    "npm",
    ["run", "dev", "--", "--hostname", "127.0.0.1", "--port", String(APP_PORT)],
    {
      cwd: process.cwd(),
      detached: true,
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: environment.apiUrl,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: environment.publishableKey,
        SUPABASE_SECRET_KEY: environment.secretKey,
        RATE_LIMIT_HMAC_SECRET: "local-load-rate-limit-secret",
        APP_INTERNAL_URL: APP_ORIGIN,
        RECOGNITION_WORKER_SECRET: "local-load-worker-secret",
        MENU_EXTRACTOR: "fake",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on("data", (chunk: Buffer) => {
      output = `${output}${chunk.toString()}`.slice(-8_000);
    });
  }
  child.once("exit", (code) => {
    if (code && code !== 0) process.stderr.write(output);
  });
  return child;
}

async function appRequest(
  jar: CookieJar,
  path: string,
  init: RequestInit = {},
) {
  if (SIMULATED_RTT_MS > 0 && init.method && init.method !== "GET") {
    await sleep(SIMULATED_RTT_MS);
  }
  const headers = new Headers(init.headers);
  const cookie = jar.header();
  if (cookie) headers.set("cookie", cookie);
  const response = await fetch(`${APP_ORIGIN}${path}`, { ...init, headers });
  jar.absorb(response);
  return response;
}

async function jsonResponse<T>(response: Response, context: string): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`${context} failed with HTTP ${response.status}: ${JSON.stringify(body)}`);
  }
  return body as T;
}

async function sessionFromJar(
  environment: LocalEnvironment,
  jar: CookieJar,
): Promise<AuthenticatedSession> {
  const client = createServerClient<Database>(
    environment.apiUrl,
    environment.publishableKey,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: (cookies) => jar.setAll(cookies),
      },
    },
  );
  const [{ data: userData, error: userError }, { data, error }] =
    await Promise.all([client.auth.getUser(), client.auth.getSession()]);
  if (userError || !userData.user || error || !data.session) {
    throw new Error("Anonymous session cookie was not established");
  }
  return { session: data.session, userId: userData.user.id };
}

async function realtimeClient(
  environment: LocalEnvironment,
  session: Session,
) {
  const client = createClient<Database>(
    environment.apiUrl,
    environment.publishableKey,
    {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
      },
    },
  );
  const { error } = await client.auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  if (error) throw error;
  client.realtime.setAuth(session.access_token);
  return client;
}

function assertUuid(value: string, label: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) {
    throw new Error(`${label} is not a UUID`);
  }
  return value;
}

function localSql(statement: string) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_menu-ordering-mvp",
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      statement,
    ],
    { encoding: "utf8" },
  ).trim();
}

function seedPublishedRoom(roomIdInput: string, hostUserIdInput: string) {
  const roomId = assertUuid(roomIdInput, "room ID");
  const hostUserId = assertUuid(hostUserIdInput, "host user ID");
  const snapshot = {
    schemaVersion: 1,
    roomId,
    version: 1,
    status: "open",
    categories: [
      {
        id: CATEGORY_ID,
        name: "飲料",
        position: 0,
        items: [
          {
            id: ITEM_ID,
            name: "紅茶",
            description: "負載測試品項",
            basePriceTwd: 60,
            position: 0,
            optionGroups: [
              {
                id: GROUP_ID,
                name: "容量",
                minSelect: 1,
                maxSelect: 1,
                position: 0,
                options: [
                  {
                    id: OPTION_ID,
                    name: "標準",
                    priceDeltaTwd: 0,
                    position: 0,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const snapshotJson = JSON.stringify(snapshot).replaceAll("'", "''");
  const result = localSql(`
    begin;
    update public.rooms set status = 'open' where id = '${roomId}'::uuid;
    update public.participants
      set nickname = '使用者01', nickname_key = '使用者01'
      where room_id = '${roomId}'::uuid and user_id = '${hostUserId}'::uuid;
    insert into public.categories (id, room_id, name, position)
      values ('${CATEGORY_ID}', '${roomId}', '飲料', 0);
    insert into public.menu_items
      (id, room_id, category_id, name, description, base_price_twd, position)
      values (
        '${ITEM_ID}', '${roomId}', '${CATEGORY_ID}',
        '紅茶', '負載測試品項', 60, 0
      );
    insert into public.option_groups
      (id, room_id, menu_item_id, name, min_select, max_select, position)
      values ('${GROUP_ID}', '${roomId}', '${ITEM_ID}', '容量', 1, 1, 0);
    insert into public.menu_options
      (id, room_id, option_group_id, name, price_delta_twd, position)
      values ('${OPTION_ID}', '${roomId}', '${GROUP_ID}', '標準', 0, 0);
    insert into public.published_menu_snapshots (room_id, menu_version, snapshot)
      values ('${roomId}', 1, '${snapshotJson}'::jsonb);
    commit;
    select code from public.rooms where id = '${roomId}'::uuid;
  `);
  const roomCode = result.split("\n").at(-1);
  if (!roomCode) throw new Error("Fixture room code was unavailable");
  return roomCode;
}

function mutationId(clientIndex: number, mutationIndex: number) {
  const suffix = String(clientIndex * 100 + mutationIndex).padStart(12, "0");
  return `90000000-0000-4000-8000-${suffix}`;
}

function broadcastRoomVersion(value: unknown) {
  if (typeof value !== "object" || value === null) return 0;
  const payload = (value as { payload?: unknown }).payload;
  if (typeof payload !== "object" || payload === null) return 0;
  const version = (payload as { version?: unknown }).version;
  return typeof version === "number" && Number.isSafeInteger(version)
    ? version
    : 0;
}

async function runScenario(environment: LocalEnvironment) {
  const hostJar = new CookieJar();
  const created = await jsonResponse<{ roomId: string }>(
    await appRequest(hostJar, "/api/rooms", { method: "POST" }),
    "room creation",
  );
  const hostAuth = await sessionFromJar(environment, hostJar);
  const roomCode = seedPublishedRoom(
    created.roomId,
    hostAuth.userId,
  );

  const clients: JoinedClient[] = [];
  const hostRealtime = await realtimeClient(environment, hostAuth.session);
  const hostParticipantId = localSql(`
    select id from public.participants
    where room_id = '${assertUuid(created.roomId, "room ID")}'::uuid
      and user_id = '${assertUuid(hostAuth.userId, "host user ID")}'::uuid;
  `);
  if (!hostParticipantId) throw new Error("Host participant was unavailable");
  clients.push({
    clientId: "client-01",
    participantId: hostParticipantId,
    jar: hostJar,
    realtime: hostRealtime,
    refreshTail: Promise.resolve(),
  });

  for (let index = 2; index <= CLIENT_COUNT; index += 1) {
    const jar = new CookieJar();
    const joined = await jsonResponse<{ participantId: string }>(
      await appRequest(jar, "/api/join", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: APP_ORIGIN,
        },
        body: JSON.stringify({
          nickname: `使用者${String(index).padStart(2, "0")}`,
          roomCode,
        }),
      }),
      `join client ${index}`,
    );
    const auth = await sessionFromJar(environment, jar);
    clients.push({
      clientId: `client-${String(index).padStart(2, "0")}`,
      participantId: joined.participantId,
      jar,
      realtime: await realtimeClient(environment, auth.session),
      refreshTail: Promise.resolve(),
    });
  }

  const expectedByParticipant = new Map(
    clients.map((client, clientIndex) => [
      client.participantId,
      Array.from({ length: MUTATIONS_PER_CLIENT }, (_, mutationIndex) => ({
        mutationId: mutationId(clientIndex + 1, mutationIndex + 1),
        quantity: mutationIndex + 1,
      })),
    ]),
  );
  const expectedMutationIds = [...expectedByParticipant.values()]
    .flat()
    .map(({ mutationId: id }) => id);
  const confirmations: MutationConfirmation[] = [];
  const observations: MutationObservation[] = [];
  const observedKeys = new Set<string>();

  const recordSnapshot = (
    client: JoinedClient,
    snapshot: RoomSnapshot,
    observedAtMs: number,
  ) => {
    client.latestSnapshot = snapshot;
    const quantities = new Map(
      snapshot.orderLines.map((line) => [line.participantId, line.quantity]),
    );
    for (const [participantId, mutations] of expectedByParticipant) {
      const quantity = quantities.get(participantId) ?? 0;
      for (const mutation of mutations) {
        if (mutation.quantity > quantity) continue;
        const key = `${client.clientId}\0${mutation.mutationId}`;
        if (observedKeys.has(key)) continue;
        observedKeys.add(key);
        observations.push({
          clientId: client.clientId,
          mutationId: mutation.mutationId,
          observedAtMs,
        });
      }
    }
  };
  const refresh = (client: JoinedClient) => {
    client.refreshTail = client.refreshTail.then(async () => {
      if (SIMULATED_RTT_MS > 0) await sleep(SIMULATED_RTT_MS);
      const snapshot = await jsonResponse<RoomSnapshot>(
        await appRequest(client.jar, `/api/rooms/${created.roomId}/snapshot`),
        `snapshot for ${client.clientId}`,
      );
      recordSnapshot(client, snapshot, Date.now());
    });
    return client.refreshTail;
  };
  for (const client of clients) {
    client.invalidation = createCoalescedTrigger(() => refresh(client), {
      delayMs: 20,
    });
  }
  await Promise.all(
    clients.map(
      (client, clientIndex) =>
        new Promise<void>((resolveSubscription, rejectSubscription) => {
          const timeout = setTimeout(
            () => rejectSubscription(new Error(`Realtime subscription timed out for ${client.clientId}`)),
            20_000,
          );
          client.channel = client.realtime
            .channel(`room:${created.roomId}`, { config: { private: true } })
            .on("broadcast", { event: "room_changed" }, (value) => {
              if (
                shouldDropInvalidation({
                  clientIndex,
                  roomVersion: broadcastRoomVersion(value),
                  packetLoss: SIMULATED_PACKET_LOSS,
                })
              ) {
                return;
              }
              client.invalidation?.run();
            })
            .subscribe((status) => {
              if (status === "SUBSCRIBED") {
                clearTimeout(timeout);
                resolveSubscription();
              } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                clearTimeout(timeout);
                rejectSubscription(new Error(`Realtime ${status} for ${client.clientId}`));
              }
            });
        }),
    ),
  );
  await Promise.all(clients.map((client) => refresh(client)));

  await Promise.all(
    clients.map(async (client, clientIndex) => {
      let expectedVersion: number | null = null;
      for (let mutationIndex = 1; mutationIndex <= MUTATIONS_PER_CLIENT; mutationIndex += 1) {
        const id = mutationId(clientIndex + 1, mutationIndex);
        const response = await appRequest(
          client.jar,
          `/api/rooms/${created.roomId}/orders`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: APP_ORIGIN,
            },
            body: JSON.stringify({
              mutationId: id,
              itemId: ITEM_ID,
              selectedOptions: [{ groupId: GROUP_ID, optionId: OPTION_ID }],
              quantity: mutationIndex,
              expectedVersion,
            }),
          },
        );
        const result = await jsonResponse<{ line: { version: number } }>(
          response,
          `mutation ${id}`,
        );
        expectedVersion = result.line.version;
        confirmations.push({ mutationId: id, confirmedAtMs: Date.now() });
      }
    }),
  );

  await sleep(SIMULATED_RTT_MS + 250);
  for (const client of clients) client.invalidation?.cancel();
  await Promise.all(clients.map((client) => refresh(client)));
  await Promise.all(clients.map((client) => client.refreshTail));

  for (const client of clients) {
    const snapshot = client.latestSnapshot;
    if (!snapshot) throw new Error(`No final snapshot for ${client.clientId}`);
    if (snapshot.orderLines.length !== CLIENT_COUNT) {
      throw new Error(`${client.clientId} final snapshot has ${snapshot.orderLines.length} lines`);
    }
    if (snapshot.orderLines.some((line) => line.quantity !== MUTATIONS_PER_CLIENT)) {
      throw new Error(`${client.clientId} final snapshot has an incorrect quantity`);
    }
    const serialized = JSON.stringify(snapshot);
    if (expectedMutationIds.some((id) => serialized.includes(id))) {
      throw new Error(`${client.clientId} member snapshot exposed a mutation ID`);
    }
  }

  const persistedMutationIds = localSql(`
    select mutation_id from public.order_mutations
    where room_id = '${assertUuid(created.roomId, "room ID")}'::uuid
    order by mutation_id;
  `).split("\n").filter(Boolean);
  const report = buildLoadReport({
    clientCount: clients.length,
    expectedMutationIds,
    confirmations,
    persistedMutationIds,
    observations,
  });
  const output = {
    ...report,
    simulatedRttMs: SIMULATED_RTT_MS,
    simulatedPacketLoss: SIMULATED_PACKET_LOSS,
    deterministicSeed: "0x5eed1234",
  };
  await mkdir(resolve("artifacts/load-room"), { recursive: true });
  await writeFile(REPORT_PATH, `${JSON.stringify(output, null, 2)}\n`, "utf8");

  await Promise.all(
    clients.map(async (client) => {
      client.invalidation?.cancel();
      if (client.channel) await client.realtime.removeChannel(client.channel);
    }),
  );
  if (!report.accepted) {
    throw new Error(`Load acceptance failed; inspect ${REPORT_PATH}`);
  }
  return output;
}

async function main() {
  let application: ChildProcess | undefined;
  let supabaseStarted = false;
  try {
    supabaseCommand(["start"], true);
    supabaseStarted = true;
    supabaseCommand(["db", "reset", "--local", "--yes"]);
    const environment = parseStatus(
      supabaseCommand(["status", "--output", "env"], true),
    );
    await waitForRpcSchema(environment.apiUrl, environment.secretKey);
    application = startApplication(environment);
    await waitFor("local Next.js application", async () => {
      const response = await fetch(APP_ORIGIN);
      return response.ok;
    });
    const report = await runScenario(environment);
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await stopProcess(application);
    if (supabaseStarted) {
      try {
        supabaseCommand(["stop"], true);
      } catch {
        // Preserve the primary load failure if teardown also fails.
      }
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
