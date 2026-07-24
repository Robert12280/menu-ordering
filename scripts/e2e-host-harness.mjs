import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = process.cwd();
const SUPABASE_ENV = {
  ...process.env,
  SUPABASE_TELEMETRY_DISABLED: "1",
};

export function createEdgeFunctionEnvironment(workerSecret) {
  return [
    "APP_INTERNAL_URL=http://host.docker.internal:3000",
    `RECOGNITION_WORKER_SECRET=${workerSecret}`,
    "",
  ].join("\n");
}

export function createWorkerSecret(randomBytesImpl = randomBytes) {
  return randomBytesImpl(32).toString("hex");
}

export function writeEdgeFunctionEnvironment(directory, workerSecret) {
  const envFile = join(directory, "edge.env");
  writeFileSync(envFile, createEdgeFunctionEnvironment(workerSecret), {
    flag: "wx",
    mode: 0o600,
  });
  return envFile;
}

export function createHostPlaywrightEnvironment({
  apiUrl,
  baseEnvironment = process.env,
  publishableKey,
  rateLimitSecret,
  secretKey,
  workerSecret,
}) {
  return {
    ...baseEnvironment,
    HOST_E2E_REUSE_SERVER: "0",
    NEXT_PUBLIC_SUPABASE_URL: apiUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
    SUPABASE_SECRET_KEY: secretKey,
    APP_INTERNAL_URL: "http://127.0.0.1:3000",
    RECOGNITION_WORKER_SECRET: workerSecret,
    RATE_LIMIT_HMAC_SECRET: rateLimitSecret,
    MENU_EXTRACTOR: "fake",
  };
}

export function parseSupabaseStatusEnv(output) {
  return Object.fromEntries(
    output
      .split(/\r?\n/u)
      .map((line) => line.match(/^([A-Z][A-Z0-9_]*)="(.*)"$/u))
      .filter(Boolean)
      .map((match) => [match[1], match[2]]),
  );
}

export function resolvePlaywrightArgs(args) {
  return args.length > 0
    ? args
    : ["tests/e2e/menu-digitization.spec.ts", "--project=mobile-chrome"];
}

export function assertLocalSupabaseUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Host E2E requires a valid local Supabase URL.");
  }
  if (
    parsed.hostname !== "127.0.0.1" &&
    parsed.hostname !== "localhost" &&
    parsed.hostname !== "[::1]"
  ) {
    throw new Error("Host E2E refuses to use a non-local Supabase URL.");
  }
}

export async function waitForRpcSchema(
  apiUrl,
  secretKey,
  {
    deadlineMs = 30_000,
    fetchImpl = fetch,
    now = Date.now,
    requestTimeoutMs = 3_000,
    retryDelayMs = 250,
    sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay)),
  } = {},
) {
  assertLocalSupabaseUrl(apiUrl);
  const deadline = now() + deadlineMs;

  while (now() < deadline) {
    const controller = new AbortController();
    const requestTimeout = setTimeout(
      () => controller.abort(),
      requestTimeoutMs,
    );
    try {
      const response = await fetchImpl(
        `${apiUrl}/rest/v1/rpc/prepare_menu_image_upload`,
        {
          method: "POST",
          body: JSON.stringify({
            p_room_id: null,
            p_host_user_id: null,
            p_image_id: null,
          }),
          headers: {
            apikey: secretKey,
            authorization: `Bearer ${secretKey}`,
            "content-type": "application/json",
          },
          signal: controller.signal,
        },
      );
      const result = await response.json().catch(() => null);
      if (result?.code === "22023") {
        console.log("Local PostgREST RPC schema is ready.");
        return;
      }
    } catch {
      // A reset can briefly close the connection while PostgREST reloads.
    } finally {
      clearTimeout(requestTimeout);
    }

    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(retryDelayMs, remaining));
  }

  throw new Error("Local PostgREST RPC schema did not become ready.");
}

export async function withCleanup(task, cleanup) {
  try {
    return await task();
  } finally {
    await cleanup();
  }
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      child.off("exit", onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timeout);
      resolve(true);
    };
    child.once("exit", onExit);
  });
}

export async function terminateProcessGroup(
  child,
  { graceMs = 2_000 } = {},
) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;

  const signal = (name) => {
    try {
      if (process.platform === "win32") child.kill(name);
      else process.kill(-child.pid, name);
    } catch (error) {
      if (error?.code !== "ESRCH") throw error;
    }
  };

  signal("SIGTERM");
  if (await waitForExit(child, graceMs)) return;
  signal("SIGKILL");
  await waitForExit(child, graceMs);
}

export function resolveCapturedCommand(
  result,
  stage,
  log = console.log,
) {
  if (result.error || result.status !== 0) {
    const exitCode = Number.isInteger(result.status)
      ? ` (exit ${result.status})`
      : "";
    throw new Error(`Local Supabase ${stage} failed${exitCode}.`);
  }
  log(`Local Supabase ${stage} is ready.`);
  return `${result.stdout ?? ""}${result.stderr ?? ""}`;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: PROJECT_ROOT,
    env: options.env ?? SUPABASE_ENV,
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
  });
  if (options.safeStage) {
    return resolveCapturedCommand(result, options.safeStage);
  }
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    if (options.capture) {
      process.stdout.write(result.stdout ?? "");
      process.stderr.write(result.stderr ?? "");
    }
    throw new Error(`${command} ${args.join(" ")} exited ${result.status}.`);
  }
  return `${result.stdout ?? ""}${result.stderr ?? ""}`;
}

function npmSupabase(args, options) {
  return run("npm", ["run", "supabase", "--", ...args], options);
}

function serveFunctions(envFile) {
  const child = spawn(
    "npm",
    ["run", "supabase", "--", "functions", "serve", "--env-file", envFile],
    {
      cwd: PROJECT_ROOT,
      env: SUPABASE_ENV,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  return {
    child,
    ready: new Promise((resolve, reject) => {
      let output = "";
      const timeout = setTimeout(() => {
        reject(new Error("Local Supabase Edge Functions did not become ready."));
      }, 30_000);
      const observe = (chunk, target) => {
        const text = chunk.toString();
        target.write(text);
        output += text;
        if (/Serving functions on|edge runtime.*ready/iu.test(output)) {
          clearTimeout(timeout);
          resolve();
        }
      };
      child.stdout.on("data", (chunk) => observe(chunk, process.stdout));
      child.stderr.on("data", (chunk) => observe(chunk, process.stderr));
      child.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.once("exit", (code) => {
        clearTimeout(timeout);
        reject(new Error(`Local Supabase Edge Functions exited ${code}.`));
      });
    }),
  };
}

async function main() {
  let functions;
  let temporaryDirectory;
  let cleanupPromise;
  const playwrightArgs = resolvePlaywrightArgs(process.argv.slice(2));

  const cleanup = () => {
    cleanupPromise ??= (async () => {
      await terminateProcessGroup(functions?.child);
      npmSupabase(["stop"], { allowFailure: true });
      if (temporaryDirectory) {
        rmSync(temporaryDirectory, { recursive: true, force: true });
      }
    })();
    return cleanupPromise;
  };
  const stopFromSignal = async (exitCode) => {
    await cleanup();
    process.exit(exitCode);
  };
  process.once("SIGINT", () => void stopFromSignal(130));
  process.once("SIGTERM", () => void stopFromSignal(143));

  await withCleanup(async () => {
    npmSupabase(["start"], { capture: true, safeStage: "start" });
    npmSupabase(["db", "reset", "--local", "--yes"]);

    const status = parseSupabaseStatusEnv(
      npmSupabase(["status", "--output", "env"], {
        capture: true,
        safeStage: "status",
      }),
    );
    assertLocalSupabaseUrl(status.API_URL);
    const publishableKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
    const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
    if (!publishableKey || !secretKey) {
      throw new Error("Local Supabase status did not provide test keys.");
    }
    await waitForRpcSchema(status.API_URL, secretKey);

    temporaryDirectory = mkdtempSync(join(tmpdir(), "menu-host-e2e-"));
    const workerSecret = createWorkerSecret();
    const rateLimitSecret = createWorkerSecret();
    const functionEnvFile = writeEdgeFunctionEnvironment(
      temporaryDirectory,
      workerSecret,
    );
    functions = serveFunctions(functionEnvFile);
    await functions.ready;

    run(
      "npm",
      [
        "run",
        "test:e2e",
        "--",
        ...playwrightArgs,
      ],
      {
        env: createHostPlaywrightEnvironment({
          apiUrl: status.API_URL,
          publishableKey,
          rateLimitSecret,
          secretKey,
          workerSecret,
        }),
      },
    );
  }, cleanup);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
