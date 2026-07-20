import { describe, expect, it } from "vitest";
import {
  assertMutationMetadata,
  MutationGuardError,
} from "./mutation-guard";

function guardedRequest(headers: Record<string, string>) {
  return new Request("http://0.0.0.0:3000/api/mutation", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: "{}",
  });
}

describe("assertMutationMetadata public origin", () => {
  it("accepts a same-origin public Host behind an internal listener", () => {
    expect(() =>
      assertMutationMetadata(
        guardedRequest({
          host: "127.0.0.1:3000",
          origin: "http://127.0.0.1:3000",
        }),
        100,
      ),
    ).not.toThrow();
  });

  it("accepts one trusted HTTPS forwarded protocol", () => {
    expect(() =>
      assertMutationMetadata(
        guardedRequest({
          host: "menu.example.test",
          origin: "https://menu.example.test",
          "x-forwarded-proto": "https",
        }),
        100,
      ),
    ).not.toThrow();
  });

  it.each([
    ["missing Host", { origin: "http://0.0.0.0:3000" }],
    [
      "forwarded protocol list",
      {
        host: "menu.example.test",
        origin: "https://menu.example.test",
        "x-forwarded-proto": "https,http",
      },
    ],
    [
      "forwarded non-HTTP scheme",
      {
        host: "menu.example.test",
        origin: "https://menu.example.test",
        "x-forwarded-proto": "javascript",
      },
    ],
    [
      "spoofed forwarded Host",
      {
        host: "menu.example.test",
        origin: "https://evil.example.test",
        "x-forwarded-host": "evil.example.test",
        "x-forwarded-proto": "https",
      },
    ],
  ])("rejects %s", (_label, headers) => {
    expect(() =>
      assertMutationMetadata(guardedRequest(headers), 100),
    ).toThrow(
      expect.objectContaining<Partial<MutationGuardError>>({
        code: "cross_origin_request",
        status: 403,
      }),
    );
  });
});
