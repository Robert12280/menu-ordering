import { describe, expect, it } from "vitest";
import {
  buildLoadReport,
  percentile,
  type LoadRunEvidence,
} from "./load-report";

const mutationIds = Array.from({ length: 100 }, (_, index) => `mutation-${index + 1}`);

function acceptedEvidence(): LoadRunEvidence {
  return {
    clientCount: 20,
    expectedMutationIds: mutationIds,
    confirmations: mutationIds.map((mutationId, index) => ({
      mutationId,
      confirmedAtMs: 1_000 + index,
    })),
    persistedMutationIds: mutationIds,
    observations: mutationIds.flatMap((mutationId, mutationIndex) =>
      Array.from({ length: 20 }, (_, clientIndex) => ({
        clientId: `client-${clientIndex + 1}`,
        mutationId,
        observedAtMs: 1_100 + mutationIndex + clientIndex,
      })),
    ),
  };
}

describe("percentile", () => {
  it("calculates deterministic nearest-rank p50, p95, and p99 values", () => {
    const values = Array.from({ length: 100 }, (_, index) => index + 1);

    expect(percentile(values, 0.5)).toBe(50);
    expect(percentile(values, 0.95)).toBe(95);
    expect(percentile(values, 0.99)).toBe(99);
    expect(percentile([...values].reverse(), 0.95)).toBe(95);
  });
});

describe("buildLoadReport", () => {
  it("accepts 100 confirmed writes that match exactly once", () => {
    const report = buildLoadReport(acceptedEvidence());

    expect(report.confirmedMutations).toBe(100);
    expect(report.missingConfirmationIds).toEqual([]);
    expect(report.duplicateConfirmationIds).toEqual([]);
    expect(report.accepted).toBe(true);
  });

  it("rejects a missing confirmed write", () => {
    const evidence = acceptedEvidence();
    evidence.confirmations.pop();

    const report = buildLoadReport(evidence);

    expect(report.missingConfirmationIds).toEqual(["mutation-100"]);
    expect(report.accepted).toBe(false);
  });

  it("rejects a duplicate confirmed write", () => {
    const evidence = acceptedEvidence();
    evidence.confirmations.push(evidence.confirmations[0]!);

    const report = buildLoadReport(evidence);

    expect(report.missingConfirmationIds).toEqual([]);
    expect(report.duplicateConfirmationIds).toEqual(["mutation-1"]);
    expect(report.accepted).toBe(false);
  });

  it("rejects persisted data that lost or duplicated a confirmed mutation", () => {
    const evidence = acceptedEvidence();
    evidence.persistedMutationIds = [
      ...mutationIds.slice(0, -1),
      "mutation-1",
    ];

    const report = buildLoadReport(evidence);

    expect(report.lostConfirmedMutationIds).toEqual(["mutation-100"]);
    expect(report.duplicatePersistedMutationIds).toEqual(["mutation-1"]);
    expect(report.accepted).toBe(false);
  });

  it("requires exactly 20 clients", () => {
    const evidence = acceptedEvidence();
    evidence.clientCount = 19;

    expect(buildLoadReport(evidence).accepted).toBe(false);
  });

  it("requires every client to observe every confirmed write", () => {
    const evidence = acceptedEvidence();
    evidence.observations = evidence.observations.filter(
      (observation) =>
        !(observation.clientId === "client-20" && observation.mutationId === "mutation-100"),
    );

    const report = buildLoadReport(evidence);

    expect(report.missingObservationCount).toBe(1);
    expect(report.accepted).toBe(false);
  });

  it("requires p95 first-observation latency at most 1500 ms", () => {
    const evidence = acceptedEvidence();
    evidence.observations = evidence.observations.map((observation) => ({
      ...observation,
      observedAtMs: observation.observedAtMs + 1_500,
    }));

    const report = buildLoadReport(evidence);

    expect(report.latencyMs.p95).toBeGreaterThan(1_500);
    expect(report.accepted).toBe(false);
  });
});
