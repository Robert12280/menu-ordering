import { describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import {
  assertLocalSupabaseUrl,
  createEdgeFunctionEnvironment,
  parseSupabaseStatusEnv,
  resolveCapturedCommand,
  terminateProcessGroup,
  waitForRpcSchema,
  withCleanup,
} from "./e2e-host-harness.mjs";

describe("host E2E harness", () => {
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

  it("waits until the reset RPC appears in the PostgREST OpenAPI schema", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ paths: { "/rooms": {} } })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            paths: { "/rpc/prepare_menu_image_upload": {} },
          }),
        ),
      );
    const sleep = vi.fn().mockResolvedValue(undefined);

    await waitForRpcSchema("http://127.0.0.1:54321", "local-secret", {
      fetchImpl,
      sleep,
      retryDelayMs: 1,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("fails safely when the RPC schema misses its deadline", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          paths: {},
          message: "sensitive database details",
        }),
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
