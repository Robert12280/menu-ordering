import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  MenuDraft,
  MenuDraftCategory,
  MenuDraftWarning,
  RecognitionWarningCode,
} from "../domain/menu-draft";
import type { MenuSnapshot } from "../domain/menu-snapshot";
import {
  createServiceRoleSupabaseClient,
  createUserScopedSupabaseClient,
} from "@/lib/supabase/server";
import type { Database, Json } from "@/types/database";

export type MenuReviewErrorCode =
  | "unauthorized"
  | "not_found"
  | "stale_version"
  | "not_reviewing"
  | "invalid_menu"
  | "save_failed"
  | "publish_failed";

export class MenuReviewError extends Error {
  constructor(
    public readonly code: MenuReviewErrorCode,
    public readonly latestDraft?: MenuDraft,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = "MenuReviewError";
  }
}

export interface SaveMenuDraftInput {
  roomId: string;
  expectedVersion: number;
  categories: MenuDraftCategory[];
  resolvedWarnings: Array<{ jobId: string; index: number }>;
}

export interface PublishRoomInput {
  roomId: string;
  expectedVersion: number;
}

export interface AuthorizedMenuHost {
  roomId: string;
  hostId: string;
}

export interface PublishedRoom {
  inviteToken: string;
  snapshot: MenuSnapshot;
}

interface WarningRow {
  id: string;
  warnings: Json;
  warnings_resolved_at: string | null;
  resolved_warning_indexes?: number[] | null;
}

interface DraftRpcResult {
  outcome: "saved" | "stale";
  draft: MenuDraft;
}

function isWarningCode(value: unknown): value is RecognitionWarningCode {
  return (
    value === "missing_price" ||
    value === "possible_duplicate" ||
    value === "unclear_relationship"
  );
}

function warningsFromRows(rows: WarningRow[]): MenuDraftWarning[] {
  return rows.flatMap((row) => {
    if (!Array.isArray(row.warnings)) return [];
    const resolvedIndexes = new Set(row.resolved_warning_indexes ?? []);
    return row.warnings.flatMap((warning, index) => {
      if (
        warning === null ||
        Array.isArray(warning) ||
        typeof warning !== "object" ||
        !isWarningCode(warning.code) ||
        typeof warning.message !== "string"
      ) {
        return [];
      }
      return [
        {
          jobId: row.id,
          index,
          code: warning.code,
          message: warning.message,
          resolved:
            row.warnings_resolved_at !== null || resolvedIndexes.has(index),
        },
      ];
    });
  });
}

async function verifiedHost(): Promise<{
  hostId: string;
  userSupabase: SupabaseClient<Database>;
}> {
  const userSupabase = await createUserScopedSupabaseClient();
  const { data, error } = await userSupabase.auth.getUser();
  if (error || !data.user) throw new MenuReviewError("unauthorized");
  return { hostId: data.user.id, userSupabase };
}

async function assertHostRoom(
  userSupabase: SupabaseClient<Database>,
  roomId: string,
) {
  const { data, error } = await userSupabase
    .from("rooms")
    .select("id")
    .eq("id", roomId)
    .maybeSingle();
  if (error || data?.id !== roomId) throw new MenuReviewError("not_found");
}

export async function authorizeMenuHost(
  roomId: string,
): Promise<AuthorizedMenuHost> {
  const { hostId, userSupabase } = await verifiedHost();
  await assertHostRoom(userSupabase, roomId);
  return { roomId, hostId };
}

export async function loadMenuReview(roomId: string): Promise<{
  draft: MenuDraft;
  imageUrls: string[];
  roomStatus: "reviewing" | "open";
}> {
  const { hostId, userSupabase } = await verifiedHost();
  await assertHostRoom(userSupabase, roomId);
  const service = createServiceRoleSupabaseClient();
  const roomResult = await userSupabase
    .from("rooms")
    .select("id, menu_version, status")
    .eq("id", roomId)
    .eq("host_user_id", hostId)
    .maybeSingle();
  if (roomResult.error || !roomResult.data) {
    throw new MenuReviewError("not_found");
  }
  if (
    roomResult.data.status !== "reviewing" &&
    roomResult.data.status !== "open"
  ) {
    throw new MenuReviewError("not_reviewing");
  }

  const [categoriesResult, itemsResult, groupsResult, optionsResult, jobsResult, imagesResult] =
    await Promise.all([
      userSupabase
        .from("categories")
        .select("id, name, position")
        .eq("room_id", roomId)
        .order("position"),
      userSupabase
        .from("menu_items")
        .select("id, category_id, name, description, base_price_twd, position")
        .eq("room_id", roomId)
        .order("position"),
      userSupabase
        .from("option_groups")
        .select("id, menu_item_id, name, min_select, max_select, position")
        .eq("room_id", roomId)
        .order("position"),
      userSupabase
        .from("menu_options")
        .select("id, option_group_id, name, price_delta_twd, position")
        .eq("room_id", roomId)
        .order("position"),
      userSupabase
        .from("recognition_jobs")
        .select("id, warnings, warnings_resolved_at, resolved_warning_indexes")
        .eq("room_id", roomId)
        .order("created_at"),
      userSupabase
        .from("menu_images")
        .select("storage_path, position")
        .eq("room_id", roomId)
        .order("position"),
    ]);

  const firstError = [
    categoriesResult,
    itemsResult,
    groupsResult,
    optionsResult,
    jobsResult,
    imagesResult,
  ].find((result) => result.error)?.error;
  if (firstError) {
    throw new MenuReviewError("not_found", undefined, { cause: firstError });
  }

  const options = optionsResult.data ?? [];
  const groups = groupsResult.data ?? [];
  const items = itemsResult.data ?? [];
  let categories: MenuDraftCategory[] = (categoriesResult.data ?? []).map((category) => ({
    id: category.id,
    name: category.name,
    items: items
      .filter((item) => item.category_id === category.id)
      .sort((left, right) => left.position - right.position)
      .map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        basePriceTwd: item.base_price_twd,
        optionGroups: groups
          .filter((group) => group.menu_item_id === item.id)
          .sort((left, right) => left.position - right.position)
          .map((group) => ({
            id: group.id,
            name: group.name,
            minSelect: group.min_select,
            maxSelect: group.max_select,
            options: options
              .filter((option) => option.option_group_id === group.id)
              .sort((left, right) => left.position - right.position)
              .map((option) => ({
                id: option.id,
                name: option.name,
                priceDeltaTwd: option.price_delta_twd,
              })),
          })),
      })),
  }));

  let warnings = warningsFromRows((jobsResult.data ?? []) as WarningRow[]);
  if (roomResult.data.status === "open") {
    const { data: snapshotData, error: snapshotError } = await service.rpc(
      "get_published_menu_snapshot",
      { p_room_id: roomId },
    );
    if (snapshotError || !snapshotData) throw new MenuReviewError("not_found");
    const snapshot = snapshotData as unknown as MenuSnapshot;
    categories = snapshot.categories.map((category) => ({
      id: category.id,
      name: category.name,
      items: category.items.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        basePriceTwd: item.basePriceTwd,
        optionGroups: item.optionGroups.map((group) => ({
          id: group.id,
          name: group.name,
          minSelect: group.minSelect,
          maxSelect: group.maxSelect,
          options: group.options.map((option) => ({
            id: option.id,
            name: option.name,
            priceDeltaTwd: option.priceDeltaTwd,
          })),
        })),
      })),
    }));
    warnings = [];
  }

  const imageUrls = await Promise.all(
    (imagesResult.data ?? []).map(async (image) => {
      const { data, error } = await service.storage
        .from("menu-images")
        .createSignedUrl(image.storage_path, 300);
      if (error || !data?.signedUrl) {
        throw new MenuReviewError("not_found");
      }
      return data.signedUrl;
    }),
  );

  return {
    draft: {
      version: roomResult.data.menu_version,
      categories,
      warnings,
    },
    imageUrls,
    roomStatus: roomResult.data.status,
  };
}

export async function saveMenuDraft(
  input: SaveMenuDraftInput,
  authorization: AuthorizedMenuHost,
): Promise<MenuDraft> {
  if (authorization.roomId !== input.roomId) {
    throw new MenuReviewError("not_found");
  }
  const service = createServiceRoleSupabaseClient();
  const { data, error } = await service.rpc("save_menu_draft", {
    p_room_id: input.roomId,
    p_host_user_id: authorization.hostId,
    p_expected_version: input.expectedVersion,
    p_categories: input.categories as unknown as Json,
    p_resolved_warnings: input.resolvedWarnings as unknown as Json,
  });
  if (error || !data) {
    const code = error?.message.includes("invalid menu draft")
      ? "invalid_menu"
      : error?.message.includes("room must be reviewing")
        ? "not_reviewing"
        : error?.message.includes("not owned")
          ? "not_found"
          : "save_failed";
    throw new MenuReviewError(code, undefined, { cause: error ?? undefined });
  }
  const result = data as unknown as DraftRpcResult;
  if (result.outcome === "stale") {
    throw new MenuReviewError("stale_version", result.draft);
  }
  return result.draft;
}

export async function publishRoom(
  input: PublishRoomInput,
  authorization: AuthorizedMenuHost,
): Promise<PublishedRoom> {
  if (authorization.roomId !== input.roomId) {
    throw new MenuReviewError("not_found");
  }
  const service = createServiceRoleSupabaseClient();
  const { data, error } = await service.rpc("publish_menu_snapshot", {
    p_room_id: input.roomId,
    p_host_user_id: authorization.hostId,
    p_expected_version: input.expectedVersion,
  });
  if (error || !data) {
    const code = error?.message.includes("stale menu version")
      ? "stale_version"
      : error?.message.includes("room must be reviewing")
        ? "not_reviewing"
        : error?.message.includes("not owned")
          ? "not_found"
          : error?.message.includes("menu ") ||
              error?.message.includes("recognition warning")
            ? "invalid_menu"
            : "publish_failed";
    throw new MenuReviewError(code, undefined, { cause: error ?? undefined });
  }
  return data as unknown as PublishedRoom;
}

export async function rotateRoomInvite(
  authorization: AuthorizedMenuHost,
): Promise<{ inviteToken: string }> {
  const service = createServiceRoleSupabaseClient();
  const { data, error } = await service.rpc("rotate_room_invite_for_host", {
    p_room_id: authorization.roomId,
    p_host_user_id: authorization.hostId,
  });
  if (error || !data) {
    const code = error?.message.includes("only open")
      ? "not_reviewing"
      : error?.message.includes("not owned")
        ? "not_found"
        : "publish_failed";
    throw new MenuReviewError(code, undefined, { cause: error ?? undefined });
  }
  return { inviteToken: data };
}
