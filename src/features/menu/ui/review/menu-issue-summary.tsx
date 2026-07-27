import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import type { MenuIssue } from "../../domain/menu-draft";
import { Button } from "@/ui/button";
import { InlineNotice } from "@/ui/inline-notice";

export interface MenuIssueSummaryProps {
  issues: MenuIssue[];
  onSelectIssue: (issue: MenuIssue) => void;
}

const MenuIssuesContext = createContext<ReadonlyMap<string, MenuIssue>>(
  new Map(),
);

export function menuIssueFieldId(path: string): string {
  return `menu-field-${path.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

export function MenuIssuesProvider({
  issues,
  children,
}: {
  issues: MenuIssue[];
  children: ReactNode;
}) {
  const issuesByPath = useMemo(
    () => new Map(issues.map((issue) => [issue.path, issue])),
    [issues],
  );

  return (
    <MenuIssuesContext.Provider value={issuesByPath}>
      {children}
    </MenuIssuesContext.Provider>
  );
}

export function useMenuIssue(path: string): MenuIssue | undefined {
  return useContext(MenuIssuesContext).get(path);
}

export function useMenuIssues(): ReadonlyMap<string, MenuIssue> {
  return useContext(MenuIssuesContext);
}

export function MenuIssueSummary({
  issues,
  onSelectIssue,
}: MenuIssueSummaryProps) {
  if (issues.length === 0) {
    return (
      <InlineNotice tone="success">所有菜單欄位都已通過檢查。</InlineNotice>
    );
  }

  return (
    <section className="menu-issue-summary" aria-labelledby="menu-issues-title">
      <h2 id="menu-issues-title">待處理問題</h2>
      <ul>
        {issues.map((issue, index) => (
          <li key={`${issue.path}:${issue.code}:${index}`}>
            <Button
              variant="text"
              onClick={() => onSelectIssue(issue)}
            >
              {issue.message}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
