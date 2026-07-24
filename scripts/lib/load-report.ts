export interface MutationConfirmation {
  mutationId: string;
  confirmedAtMs: number;
}

export interface MutationObservation {
  clientId: string;
  mutationId: string;
  observedAtMs: number;
}

export interface LoadRunEvidence {
  clientCount: number;
  expectedMutationIds: string[];
  confirmations: MutationConfirmation[];
  persistedMutationIds: string[];
  observations: MutationObservation[];
}

export interface LoadReport {
  clientCount: number;
  expectedMutations: number;
  confirmedMutations: number;
  missingConfirmationIds: string[];
  duplicateConfirmationIds: string[];
  lostConfirmedMutationIds: string[];
  duplicatePersistedMutationIds: string[];
  missingObservationCount: number;
  latencyMs: {
    p50: number | null;
    p95: number | null;
    p99: number | null;
  };
  accepted: boolean;
}

function duplicateValues(values: string[]): string[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .filter(([, count]) => count > 1)
    .map(([value]) => value)
    .sort();
}

export function percentile(values: number[], quantile: number): number | null {
  if (values.length === 0) return null;
  if (quantile <= 0 || quantile > 1) {
    throw new RangeError("quantile must be greater than 0 and at most 1");
  }
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.ceil(quantile * ordered.length) - 1]!;
}

export function buildLoadReport(evidence: LoadRunEvidence): LoadReport {
  const expected = new Set(evidence.expectedMutationIds);
  const confirmationIds = evidence.confirmations.map(({ mutationId }) => mutationId);
  const confirmationCounts = new Map<string, number>();
  for (const mutationId of confirmationIds) {
    confirmationCounts.set(
      mutationId,
      (confirmationCounts.get(mutationId) ?? 0) + 1,
    );
  }
  const missingConfirmationIds = [...expected]
    .filter((mutationId) => (confirmationCounts.get(mutationId) ?? 0) === 0)
    .sort();
  const duplicateConfirmationIds = duplicateValues(confirmationIds);

  const persistedCounts = new Map<string, number>();
  for (const mutationId of evidence.persistedMutationIds) {
    persistedCounts.set(mutationId, (persistedCounts.get(mutationId) ?? 0) + 1);
  }
  const confirmedIds = new Set(
    evidence.confirmations
      .filter(({ mutationId }) => expected.has(mutationId))
      .map(({ mutationId }) => mutationId),
  );
  const lostConfirmedMutationIds = [...confirmedIds]
    .filter((mutationId) => (persistedCounts.get(mutationId) ?? 0) === 0)
    .sort();
  const duplicatePersistedMutationIds = duplicateValues(
    evidence.persistedMutationIds.filter((mutationId) => confirmedIds.has(mutationId)),
  );

  const confirmationTimes = new Map(
    evidence.confirmations.map(({ mutationId, confirmedAtMs }) => [
      mutationId,
      confirmedAtMs,
    ]),
  );
  const firstObservations = new Map<string, number>();
  for (const observation of evidence.observations) {
    const key = `${observation.clientId}\0${observation.mutationId}`;
    firstObservations.set(
      key,
      Math.min(firstObservations.get(key) ?? Number.POSITIVE_INFINITY, observation.observedAtMs),
    );
  }
  const clientIds = new Set(evidence.observations.map(({ clientId }) => clientId));
  const observedClientCount = Math.min(evidence.clientCount, clientIds.size);
  const latencies: number[] = [];
  let observedPairs = 0;
  for (const mutationId of confirmedIds) {
    const confirmedAtMs = confirmationTimes.get(mutationId);
    if (confirmedAtMs === undefined) continue;
    for (const clientId of clientIds) {
      const observedAtMs = firstObservations.get(`${clientId}\0${mutationId}`);
      if (observedAtMs === undefined) continue;
      observedPairs += 1;
      latencies.push(Math.max(0, observedAtMs - confirmedAtMs));
    }
  }
  const expectedObservationCount = confirmedIds.size * evidence.clientCount;
  const missingObservationCount =
    expectedObservationCount - Math.min(expectedObservationCount, observedPairs);
  const latencyMs = {
    p50: percentile(latencies, 0.5),
    p95: percentile(latencies, 0.95),
    p99: percentile(latencies, 0.99),
  };

  const accepted =
    evidence.clientCount === 20 &&
    observedClientCount === 20 &&
    expected.size === 100 &&
    evidence.confirmations.length === 100 &&
    missingConfirmationIds.length === 0 &&
    duplicateConfirmationIds.length === 0 &&
    lostConfirmedMutationIds.length === 0 &&
    duplicatePersistedMutationIds.length === 0 &&
    missingObservationCount === 0 &&
    latencyMs.p95 !== null &&
    latencyMs.p95 <= 1_500;

  return {
    clientCount: evidence.clientCount,
    expectedMutations: expected.size,
    confirmedMutations: evidence.confirmations.length,
    missingConfirmationIds,
    duplicateConfirmationIds,
    lostConfirmedMutationIds,
    duplicatePersistedMutationIds,
    missingObservationCount,
    latencyMs,
    accepted,
  };
}
