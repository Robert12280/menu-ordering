import type {
  RecognizedItem,
  RecognizedMenu,
  RecognizedOption,
  RecognizedOptionGroup,
} from "../../shared/menu/recognition-contract";

export function normalizeName(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

export function normalizeTwd(value: string | number) {
  const digits = String(value).replace(/[NT$元,，\s]/gu, "");
  if (!/^\d+$/u.test(digits)) {
    throw new Error(`Invalid TWD value: ${value}`);
  }
  return Number(digits);
}

export function percentile90(values: number[]) {
  if (values.length === 0) {
    throw new Error("At least one duration is required");
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.9) - 1];
}

export interface ManualRebuildResult {
  passes: boolean;
  newItemCount: number;
  extraItemCount: number;
  editCount: number;
}

export interface CaseMetrics {
  caseId: string;
  namePriceAccuracy: number;
  optionRelationAccuracy: number;
  durationMs: number;
  groupDurationMs: number;
  matchedNamePriceCount: number;
  totalExpectedItems: number;
  manualRebuild: ManualRebuildResult;
}

export interface ThresholdEvaluation {
  namePriceAccuracy: number;
  optionRelationAccuracy: number;
  manualRebuildRate: number;
  p90DurationMs: number;
  failures: {
    namePriceAccuracyCaseIds: string[];
    manualRebuildCaseIds: string[];
    p90DurationCaseIds: string[];
  };
}

interface FlattenedItem {
  categoryName: string;
  item: RecognizedItem;
  itemIndex: number;
  categoryIndex: number;
  path: string;
  normalizedName: string;
  normalizedLooseName: string;
  normalizedPrice: number;
}

interface FlattenedGroup {
  group: RecognizedOptionGroup;
  index: number;
  normalizedName: string;
}

interface FlattenedOption {
  option: RecognizedOption;
  index: number;
  normalizedName: string;
  normalizedPriceDelta: number;
}

interface MatchedPair<T> {
  expected: T;
  predicted: T;
}

function stableItemSort(left: FlattenedItem, right: FlattenedItem) {
  return (
    left.normalizedPrice - right.normalizedPrice ||
    left.categoryIndex - right.categoryIndex ||
    left.itemIndex - right.itemIndex ||
    left.path.localeCompare(right.path)
  );
}

function flattenItems(menu: RecognizedMenu): FlattenedItem[] {
  return menu.categories.flatMap((category, categoryIndex) =>
    category.items.map((item, itemIndex) => ({
      categoryName: category.name,
      item,
      itemIndex,
      categoryIndex,
      path: `categories[${categoryIndex}].items[${itemIndex}]`,
      normalizedName: normalizeName(item.name),
      normalizedLooseName: normalizeName(item.name).replace(/\s+/gu, ""),
      normalizedPrice: normalizeTwd(item.basePriceTwd),
    })),
  );
}

function pairByKey<T>(
  expectedItems: T[],
  predictedItems: T[],
  keyOf: (value: T) => string,
  compare: (left: T, right: T) => number,
): {
  pairs: Array<MatchedPair<T>>;
  unmatchedExpected: T[];
  unmatchedPredicted: T[];
} {
  const expectedByKey = new Map<string, T[]>();
  const predictedByKey = new Map<string, T[]>();

  for (const item of expectedItems) {
    const key = keyOf(item);
    expectedByKey.set(key, [...(expectedByKey.get(key) ?? []), item]);
  }
  for (const item of predictedItems) {
    const key = keyOf(item);
    predictedByKey.set(key, [...(predictedByKey.get(key) ?? []), item]);
  }

  const pairs: Array<MatchedPair<T>> = [];
  const unmatchedExpected: T[] = [];
  const unmatchedPredicted: T[] = [];
  const keys = new Set([
    ...expectedByKey.keys(),
    ...predictedByKey.keys(),
  ]);

  for (const key of Array.from(keys).sort()) {
    const expectedGroup = [...(expectedByKey.get(key) ?? [])].sort(compare);
    const predictedGroup = [...(predictedByKey.get(key) ?? [])].sort(compare);
    const count = Math.min(expectedGroup.length, predictedGroup.length);

    for (let index = 0; index < count; index += 1) {
      pairs.push({
        expected: expectedGroup[index]!,
        predicted: predictedGroup[index]!,
      });
    }

    unmatchedExpected.push(...expectedGroup.slice(count));
    unmatchedPredicted.push(...predictedGroup.slice(count));
  }

  return { pairs, unmatchedExpected, unmatchedPredicted };
}

function pairItemsByNameAndPrice(
  expectedItems: FlattenedItem[],
  predictedItems: FlattenedItem[],
) {
  return pairByKey(
    expectedItems,
    predictedItems,
    (item) => `${item.normalizedName}::${item.normalizedPrice}`,
    stableItemSort,
  );
}

function pairItemsByName(
  expectedItems: FlattenedItem[],
  predictedItems: FlattenedItem[],
) {
  return pairByKey(
    expectedItems,
    predictedItems,
    (item) => item.normalizedLooseName,
    stableItemSort,
  );
}

function flattenGroups(item: RecognizedItem): FlattenedGroup[] {
  return item.optionGroups.map((group, index) => ({
    group,
    index,
    normalizedName: normalizeName(group.name),
  }));
}

function flattenOptions(group: RecognizedOptionGroup): FlattenedOption[] {
  return group.options.map((option, index) => ({
    option,
    index,
    normalizedName: normalizeName(option.name),
    normalizedPriceDelta: normalizeTwd(option.priceDeltaTwd),
  }));
}

function pairGroups(
  expectedGroups: FlattenedGroup[],
  predictedGroups: FlattenedGroup[],
) {
  const exact = pairByKey(
    expectedGroups,
    predictedGroups,
    (group) => group.normalizedName,
    (left, right) => left.index - right.index,
  );

  const fallbackCount = Math.min(
    exact.unmatchedExpected.length,
    exact.unmatchedPredicted.length,
  );
  const fallbackPairs = [...exact.unmatchedExpected]
    .sort((left, right) => left.index - right.index)
    .slice(0, fallbackCount)
    .map((expected, index) => ({
      expected,
      predicted: [...exact.unmatchedPredicted].sort(
        (left, right) => left.index - right.index,
      )[index]!,
    }));

  return {
    pairs: [...exact.pairs, ...fallbackPairs],
    unmatchedExpected: [...exact.unmatchedExpected]
      .sort((left, right) => left.index - right.index)
      .slice(fallbackCount),
    unmatchedPredicted: [...exact.unmatchedPredicted]
      .sort((left, right) => left.index - right.index)
      .slice(fallbackCount),
  };
}

function pairOptions(
  expectedOptions: FlattenedOption[],
  predictedOptions: FlattenedOption[],
) {
  const exact = pairByKey(
    expectedOptions,
    predictedOptions,
    (option) => option.normalizedName,
    (left, right) => left.index - right.index,
  );

  const fallbackCount = Math.min(
    exact.unmatchedExpected.length,
    exact.unmatchedPredicted.length,
  );
  const fallbackPairs = [...exact.unmatchedExpected]
    .sort((left, right) => left.index - right.index)
    .slice(0, fallbackCount)
    .map((expected, index) => ({
      expected,
      predicted: [...exact.unmatchedPredicted].sort(
        (left, right) => left.index - right.index,
      )[index]!,
    }));

  return {
    pairs: [...exact.pairs, ...fallbackPairs],
    unmatchedExpected: [...exact.unmatchedExpected]
      .sort((left, right) => left.index - right.index)
      .slice(fallbackCount),
    unmatchedPredicted: [...exact.unmatchedPredicted]
      .sort((left, right) => left.index - right.index)
      .slice(fallbackCount),
  };
}

function optionRelationsEqual(
  expectedItem: RecognizedItem,
  predictedItem: RecognizedItem,
): boolean {
  const groups = pairGroups(
    flattenGroups(expectedItem),
    flattenGroups(predictedItem),
  );

  if (
    groups.unmatchedExpected.length > 0 ||
    groups.unmatchedPredicted.length > 0
  ) {
    return false;
  }

  return groups.pairs.every(({ expected, predicted }) => {
    if (
      expected.normalizedName !== predicted.normalizedName ||
      expected.group.minSelect !== predicted.group.minSelect ||
      expected.group.maxSelect !== predicted.group.maxSelect
    ) {
      return false;
    }

    const options = pairOptions(
      flattenOptions(expected.group),
      flattenOptions(predicted.group),
    );

    if (
      options.unmatchedExpected.length > 0 ||
      options.unmatchedPredicted.length > 0
    ) {
      return false;
    }

    return options.pairs.every(
      ({ expected: expectedOption, predicted: predictedOption }) =>
        expectedOption.normalizedName === predictedOption.normalizedName &&
        expectedOption.normalizedPriceDelta ===
          predictedOption.normalizedPriceDelta,
    );
  });
}

function countGroupEdits(
  expectedItem: RecognizedItem,
  predictedItem: RecognizedItem,
): number {
  const groups = pairGroups(
    flattenGroups(expectedItem),
    flattenGroups(predictedItem),
  );
  let edits = 0;

  for (const { expected, predicted } of groups.pairs) {
    if (expected.normalizedName !== predicted.normalizedName) {
      edits += 1;
    }
    if (
      expected.group.minSelect !== predicted.group.minSelect ||
      expected.group.maxSelect !== predicted.group.maxSelect
    ) {
      edits += 1;
    }

    const options = pairOptions(
      flattenOptions(expected.group),
      flattenOptions(predicted.group),
    );

    for (const { expected: expectedOption, predicted: predictedOption } of options.pairs) {
      if (expectedOption.normalizedName !== predictedOption.normalizedName) {
        edits += 1;
      }
      if (
        expectedOption.normalizedPriceDelta !==
        predictedOption.normalizedPriceDelta
      ) {
        edits += 1;
      }
    }

    edits += options.unmatchedExpected.length + options.unmatchedPredicted.length;
    if (
      expected.normalizedName === predicted.normalizedName &&
      (options.unmatchedExpected.length > 0 ||
        options.unmatchedPredicted.length > 0)
    ) {
      edits += 1;
    }
  }

  for (const group of groups.unmatchedExpected) {
    edits += 2;
    if (group.group.options.length > 0) {
      edits += 1;
    }
  }
  for (const group of groups.unmatchedPredicted) {
    edits += 2;
    if (group.group.options.length > 0) {
      edits += 1;
    }
  }

  return edits;
}

function countItemEdits(
  expected: FlattenedItem,
  predicted: FlattenedItem,
): number {
  let edits = 0;

  if (normalizeName(expected.categoryName) !== normalizeName(predicted.categoryName)) {
    edits += 1;
  }
  if (normalizeName(expected.item.name) !== normalizeName(predicted.item.name)) {
    edits += 1;
  }
  if ((expected.item.description ?? "") !== (predicted.item.description ?? "")) {
    edits += 1;
  }
  if (normalizeTwd(expected.item.basePriceTwd) !== normalizeTwd(predicted.item.basePriceTwd)) {
    edits += 1;
  }

  edits += countGroupEdits(expected.item, predicted.item);

  return edits;
}

export function computeCaseMetrics(
  caseId: string,
  expected: RecognizedMenu,
  predicted: RecognizedMenu,
  durationMs: number,
  groupDurationMs = durationMs,
): CaseMetrics {
  const expectedItems = flattenItems(expected);
  const predictedItems = flattenItems(predicted);
  const pairMetrics = pairItemsByNameAndPrice(expectedItems, predictedItems);
  const rebuildPairs = pairItemsByName(expectedItems, predictedItems);
  const totalExpectedItems = expectedItems.length;
  const matchedNamePriceCount = pairMetrics.pairs.length;
  const matchedOptionRelations = pairMetrics.pairs.filter(({ expected: expectedItem, predicted: predictedItem }) =>
    optionRelationsEqual(expectedItem.item, predictedItem.item),
  ).length;

  let editCount = 0;
  for (const pair of rebuildPairs.pairs) {
    editCount += countItemEdits(pair.expected, pair.predicted);
  }

  const newItemCount = rebuildPairs.unmatchedExpected.length;
  const extraItemCount = rebuildPairs.unmatchedPredicted.length;
  editCount += extraItemCount;

  return {
    caseId,
    namePriceAccuracy:
      totalExpectedItems === 0 ? 1 : matchedNamePriceCount / totalExpectedItems,
    optionRelationAccuracy:
      totalExpectedItems === 0 ? 1 : matchedOptionRelations / totalExpectedItems,
    durationMs,
    groupDurationMs,
    matchedNamePriceCount,
    totalExpectedItems,
    manualRebuild: {
      passes: newItemCount === 0 && editCount <= 5,
      newItemCount,
      extraItemCount,
      editCount,
    },
  };
}

export function evaluateThresholds(
  caseMetrics: CaseMetrics[],
): ThresholdEvaluation {
  const namePriceAccuracy =
    caseMetrics.reduce((sum, metrics) => sum + metrics.namePriceAccuracy, 0) /
    caseMetrics.length;
  const optionRelationAccuracy =
    caseMetrics.reduce(
      (sum, metrics) => sum + metrics.optionRelationAccuracy,
      0,
    ) / caseMetrics.length;
  const manualRebuildRate =
    caseMetrics.filter((metrics) => metrics.manualRebuild.passes).length /
    caseMetrics.length;
  const p90DurationMs = percentile90(
    caseMetrics.map((metrics) => metrics.groupDurationMs),
  );

  return {
    namePriceAccuracy,
    optionRelationAccuracy,
    manualRebuildRate,
    p90DurationMs,
    failures: {
      namePriceAccuracyCaseIds: caseMetrics
        .filter((metrics) => metrics.namePriceAccuracy < 0.9)
        .map((metrics) => metrics.caseId),
      manualRebuildCaseIds: caseMetrics
        .filter((metrics) => !metrics.manualRebuild.passes)
        .map((metrics) => metrics.caseId),
      p90DurationCaseIds:
        p90DurationMs > 30_000
          ? caseMetrics
              .filter((metrics) => metrics.groupDurationMs >= p90DurationMs)
              .map((metrics) => metrics.caseId)
          : [],
    },
  };
}
