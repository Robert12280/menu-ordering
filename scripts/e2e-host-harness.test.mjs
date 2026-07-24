import { describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertLocalSupabaseUrl,
  createEdgeFunctionEnvironment,
  createHostPlaywrightEnvironment,
  createWorkerSecret,
  parseSupabaseStatusEnv,
  resolvePlaywrightArgs,
  resolveCapturedCommand,
  terminateProcessGroup,
  waitForRpcSchema,
  withCleanup,
  writeEdgeFunctionEnvironment,
} from "./e2e-host-harness.mjs";

describe("host E2E harness", () => {
  it("passes explicit Playwright arguments through and keeps the host default", () => {
    expect(
      resolvePlaywrightArgs([
        "tests/e2e/collaborative-ordering.spec.ts",
        "--project=mobile-chrome",
      ]),
    ).toEqual([
      "tests/e2e/collaborative-ordering.spec.ts",
      "--project=mobile-chrome",
    ]);
    expect(resolvePlaywrightArgs([])).toEqual([
      "tests/e2e/menu-digitization.spec.ts",
      "--project=mobile-chrome",
    ]);
  });

  it("parses local keys from npm-wrapped Supabase env output", () => {
    expect(
      parseSupabaseStatusEnv(`
> menu-ordering-mvp@1.0.0 supabase
> supabase status --output env

API_URL="http://127.0.0.1:54321"
PUBLISHABLE_KEY="local-publishable"
SECRET_KEY="local-secret"
`),
    ).toMatchObject({
      API_URL: "http://127.0.0.1:54321",
      PUBLISHABLE_KEY: "local-publishable",
      SECRET_KEY: "local-secret",
    });
  });

  it("reports captured Supabase success without forwarding credentials", () => {
    const log = vi.fn();
    const output = resolveCapturedCommand(
      {
        error: undefined,
        status: 0,
        stdout: 'SECRET_KEY="must-not-be-logged"',
        stderr: "",
      },
      "start",
      log,
    );

    expect(output).toContain("must-not-be-logged");
    expect(log).toHaveBeenCalledWith("Local Supabase start is ready.");
    expect(JSON.stringify(log.mock.calls)).not.toContain("must-not-be-logged");
  });

  it("throws a fixed captured Supabase failure without forwarding output", () => {
    const log = vi.fn();
    const invoke = () =>
      resolveCapturedCommand(
        {
          error: undefined,
          status: 7,
          stdout: 'SECRET_KEY="must-not-appear"',
          stderr: "sensitive stderr detail",
        },
        "status",
        log,
      );

    expect(invoke).toThrow("Local Supabase status failed (exit 7).");
    expect(invoke).not.toThrow(/must-not-appear|sensitive stderr/u);
    expect(log).not.toHaveBeenCalled();
  });

  it("refuses to run against a non-loopback Supabase URL", () => {
    expect(() =>
      assertLocalSupabaseUrl("https://project.supabase.co"),
    ).toThrow("local Supabase");
    expect(() =>
      assertLocalSupabaseUrl("http://127.0.0.1:54321"),
    ).not.toThrow();
  });

  it("routes the Edge worker to the host-bound Next server", () => {
    const environment = createEdgeFunctionEnvironment("test-worker-secret");

    expect(environment).toContain(
      "APP_INTERNAL_URL=http://host.docker.internal:3000",
    );
    expect(environment).toContain("RECOGNITION_WORKER_SECRET=");
  });

  it("creates a fresh worker secret for every harness run", () => {
    const first = createWorkerSecret();
    const second = createWorkerSecret();

    expect(first).toMatch(/^[a-f0-9]{64}$/u);
    expect(second).toMatch(/^[a-f0-9]{64}$/u);
    expect(first).not.toBe(second);
    expect(first).not.toBe("local-host-e2e-worker-secret");
    expect(second).not.toBe("local-host-e2e-worker-secret");
  });

  it("writes the secret only to a mode-0600 Edge env file", () => {
    const directory = mkdtempSync(join(tmpdir(), "host-e2e-mode-test-"));
    const secret = createWorkerSecret();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    try {
      const envFile = writeEdgeFunctionEnvironment(directory, secret);

      expect(statSync(envFile).mode & 0o777).toBe(0o600);
      expect(readFileSync(envFile, "utf8")).toContain(
        `RECOGNITION_WORKER_SECRET=${secret}`,
      );
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
    } finally {
      log.mockRestore();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("forces the host harness to start its own Next server", () => {
    const environment = createHostPlaywrightEnvironment({
      apiUrl: "http://127.0.0.1:54321",
      baseEnvironment: { HOST_E2E_REUSE_SERVER: "1" },
      publishableKey: "publishable",
      rateLimitSecret: "rate-limit",
      secretKey: "secret",
      workerSecret: "worker",
    });

    expect(environment.HOST_E2E_REUSE_SERVER).toBe("0");
    expect(environment.RATE_LIMIT_HMAC_SECRET).toBe("rate-limit");
  });

  it("waits until the reset RPC is callable through PostgREST", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "PGRST202" }), { status: 404 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "22023" }), { status: 400 }),
      );
    const sleep = vi.fn().mockResolvedValue(undefined);

    await waitForRpcSchema("http://127.0.0.1:54321", "local-secret", {
      fetchImpl,
      sleep,
      retryDelayMs: 1,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenLastCalledWith(
      "http://127.0.0.1:54321/rest/v1/rpc/prepare_menu_image_upload",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          p_room_id: null,
          p_host_user_id: null,
          p_image_id: null,
        }),
      }),
    );
  });

  it("fails safely when the RPC schema misses its deadline", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ code: "PGRST202", message: "sensitive database details" }),
        { status: 404 },
      ),
    );
    let clock = 0;

    const result = waitForRpcSchema(
      "http://127.0.0.1:54321",
      "must-not-appear",
      {
        deadlineMs: 10,
        retryDelayMs: 0,
        fetchImpl,
        now: () => {
          clock += 5;
          return clock;
        },
        sleep: vi.fn().mockResolvedValue(undefined),
      },
    );

    await expect(result).rejects.toThrow(
      "Local PostgREST RPC schema did not become ready",
    );
    await expect(result).rejects.not.toThrow(/must-not-appear|sensitive/u);
  });

  it("runs cleanup when the Playwright-equivalent task fails", async () => {
    const events = [];

    await expect(
      withCleanup(
        async () => {
          events.push("test");
          throw new Error("playwright failed");
        },
        async () => {
          events.push("cleanup");
        },
      ),
    ).rejects.toThrow("playwright failed");
    expect(events).toEqual(["test", "cleanup"]);
  });

  it("terminates an independent child process group", async () => {
    const child = spawn(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000)"],
      { detached: true, stdio: "ignore" },
    );

    await terminateProcessGroup(child, { graceMs: 100 });

    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
  });
});
