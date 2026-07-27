import type {
  MenuDraftItem,
  MenuDraftOptionGroup,
} from "../../domain/menu-draft";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { menuIssueFieldId, useMenuIssues } from "./menu-issue-summary";

export interface MenuItemEditorProps {
  item: MenuDraftItem;
  categoryIndex: number;
  itemIndex: number;
  disabled: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onChange: (
    categoryIndex: number,
    itemIndex: number,
    item: MenuDraftItem,
  ) => void;
  onMove: (
    categoryIndex: number,
    itemIndex: number,
    offset: -1 | 1,
  ) => void;
  onRemove: (categoryIndex: number, itemIndex: number) => void;
  onAddGroup: (categoryIndex: number, itemIndex: number) => void;
  onAddOption: (
    categoryIndex: number,
    itemIndex: number,
    groupIndex: number,
  ) => void;
}

function moveAt<T>(values: T[], index: number, offset: -1 | 1): T[] {
  const destination = index + offset;
  if (destination < 0 || destination >= values.length) return values;
  const next = [...values];
  [next[index], next[destination]] = [next[destination], next[index]];
  return next;
}

export function MenuItemEditor({
  item,
  categoryIndex,
  itemIndex,
  disabled,
  canMoveUp,
  canMoveDown,
  onChange,
  onMove,
  onRemove,
  onAddGroup,
  onAddOption,
}: MenuItemEditorProps) {
  const itemPath = `categories[${categoryIndex}].items[${itemIndex}]`;
  const namePath = `${itemPath}.name`;
  const pricePath = `${itemPath}.basePriceTwd`;
  const issuesByPath = useMenuIssues();
  const nameIssue = issuesByPath.get(namePath);
  const priceIssue = issuesByPath.get(pricePath);
  const nameFieldId = menuIssueFieldId(namePath);
  const descriptionFieldId = `${menuIssueFieldId(itemPath)}-description`;
  const priceFieldId = menuIssueFieldId(pricePath);
  const itemLabel = item.name || itemIndex + 1;

  function emit(next: MenuDraftItem) {
    onChange(categoryIndex, itemIndex, next);
  }

  function emitGroup(
    groupIndex: number,
    update: (group: MenuDraftOptionGroup) => MenuDraftOptionGroup,
  ) {
    emit({
      ...item,
      optionGroups: item.optionGroups.map((group, index) =>
        index === groupIndex ? update(group) : group,
      ),
    });
  }

  return (
    <article className="menu-item-editor">
      <div className="menu-item-core-fields">
        <Field
          id={nameFieldId}
          label={`品項 ${itemIndex + 1} 名稱`}
          error={nameIssue?.message}
        >
          <input
            id={nameFieldId}
            value={item.name}
            disabled={disabled}
            onChange={(event) =>
              emit({ ...item, name: event.currentTarget.value })
            }
          />
        </Field>
        <Field
          id={descriptionFieldId}
          label={`品項 ${itemIndex + 1} 說明`}
        >
          <textarea
            id={descriptionFieldId}
            value={item.description ?? ""}
            disabled={disabled}
            onChange={(event) =>
              emit({
                ...item,
                description:
                  event.currentTarget.value === ""
                    ? null
                    : event.currentTarget.value,
              })
            }
          />
        </Field>
        <Field
          id={priceFieldId}
          label={`品項 ${itemIndex + 1} 價格（TWD 整數）`}
          error={priceIssue?.message}
        >
          <input
            id={priceFieldId}
            type="number"
            min="0"
            step="1"
            value={item.basePriceTwd ?? ""}
            disabled={disabled}
            onChange={(event) =>
              emit({
                ...item,
                basePriceTwd:
                  event.currentTarget.value === ""
                    ? null
                    : Number(event.currentTarget.value),
              })
            }
          />
        </Field>
      </div>

      <div className="menu-editor-node-actions">
        <Button
          variant="text"
          aria-label={`將品項 ${itemLabel}往上移`}
          disabled={disabled || !canMoveUp}
          onClick={() => onMove(categoryIndex, itemIndex, -1)}
        >
          往上
        </Button>
        <Button
          variant="text"
          aria-label={`將品項 ${itemLabel}往下移`}
          disabled={disabled || !canMoveDown}
          onClick={() => onMove(categoryIndex, itemIndex, 1)}
        >
          往下
        </Button>
        <Button
          variant="danger"
          aria-label={`刪除品項 ${itemIndex + 1}`}
          disabled={disabled}
          onClick={() => onRemove(categoryIndex, itemIndex)}
        >
          刪除品項
        </Button>
      </div>

      <ol className="menu-option-groups">
        {item.optionGroups.map((group, groupIndex) => {
          const groupPath = `${itemPath}.optionGroups[${groupIndex}]`;
          const groupNamePath = `${groupPath}.name`;
          const optionsPath = `${groupPath}.options`;
          const groupIssue = issuesByPath.get(groupPath);
          const groupNameIssue = issuesByPath.get(groupNamePath);
          const optionsIssue = issuesByPath.get(optionsPath);
          const groupNameFieldId = menuIssueFieldId(groupNamePath);
          const minFieldId = menuIssueFieldId(groupPath);
          const maxFieldId = `${minFieldId}-max`;
          const addOptionId = menuIssueFieldId(optionsPath);
          const groupLabel = group.name || groupIndex + 1;

          return (
            <li key={group.id} className="menu-option-group">
              <div className="menu-option-group-fields">
                <Field
                  id={groupNameFieldId}
                  label={`選項群組 ${groupIndex + 1} 名稱`}
                  error={groupNameIssue?.message}
                >
                  <input
                    id={groupNameFieldId}
                    value={group.name}
                    disabled={disabled}
                    onChange={(event) =>
                      emitGroup(groupIndex, (current) => ({
                        ...current,
                        name: event.currentTarget.value,
                      }))
                    }
                  />
                </Field>
                <Field
                  id={minFieldId}
                  label={`選項群組 ${groupIndex + 1} 最少選擇`}
                  error={groupIssue?.message}
                >
                  <input
                    id={minFieldId}
                    type="number"
                    min="0"
                    step="1"
                    value={group.minSelect}
                    disabled={disabled}
                    onChange={(event) =>
                      emitGroup(groupIndex, (current) => ({
                        ...current,
                        minSelect: Number(event.currentTarget.value),
                      }))
                    }
                  />
                </Field>
                <Field
                  id={maxFieldId}
                  label={`選項群組 ${groupIndex + 1} 最多選擇`}
                >
                  <input
                    id={maxFieldId}
                    type="number"
                    min="1"
                    step="1"
                    value={group.maxSelect}
                    disabled={disabled}
                    onChange={(event) =>
                      emitGroup(groupIndex, (current) => ({
                        ...current,
                        maxSelect: Number(event.currentTarget.value),
                      }))
                    }
                  />
                </Field>
              </div>

              <div className="menu-editor-node-actions">
                <Button
                  variant="text"
                  aria-label={`將選項群組 ${groupLabel}往上移`}
                  disabled={disabled || groupIndex === 0}
                  onClick={() =>
                    emit({
                      ...item,
                      optionGroups: moveAt(
                        item.optionGroups,
                        groupIndex,
                        -1,
                      ),
                    })
                  }
                >
                  往上
                </Button>
                <Button
                  variant="text"
                  aria-label={`將選項群組 ${groupLabel}往下移`}
                  disabled={
                    disabled || groupIndex === item.optionGroups.length - 1
                  }
                  onClick={() =>
                    emit({
                      ...item,
                      optionGroups: moveAt(
                        item.optionGroups,
                        groupIndex,
                        1,
                      ),
                    })
                  }
                >
                  往下
                </Button>
                <Button
                  variant="danger"
                  aria-label={`刪除選項群組 ${groupIndex + 1}`}
                  disabled={disabled}
                  onClick={() =>
                    emit({
                      ...item,
                      optionGroups: item.optionGroups.filter(
                        (_, index) => index !== groupIndex,
                      ),
                    })
                  }
                >
                  刪除選項群組
                </Button>
              </div>

              <ol className="menu-options">
                {group.options.map((option, optionIndex) => {
                  const optionPath = `${groupPath}.options[${optionIndex}]`;
                  const optionNamePath = `${optionPath}.name`;
                  const optionPricePath = `${optionPath}.priceDeltaTwd`;
                  const optionNameIssue = issuesByPath.get(optionNamePath);
                  const optionPriceIssue = issuesByPath.get(optionPricePath);
                  const optionNameFieldId =
                    menuIssueFieldId(optionNamePath);
                  const optionPriceFieldId =
                    menuIssueFieldId(optionPricePath);
                  const optionLabel = option.name || optionIndex + 1;

                  return (
                    <li key={option.id} className="menu-option">
                      <div className="menu-option-fields">
                        <Field
                          id={optionNameFieldId}
                          label={`選項 ${optionIndex + 1} 名稱`}
                          error={optionNameIssue?.message}
                        >
                          <input
                            id={optionNameFieldId}
                            value={option.name}
                            disabled={disabled}
                            onChange={(event) =>
                              emitGroup(groupIndex, (current) => ({
                                ...current,
                                options: current.options.map(
                                  (candidate, index) =>
                                    index === optionIndex
                                      ? {
                                          ...candidate,
                                          name: event.currentTarget.value,
                                        }
                                      : candidate,
                                ),
                              }))
                            }
                          />
                        </Field>
                        <Field
                          id={optionPriceFieldId}
                          label={`選項 ${optionIndex + 1} 加價（TWD 整數）`}
                          error={optionPriceIssue?.message}
                        >
                          <input
                            id={optionPriceFieldId}
                            type="number"
                            min="0"
                            step="1"
                            value={option.priceDeltaTwd ?? ""}
                            disabled={disabled}
                            onChange={(event) =>
                              emitGroup(groupIndex, (current) => ({
                                ...current,
                                options: current.options.map(
                                  (candidate, index) =>
                                    index === optionIndex
                                      ? {
                                          ...candidate,
                                          priceDeltaTwd:
                                            event.currentTarget.value === ""
                                              ? null
                                              : Number(
                                                  event.currentTarget.value,
                                                ),
                                        }
                                      : candidate,
                                ),
                              }))
                            }
                          />
                        </Field>
                      </div>

                      <div className="menu-editor-node-actions">
                        <Button
                          variant="text"
                          aria-label={`將選項 ${optionLabel}往上移`}
                          disabled={disabled || optionIndex === 0}
                          onClick={() =>
                            emitGroup(groupIndex, (current) => ({
                              ...current,
                              options: moveAt(
                                current.options,
                                optionIndex,
                                -1,
                              ),
                            }))
                          }
                        >
                          往上
                        </Button>
                        <Button
                          variant="text"
                          aria-label={`將選項 ${optionLabel}往下移`}
                          disabled={
                            disabled ||
                            optionIndex === group.options.length - 1
                          }
                          onClick={() =>
                            emitGroup(groupIndex, (current) => ({
                              ...current,
                              options: moveAt(
                                current.options,
                                optionIndex,
                                1,
                              ),
                            }))
                          }
                        >
                          往下
                        </Button>
                        <Button
                          variant="danger"
                          aria-label={`刪除選項 ${optionIndex + 1}`}
                          disabled={disabled}
                          onClick={() =>
                            emitGroup(groupIndex, (current) => ({
                              ...current,
                              options: current.options.filter(
                                (_, index) => index !== optionIndex,
                              ),
                            }))
                          }
                        >
                          刪除選項
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {optionsIssue ? (
                <p
                  id={`${addOptionId}-error`}
                  className="field-error"
                  role="alert"
                >
                  {optionsIssue.message}
                </p>
              ) : null}
              <Button
                id={addOptionId}
                variant="secondary"
                disabled={disabled}
                aria-invalid={optionsIssue ? true : undefined}
                aria-describedby={
                  optionsIssue ? `${addOptionId}-error` : undefined
                }
                aria-label={`在${group.name || `選項群組 ${groupIndex + 1}`}新增選項`}
                onClick={() =>
                  onAddOption(categoryIndex, itemIndex, groupIndex)
                }
              >
                新增選項
              </Button>
            </li>
          );
        })}
      </ol>

      <Button
        variant="secondary"
        disabled={disabled}
        aria-label={`在${item.name || `品項 ${itemIndex + 1}`}新增選項群組`}
        onClick={() => onAddGroup(categoryIndex, itemIndex)}
      >
        新增選項群組
      </Button>
    </article>
  );
}
