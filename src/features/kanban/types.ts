import type { Json } from "@/lib/database.types";
import {
  STUDIO_TIMEZONE,
  addDaysYmd,
  formatStudioShortDay,
} from "@/lib/format";
import type { StaffDirectoryEntry, Tables } from "@/lib/supabase";

export type TaskRow = Tables<"tasks">;
export type TaskTemplateRow = Tables<"task_templates">;

export type TaskStatus = "todo" | "in_progress" | "ready_review" | "done";
export type ActiveTaskStatus = "todo" | "in_progress" | "ready_review";
export type TaskType = "daily" | "ops" | "shoot";
export type TaskPriority = "low" | "normal" | "urgent";
export type ShootStage =
  | "queued"
  | "shooting"
  | "editing"
  | "printing_qa"
  | "ready_pickup";

export type ScheduleFilter = "today_overdue" | "upcoming" | "all";
export type TypeFilter = "all" | "daily_ops" | "shoot";
export type BoardViewMode = "employee" | "status";

export interface ColumnDefinition {
  status: ActiveTaskStatus;
  label: string;
  shortLabel: string;
  emptyHint: string;
}

export const ACTIVE_COLUMNS: readonly ColumnDefinition[] = [
  {
    status: "todo",
    label: "To Do",
    shortLabel: "To Do",
    emptyHint: "No tasks waiting here.",
  },
  {
    status: "in_progress",
    label: "In Progress",
    shortLabel: "In Progress",
    emptyHint: "Nothing currently underway.",
  },
  {
    status: "ready_review",
    label: "Ready / Review",
    shortLabel: "Review",
    emptyHint: "No cards awaiting QA or pickup.",
  },
] as const;

export interface ShootStageMeta {
  value: ShootStage;
  label: string;
  shortLabel: string;
  column: ActiveTaskStatus;
}

export const SHOOT_STAGES: readonly ShootStageMeta[] = [
  { value: "queued", label: "Queued", shortLabel: "Queued", column: "todo" },
  {
    value: "shooting",
    label: "Shooting",
    shortLabel: "Shoot",
    column: "in_progress",
  },
  {
    value: "editing",
    label: "Editing",
    shortLabel: "Edit",
    column: "in_progress",
  },
  {
    value: "printing_qa",
    label: "Printing / QA",
    shortLabel: "Print",
    column: "in_progress",
  },
  {
    value: "ready_pickup",
    label: "Ready / Pickup",
    shortLabel: "Pickup",
    column: "ready_review",
  },
] as const;

export const ISO_WEEKDAYS: readonly { value: number; short: string; label: string }[] = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
  { value: 7, short: "Sun", label: "Sunday" },
] as const;

export const TASK_SELECT_WITH_ORDER =
  "*, order:orders(id, order_no, customer_name, booking_type, session_at, total_pax, payment_status, voucher_notes, notes, order_items(id, item_type, item_id, item_name_snapshot, quantity), order_backdrops(id, backdrop_id, backdrop_name_snapshot, backdrops(hex_color, backdrop_type)), order_promotions(id, promo_name_snapshot, promo_type_snapshot, freebie_snapshot))";

export interface TaskOrderItemRel {
  id: string;
  item_type: string;
  item_id: string;
  item_name_snapshot: string;
  quantity: number;
}

export interface TaskOrderBackdropRel {
  id: string;
  backdrop_id: string;
  backdrop_name_snapshot: string;
  backdrops: {
    hex_color: string;
    backdrop_type: string;
  } | null;
}

export interface TaskOrderPromotionRel {
  id: string;
  promo_name_snapshot: string;
  promo_type_snapshot: string;
  freebie_snapshot: string | null;
}

export interface TaskOrderRelation {
  id: string;
  order_no: string;
  customer_name: string;
  booking_type: string;
  session_at: string;
  total_pax: number;
  payment_status: string;
  voucher_notes: string | null;
  notes: string | null;
  order_items: TaskOrderItemRel[];
  order_backdrops: TaskOrderBackdropRel[];
  order_promotions: TaskOrderPromotionRel[];
}

export interface TaskWithOrder extends TaskRow {
  order: TaskOrderRelation | null;
}

export interface ShootBackdropChip {
  id: string;
  name: string;
  hexColor: string;
}

export const LINKED_CHILD_ORDER_SELECT =
  "id, parent_order_id, order_no, created_at, order_backdrops(id, backdrop_id, backdrop_name_snapshot, backdrops(hex_color, backdrop_type)), order_items(id, item_type, item_id, item_name_snapshot, quantity)";

export interface LinkedChildOrderRel {
  id: string;
  parent_order_id: string | null;
  order_no: string;
  created_at: string;
  order_backdrops: TaskOrderBackdropRel[];
  order_items: TaskOrderItemRel[];
}

export interface MidShootAddonEntry {
  orderNo: string;
  items: string[];
  backdrops: string[];
}

export interface BackdropLookupItem {
  id: string;
  name: string;
  hex_color: string;
}

export interface ShootCardMeta {
  orderNo: string;
  customerName: string;
  packageName: string | null;
  bookingType: string | null;
  totalPax: number | null;
  extraMidShootPax: number;
  sessionAt: string | null;
  backdrops: ShootBackdropChip[];
  printsSummary: string | null;
  perksSummary: string | null;
  freebies: string[];
  addonSummary: string[];
  midShootAddons: MidShootAddonEntry[];
  requiresEditing: boolean;
}

export interface EnrichedTask extends TaskWithOrder {
  shootMeta: ShootCardMeta | null;
}

export interface PackageLookupItem {
  id: string;
  name: string;
  duration_mins: number;
  included_strips: number;
  included_polaroids: number;
  included_postcards: number;
  perks_summary: string | null;
}

export interface AddonLookupItem {
  id: string;
  name: string;
  category: string;
  requires_editing: boolean;
}

export interface SlaInfo {
  state: "none" | "normal" | "warning" | "overdue" | "met" | "late";
  label: string;
  diffMs: number;
}

export interface StaffDailyProgress {
  userId: string;
  fullName: string;
  scheduleColor: string | null;
  dailyDone: number;
  dailyTotal: number;
  shootDone: number;
  shootTotal: number;
  totalDone: number;
  totalCount: number;
}

export interface DailyProgressSummary {
  totalCount: number;
  doneCount: number;
  pct: number;
  dailyDone: number;
  dailyTotal: number;
  shootDone: number;
  shootTotal: number;
  byStaff: StaffDailyProgress[];
}

export function isShootStage(value: string | null | undefined): value is ShootStage {
  return SHOOT_STAGES.some((s) => s.value === value);
}

export function getShootStageMeta(stage: string | null | undefined): ShootStageMeta {
  return SHOOT_STAGES.find((s) => s.value === stage) ?? SHOOT_STAGES[0];
}

export function getNextShootStage(stage: string | null | undefined): ShootStage | null {
  const idx = SHOOT_STAGES.findIndex((s) => s.value === stage);
  if (idx < 0 || idx >= SHOOT_STAGES.length - 1) return null;
  return SHOOT_STAGES[idx + 1].value;
}

export function getSyncedStatusForStage(stage: ShootStage): ActiveTaskStatus {
  if (stage === "queued") return "todo";
  if (stage === "ready_pickup") return "ready_review";
  return "in_progress";
}

export function getSyncedStageForColumn(
  targetStatus: ActiveTaskStatus,
  currentStage: string | null | undefined
): ShootStage {
  if (targetStatus === "todo") return "queued";
  if (targetStatus === "ready_review") return "ready_pickup";
  if (
    currentStage === "shooting" ||
    currentStage === "editing" ||
    currentStage === "printing_qa"
  ) {
    return currentStage;
  }
  return "shooting";
}

/**
 * Converts an ISO timestamp to YYYY-MM-DD in Asia/Manila (never UTC slice).
 */
export function toStudioYmd(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: STUDIO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dt);
}

export function studioYmdStartIso(ymd: string): string {
  return `${ymd}T00:00:00+08:00`;
}

export function studioYmdEndIso(ymd: string): string {
  return `${ymd}T23:59:59.999+08:00`;
}

export interface ScheduleBadgeInfo {
  bucket: "overdue" | "today" | "upcoming";
  label: string;
}

export function getTaskScheduleBucket(
  scheduledDate: string,
  studioToday: string
): "overdue" | "today" | "upcoming" {
  if (scheduledDate < studioToday) return "overdue";
  if (scheduledDate === studioToday) return "today";
  return "upcoming";
}

export function getScheduleBadgeInfo(
  scheduledDate: string,
  studioToday: string
): ScheduleBadgeInfo {
  const bucket = getTaskScheduleBucket(scheduledDate, studioToday);
  const short = formatStudioShortDay(scheduledDate);
  if (bucket === "overdue") {
    return { bucket: "overdue", label: `Overdue · ${short.monthDay}` };
  }
  if (bucket === "today") {
    return { bucket: "today", label: "Today" };
  }
  if (scheduledDate === addDaysYmd(studioToday, 1)) {
    return { bucket: "upcoming", label: "Tomorrow" };
  }
  return { bucket: "upcoming", label: `Upcoming · ${short.monthDay}` };
}

function formatDurationCompact(absMs: number): string {
  const totalMins = Math.max(0, Math.round(absMs / 60000));
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${Math.max(1, mins)}m`;
}

export function computeSlaInfo(
  dueAt: string | null,
  nowMs: number,
  completedAt?: string | null
): SlaInfo {
  if (!dueAt) {
    return { state: "none", label: "", diffMs: 0 };
  }
  const dueMs = new Date(dueAt).getTime();
  if (Number.isNaN(dueMs)) {
    return { state: "none", label: "", diffMs: 0 };
  }

  if (completedAt) {
    const doneMs = new Date(completedAt).getTime();
    if (!Number.isNaN(doneMs)) {
      const diffMs = dueMs - doneMs;
      if (diffMs >= 0) {
        return { state: "met", label: "SLA Met", diffMs };
      }
      return {
        state: "late",
        label: `Late by ${formatDurationCompact(Math.abs(diffMs))}`,
        diffMs,
      };
    }
  }

  const diffMs = dueMs - nowMs;
  if (diffMs < 0) {
    return {
      state: "overdue",
      label: `Overdue ${formatDurationCompact(Math.abs(diffMs))}`,
      diffMs,
    };
  }
  const fourHoursMs = 4 * 60 * 60 * 1000;
  if (diffMs <= fourHoursMs) {
    return {
      state: "warning",
      label: `${formatDurationCompact(diffMs)} left`,
      diffMs,
    };
  }
  return {
    state: "normal",
    label: `${formatDurationCompact(diffMs)} left`,
    diffMs,
  };
}

function buildPrintsSummaryFromCounts(
  strips: number,
  polaroids: number,
  postcards: number
): string {
  const parts: string[] = [];
  if (strips > 0) parts.push(`${strips} ${strips === 1 ? "strip" : "strips"}`);
  if (polaroids > 0) {
    parts.push(`${polaroids} ${polaroids === 1 ? "polaroid" : "polaroids"}`);
  }
  if (postcards > 0) {
    parts.push(`${postcards} ${postcards === 1 ? "postcard" : "postcards"}`);
  }
  parts.push("Soft copy");
  return parts.join(" · ");
}

function parseOrderTitleFallback(title: string): {
  orderNo: string;
  customerName: string;
} {
  const match = /^(ORD-\d{8}-\d+)\s*[—–-]\s*(.+)$/.exec(title.trim());
  if (match) {
    return { orderNo: match[1], customerName: match[2].trim() };
  }
  const codeOnly = /(ORD-\d{8}-\d+)/.exec(title);
  return {
    orderNo: codeOnly ? codeOnly[1] : "SHOOT",
    customerName: title.trim(),
  };
}

function extractDescriptionField(desc: string | null, prefix: string): string | null {
  if (!desc) return null;
  for (const line of desc.split("\n")) {
    if (line.startsWith(prefix)) {
      const value = line.slice(prefix.length).trim();
      if (value) return value;
    }
  }
  return null;
}

function parseMidShootAddonLine(line: string): MidShootAddonEntry | null {
  const match = /^Mid-shoot Add-on \(([^)]+)\):\s*(.+)$/.exec(line.trim());
  if (!match) return null;
  const orderNo = match[1].trim();
  const rest = match[2].trim();
  const [itemsPart, bdPart] = rest.split("|").map((s) => s.trim());
  const items = itemsPart
    ? itemsPart
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const backdrops =
    bdPart && /^Backdrops:/i.test(bdPart)
      ? bdPart
          .replace(/^Backdrops:\s*/i, "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  return { orderNo, items, backdrops };
}

function appendUniqueBackdrop(
  target: ShootBackdropChip[],
  seenIds: Set<string>,
  seenNames: Set<string>,
  chip: ShootBackdropChip
): void {
  const normName = chip.name.trim().toLowerCase();
  if (!normName) return;
  if (seenIds.has(chip.id) || seenNames.has(normName)) return;
  seenIds.add(chip.id);
  seenNames.add(normName);
  target.push(chip);
}

export function groupLinkedChildrenByParent(
  children: readonly LinkedChildOrderRel[]
): Map<string, LinkedChildOrderRel[]> {
  const map = new Map<string, LinkedChildOrderRel[]>();
  for (const child of children) {
    if (!child.parent_order_id) continue;
    const list = map.get(child.parent_order_id) ?? [];
    list.push(child);
    map.set(child.parent_order_id, list);
  }
  return map;
}

export function enrichTask(
  task: TaskWithOrder,
  packageMap: Map<string, PackageLookupItem>,
  addonMap: Map<string, AddonLookupItem>,
  backdropById: Map<string, BackdropLookupItem> = new Map(),
  backdropByName: Map<string, BackdropLookupItem> = new Map(),
  linkedChildrenByParentId: Map<string, LinkedChildOrderRel[]> = new Map()
): EnrichedTask {
  if (task.task_type !== "shoot") {
    return { ...task, shootMeta: null };
  }

  const desc = task.description ?? "";
  const order = task.order;

  if (order) {
    const pkgItem = order.order_items.find((i) => i.item_type === "package") ?? null;
    const addonItems = order.order_items.filter((i) => i.item_type === "addon");
    const pkgLookup = pkgItem ? packageMap.get(pkgItem.item_id) : undefined;
    const linkedChildren = linkedChildrenByParentId.get(order.id) ?? [];

    let requiresEditing = false;
    const addonSummary = addonItems.map((item) => {
      const addonLookup = addonMap.get(item.item_id);
      if (addonLookup?.requires_editing) {
        requiresEditing = true;
      }
      return item.quantity > 1
        ? `${item.quantity}× ${item.item_name_snapshot}`
        : item.item_name_snapshot;
    });

    // Fallback check on base description (exclude appended child lines so voided children drop cleanly)
    if (!requiresEditing) {
      const baseDescLines = desc
        .split("\n")
        .filter((line) => !line.trim().startsWith("Mid-shoot Add-on"));
      if (baseDescLines.some((line) => line.includes("[EDITING]"))) {
        requiresEditing = true;
      }
    }

    const backdrops: ShootBackdropChip[] = [];
    const seenBdIds = new Set<string>();
    const seenBdNames = new Set<string>();

    // 1. Parent order backdrops
    for (const b of order.order_backdrops) {
      const normName = b.backdrop_name_snapshot.trim().toLowerCase();
      const hex =
        b.backdrops?.hex_color ??
        backdropById.get(b.backdrop_id)?.hex_color ??
        backdropByName.get(normName)?.hex_color ??
        "#D4D4D0";
      appendUniqueBackdrop(backdrops, seenBdIds, seenBdNames, {
        id: b.backdrop_id,
        name: b.backdrop_name_snapshot,
        hexColor: hex,
      });
    }

    // 2. Merge non-voided child order backdrops, add-ons, editing & extra pax
    const midShootAddons: MidShootAddonEntry[] = [];
    let extraMidShootPax = 0;

    for (const child of linkedChildren) {
      const childItems: string[] = [];
      for (const item of child.order_items) {
        if (item.item_type !== "addon") continue;
        const addonLookup = addonMap.get(item.item_id);
        if (addonLookup?.requires_editing) {
          requiresEditing = true;
        }
        if (
          addonLookup &&
          addonLookup.category === "pax" &&
          addonLookup.name.toLowerCase().includes("pax")
        ) {
          extraMidShootPax += item.quantity;
        }
        childItems.push(
          item.quantity > 1
            ? `${item.quantity}× ${item.item_name_snapshot}`
            : item.item_name_snapshot
        );
      }

      const childBackdropNames: string[] = [];
      for (const b of child.order_backdrops) {
        const normName = b.backdrop_name_snapshot.trim().toLowerCase();
        const hex =
          b.backdrops?.hex_color ??
          backdropById.get(b.backdrop_id)?.hex_color ??
          backdropByName.get(normName)?.hex_color ??
          "#D4D4D0";
        childBackdropNames.push(b.backdrop_name_snapshot);
        appendUniqueBackdrop(backdrops, seenBdIds, seenBdNames, {
          id: b.backdrop_id,
          name: b.backdrop_name_snapshot,
          hexColor: hex,
        });
      }

      if (childItems.length > 0 || childBackdropNames.length > 0) {
        midShootAddons.push({
          orderNo: child.order_no,
          items: childItems,
          backdrops: childBackdropNames,
        });
      }
    }

    const printsSummary = pkgLookup
      ? buildPrintsSummaryFromCounts(
          pkgLookup.included_strips,
          pkgLookup.included_polaroids,
          pkgLookup.included_postcards
        )
      : extractDescriptionField(desc, "Prints:") ?? "Soft copy";

    const freebies = order.order_promotions
      .filter((p) => p.promo_type_snapshot === "freebie_voucher")
      .map((p) => p.freebie_snapshot ?? p.promo_name_snapshot);

    return {
      ...task,
      shootMeta: {
        orderNo: order.order_no,
        customerName: order.customer_name,
        packageName: pkgItem?.item_name_snapshot ?? null,
        bookingType: order.booking_type,
        totalPax: order.total_pax,
        extraMidShootPax,
        sessionAt: order.session_at,
        backdrops,
        printsSummary,
        perksSummary: pkgLookup?.perks_summary ?? null,
        freebies,
        addonSummary,
        midShootAddons,
        requiresEditing,
      },
    };
  }

  // Fallback when linked order is restricted (e.g. historical settled shoot in Completed Log for Staff)
  const parsed = parseOrderTitleFallback(task.title);
  const packageLine = extractDescriptionField(desc, "Package:");
  const backdropLine = extractDescriptionField(desc, "Backdrops:");
  const addonLine = extractDescriptionField(desc, "Add-ons:");
  const freebiesLine = extractDescriptionField(desc, "Freebies/Vouchers:");
  const perksLine = extractDescriptionField(desc, "Perks:");

  const backdrops: ShootBackdropChip[] = [];
  const seenBdIds = new Set<string>();
  const seenBdNames = new Set<string>();

  const pushFallbackBackdrop = (name: string, idx: number, prefix: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const lookup = backdropByName.get(trimmed.toLowerCase());
    appendUniqueBackdrop(backdrops, seenBdIds, seenBdNames, {
      id: lookup?.id ?? `${prefix}-${idx}-${trimmed}`,
      name: lookup?.name ?? trimmed,
      hexColor: lookup?.hex_color ?? "#D4D4D0",
    });
  };

  if (backdropLine) {
    backdropLine
      .split(",")
      .forEach((name, idx) => pushFallbackBackdrop(name, idx, "fallback"));
  }

  // Parse any appended "Mid-shoot Add-on (...): ... | Backdrops: ..." lines too
  const midShootAddons: MidShootAddonEntry[] = [];
  extractMidShootAddons(desc).forEach((line, lineIdx) => {
    const entry = parseMidShootAddonLine(line);
    if (!entry) return;
    midShootAddons.push(entry);
    entry.backdrops.forEach((name, bdIdx) =>
      pushFallbackBackdrop(name, bdIdx, `fallback-ms-${lineIdx}`)
    );
  });

  let packageName: string | null = null;
  let printsSummary: string | null = "Soft copy";
  if (packageLine) {
    const [left, right] = packageLine.split("|").map((s) => s.trim());
    packageName = left.replace(/\s*\(.*\)\s*$/, "").trim() || left;
    if (right) {
      const cleaned = right.replace(/^Prints:\s*/i, "").trim();
      printsSummary = cleaned ? `${cleaned} · Soft copy` : "Soft copy";
    }
  }

  return {
    ...task,
    shootMeta: {
      orderNo: parsed.orderNo,
      customerName: parsed.customerName,
      packageName,
      bookingType: null,
      totalPax: null,
      extraMidShootPax: 0,
      sessionAt: null,
      backdrops,
      printsSummary,
      perksSummary: perksLine,
      freebies: freebiesLine
        ? freebiesLine
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
      addonSummary: addonLine
        ? addonLine
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
      midShootAddons,
      requiresEditing: desc.includes("[EDITING]"),
    },
  };
}

export function computeDailyProgress(
  tasks: readonly TaskRow[],
  studioToday: string,
  staffDirectory: readonly StaffDirectoryEntry[]
): DailyProgressSummary {
  const seen = new Set<string>();
  const relevant: TaskRow[] = [];

  for (const task of tasks) {
    if (task.is_archived || seen.has(task.id)) continue;
    const isScheduledToday = task.scheduled_date === studioToday;
    const isCompletedToday =
      task.status === "done" &&
      task.completed_at !== null &&
      toStudioYmd(task.completed_at) === studioToday;
    if (isScheduledToday || isCompletedToday) {
      seen.add(task.id);
      relevant.push(task);
    }
  }

  let dailyTotal = 0;
  let dailyDone = 0;
  let shootTotal = 0;
  let shootDone = 0;

  const staffStats = new Map<
    string,
    { dailyDone: number; dailyTotal: number; shootDone: number; shootTotal: number }
  >();

  for (const task of relevant) {
    const isDone = task.status === "done";
    const isShoot = task.task_type === "shoot";

    if (isShoot) {
      shootTotal += 1;
      if (isDone) shootDone += 1;
    } else {
      dailyTotal += 1;
      if (isDone) dailyDone += 1;
    }

    const ownerId = isDone ? (task.completed_by ?? task.assignee_id) : task.assignee_id;
    if (!ownerId) continue;

    const current = staffStats.get(ownerId) ?? {
      dailyDone: 0,
      dailyTotal: 0,
      shootDone: 0,
      shootTotal: 0,
    };

    if (isShoot) {
      current.shootTotal += 1;
      if (isDone) current.shootDone += 1;
    } else {
      current.dailyTotal += 1;
      if (isDone) current.dailyDone += 1;
    }

    staffStats.set(ownerId, current);
  }

  const totalCount = dailyTotal + shootTotal;
  const doneCount = dailyDone + shootDone;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const byStaff: StaffDailyProgress[] = [];
  for (const member of staffDirectory) {
    const st = staffStats.get(member.id);
    if (!st) continue;
    byStaff.push({
      userId: member.id,
      fullName: member.full_name,
      scheduleColor: member.schedule_color,
      dailyDone: st.dailyDone,
      dailyTotal: st.dailyTotal,
      shootDone: st.shootDone,
      shootTotal: st.shootTotal,
      totalDone: st.dailyDone + st.shootDone,
      totalCount: st.dailyTotal + st.shootTotal,
    });
  }

  byStaff.sort((a, b) => b.totalDone - a.totalDone || a.fullName.localeCompare(b.fullName));

  return {
    totalCount,
    doneCount,
    pct,
    dailyDone,
    dailyTotal,
    shootDone,
    shootTotal,
    byStaff,
  };
}

export function parseSpawnDailyTasksResponse(
  data: Json | null
): { target_date: string; created_count: number } | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }
  const obj = data as Record<string, Json | undefined>;
  const targetDate = typeof obj.target_date === "string" ? obj.target_date : null;
  const createdCount =
    typeof obj.created_count === "number" ? obj.created_count : null;
  if (!targetDate || createdCount === null) return null;
  return { target_date: targetDate, created_count: createdCount };
}

export function getStaffInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getFirstName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts[0] ?? name;
}

export function formatWeekdaysSummary(days: readonly number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 7) return "Every day";
  if (
    sorted.length === 5 &&
    sorted.every((d, idx) => d === idx + 1)
  ) {
    return "Mon–Fri";
  }
  if (sorted.length === 2 && sorted[0] === 6 && sorted[1] === 7) {
    return "Sat–Sun";
  }
  if (sorted.length === 0) return "No active days";
  return sorted
    .map((d) => ISO_WEEKDAYS.find((w) => w.value === d)?.short ?? String(d))
    .join(", ");
}

export function formatKanbanError(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message: unknown }).message;
    if (typeof msg === "string" && msg.trim()) {
      return msg.trim();
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return "Something went wrong. Please try again.";
}

export function formatShortOrderNo(orderNo: string): string {
  const match = /-(\d+)$/.exec(orderNo.trim());
  if (match) return `#${match[1]}`;
  return orderNo.trim();
}

export function stripQaSeedTag(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(/\s*\[QA_SEED\]\s*/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractMidShootAddons(description: string | null | undefined): string[] {
  if (!description) return [];
  return description
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("Mid-shoot Add-on"));
}

export function compareTasksForDisplay(a: EnrichedTask, b: EnrichedTask): number {
  if (a.scheduled_date !== b.scheduled_date) {
    return a.scheduled_date < b.scheduled_date ? -1 : 1;
  }
  if (a.task_type === "shoot" && b.task_type === "shoot") {
    const aDue = a.due_at ? new Date(a.due_at).getTime() : Number.MAX_SAFE_INTEGER;
    const bDue = b.due_at ? new Date(b.due_at).getTime() : Number.MAX_SAFE_INTEGER;
    if (aDue !== bDue) return aDue - bDue;
  }
  if (a.position !== b.position) return a.position - b.position;
  return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
}

export function compareTasksShootsFirst(a: EnrichedTask, b: EnrichedTask): number {
  const aIsShoot = a.task_type === "shoot";
  const bIsShoot = b.task_type === "shoot";
  if (aIsShoot !== bIsShoot) return aIsShoot ? -1 : 1;
  return compareTasksForDisplay(a, b);
}
