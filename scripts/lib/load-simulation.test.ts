import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createCoalescedTrigger,
  createSerialTask,
  shouldDropInvalidation,
} from "./load-simulation";

afterEach(() => {
  vi.useRealTimers();
});

describe("shouldDropInvalidation", () => {
  it("is stable for the same client and room version regardless of callback order", () => {
    const events = Array.from({ length: 20 }, (_, clientIndex) =>
      Array.from({ length: 100 }, (_, eventIndex) => ({
        clientIndex,
        roomVersion: 21 + eventIndex,
      })),
    ).flat();
    const decide = (input: (typeof events)[number]) =>
      shouldDropInvalidation({ ...input, packetLoss: 0.01 });

    const forward = new Map(
      events.map((event) => [
        `${event.clientIndex}:${event.roomVersion}`,
        decide(event),
      ]),
    );
    const reverse = new Map(
      [...events].reverse().map((event) => [
        `${event.clientIndex}:${event.roomVersion}`,
        decide(event),
      ]),
    );

    expect(reverse).toEqual(forward);
    expect([...forward.values()].filter(Boolean).length).toBeGreaterThan(0);
  });

  it("honors the zero and complete loss boundaries", () => {
    expect(
      shouldDropInvalidation({
        clientIndex: 3,
        roomVersion: 42,
        packetLoss: 0,
      }),
    ).toBe(false);
    expect(
      shouldDropInvalidation({
        clientIndex: 3,
        roomVersion: 42,
        packetLoss: 1,
      }),
    ).toBe(true);
  });
});

describe("createCoalescedTrigger", () => {
  it("runs during a sustained event burst without stacking concurrent work", async () => {
    vi.useFakeTimers();
    const completions: Array<() => void> = [];
    let concurrent = 0;
    let maximumConcurrent = 0;
    const task = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          concurrent += 1;
          maximumConcurrent = Math.max(maximumConcurrent, concurrent);
          completions.push(() => {
            concurrent -= 1;
            resolve();
          });
        }),
    );
    const trigger = createCoalescedTrigger(task, { delayMs: 20 });

    for (let index = 0; index < 50; index += 1) trigger.run();
    await vi.advanceTimersByTimeAsync(20);
    expect(task).toHaveBeenCalledTimes(1);

    for (let index = 0; index < 50; index += 1) trigger.run();
    completions.shift()!();
    await vi.advanceTimersByTimeAsync(20);
    expect(task).toHaveBeenCalledTimes(2);
    expect(maximumConcurrent).toBe(1);

    completions.shift()!();
    trigger.cancel();
    await vi.runAllTimersAsync();
    expect(task).toHaveBeenCalledTimes(2);
  });
});

describe("createSerialTask", () => {
  it("lets the next refresh run after the previous refresh rejects", async () => {
    const task = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("snapshot unavailable"))
      .mockResolvedValueOnce("recovered");
    const run = createSerialTask(task);

    await expect(run()).rejects.toThrow("snapshot unavailable");
    await expect(run()).resolves.toBe("recovered");
    expect(task).toHaveBeenCalledTimes(2);
  });
});
