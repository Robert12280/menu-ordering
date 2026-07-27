import type { MenuDraftCategory } from "../../domain/menu-draft";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { menuIssueFieldId, useMenuIssue } from "./menu-issue-summary";

export interface MenuCategoryEditorProps {
  category: MenuDraftCategory;
  categoryIndex: number;
  disabled: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onChange: (
    categoryIndex: number,
    category: MenuDraftCategory,
  ) => void;
  onMove: (categoryIndex: number, offset: -1 | 1) => void;
  onRemove: (categoryIndex: number) => void;
}

export function MenuCategoryEditor({
  category,
  categoryIndex,
  disabled,
  canMoveUp,
  canMoveDown,
  onChange,
  onMove,
  onRemove,
}: MenuCategoryEditorProps) {
  const namePath = `categories[${categoryIndex}].name`;
  const nameIssue = useMenuIssue(namePath);
  const nameFieldId = menuIssueFieldId(namePath);
  const categoryLabel = category.name || categoryIndex + 1;

  return (
    <div className="menu-category-editor">
      <Field
        id={nameFieldId}
        label={`分類 ${categoryIndex + 1} 名稱`}
        error={nameIssue?.message}
      >
        <input
          id={nameFieldId}
          value={category.name}
          disabled={disabled}
          onChange={(event) =>
            onChange(categoryIndex, {
              ...category,
              name: event.currentTarget.value,
            })
          }
        />
      </Field>
      <div className="menu-editor-node-actions">
        <Button
          variant="text"
          aria-label={`將分類 ${categoryLabel}往上移`}
          disabled={disabled || !canMoveUp}
          onClick={() => onMove(categoryIndex, -1)}
        >
          往上
        </Button>
        <Button
          variant="text"
          aria-label={`將分類 ${categoryLabel}往下移`}
          disabled={disabled || !canMoveDown}
          onClick={() => onMove(categoryIndex, 1)}
        >
          往下
        </Button>
        <Button
          variant="danger"
          aria-label={`刪除分類 ${categoryLabel}`}
          disabled={disabled}
          onClick={() => onRemove(categoryIndex)}
        >
          刪除分類
        </Button>
      </div>
    </div>
  );
}
