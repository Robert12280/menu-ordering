export type RecognitionWarningCode =
  | "missing_price"
  | "possible_duplicate"
  | "unclear_relationship";

export type MenuIssueCode =
  | "blank_name"
  | "missing_price"
  | "possible_duplicate"
  | "unclear_relationship"
  | "invalid_option_bounds"
  | "empty_required_group";

export interface MenuIssue {
  code: MenuIssueCode;
  path: string;
  message: string;
}

export interface MenuDraftWarning {
  jobId: string;
  index: number;
  code: RecognitionWarningCode;
  message: string;
  resolved: boolean;
}

export interface MenuDraftOption {
  id: string;
  name: string;
  priceDeltaTwd: number | null;
}

export interface MenuDraftOptionGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: MenuDraftOption[];
}

export interface MenuDraftItem {
  id: string;
  name: string;
  description: string | null;
  basePriceTwd: number | null;
  optionGroups: MenuDraftOptionGroup[];
}

export interface MenuDraftCategory {
  id: string;
  name: string;
  items: MenuDraftItem[];
}

export interface MenuDraft {
  version: number;
  categories: MenuDraftCategory[];
  warnings: MenuDraftWarning[];
}

function isTwdAmount(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value >= 0;
}

function normalizedName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();
}

export function validateMenuDraft(draft: MenuDraft): MenuIssue[] {
  const issues: MenuIssue[] = [];

  draft.categories.forEach((category, categoryIndex) => {
    const categoryPath = `categories[${categoryIndex}]`;
    if (category.name.trim() === "") {
      issues.push({
        code: "blank_name",
        path: `${categoryPath}.name`,
        message: "分類名稱不可空白",
      });
    }

    const seenItemNames = new Set<string>();
    category.items.forEach((item, itemIndex) => {
      const itemPath = `${categoryPath}.items[${itemIndex}]`;
      if (item.name.trim() === "") {
        issues.push({
          code: "blank_name",
          path: `${itemPath}.name`,
          message: "品項名稱不可空白",
        });
      }
      if (!isTwdAmount(item.basePriceTwd)) {
        issues.push({
          code: "missing_price",
          path: `${itemPath}.basePriceTwd`,
          message: "品項價格必須是非負整數 TWD",
        });
      }

      const itemName = normalizedName(item.name);
      if (itemName !== "" && seenItemNames.has(itemName)) {
        issues.push({
          code: "possible_duplicate",
          path: `${itemPath}.name`,
          message: "同一分類內有正規化後相同的品項名稱",
        });
      }
      if (itemName !== "") seenItemNames.add(itemName);

      item.optionGroups.forEach((group, groupIndex) => {
        const groupPath = `${itemPath}.optionGroups[${groupIndex}]`;
        if (group.name.trim() === "") {
          issues.push({
            code: "blank_name",
            path: `${groupPath}.name`,
            message: "選項群組名稱不可空白",
          });
        }

        if (
          !Number.isInteger(group.minSelect) ||
          !Number.isInteger(group.maxSelect) ||
          group.minSelect < 0 ||
          group.maxSelect < 1 ||
          group.minSelect > group.maxSelect ||
          group.maxSelect > group.options.length
        ) {
          issues.push({
            code: "invalid_option_bounds",
            path: groupPath,
            message: "選項數量限制必須符合 0 ≤ 最少選擇 ≤ 最多選擇 ≤ 選項數",
          });
        }

        if (group.options.length === 0) {
          issues.push({
            code: "empty_required_group",
            path: `${groupPath}.options`,
            message: "選項群組至少要有一個選項",
          });
        }

        group.options.forEach((option, optionIndex) => {
          const optionPath = `${groupPath}.options[${optionIndex}]`;
          if (option.name.trim() === "") {
            issues.push({
              code: "blank_name",
              path: `${optionPath}.name`,
              message: "選項名稱不可空白",
            });
          }
          if (!isTwdAmount(option.priceDeltaTwd)) {
            issues.push({
              code: "missing_price",
              path: `${optionPath}.priceDeltaTwd`,
              message: "選項加價必須是非負整數 TWD",
            });
          }
        });
      });
    });
  });

  for (const warning of draft.warnings) {
    if (!warning.resolved) {
      issues.push({
        code: warning.code,
        path: `warnings[${warning.jobId}:${warning.index}]`,
        message: warning.message,
      });
    }
  }

  return issues;
}
