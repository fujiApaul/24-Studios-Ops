import { useEffect, useRef, useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  Sparkles,
  UserPlus,
} from "lucide-react";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  SHOOT_STAGES,
  computeSlaInfo,
  formatShortOrderNo,
  getScheduleBadgeInfo,
  getShootStageMeta,
  getStaffInitials,
  stripQaSeedTag,
  type ActiveTaskStatus,
  type EnrichedTask,
  type ShootStage,
} from "@/features/kanban/types";
import {
  formatStudioDate,
  formatStudioDateTime,
} from "@/lib/format";
import type { StaffDirectoryEntry } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface TaskCardProps {
  task: EnrichedTask;
  assignee: StaffDirectoryEntry | null;
  currentUserId: string | null;
  isAdmin: boolean;
  isOnline: boolean;
  nowMs: number;
  studioToday: string;
  busy?: boolean;
  draggable?: boolean;
  isOverlay?: boolean;
  alwaysShowActions?: boolean;
  hideTodayPill?: boolean;
  onSelect?: (task: EnrichedTask) => void;
  onClaim?: (task: EnrichedTask) => void;
  onMoveStatus?: (task: EnrichedTask, targetStatus: ActiveTaskStatus | "done") => void;
  onAdvanceShootStage?: (task: EnrichedTask, stage: ShootStage) => void;
}

const COMPACT_STAGE_LABELS: Record<ShootStage, string> = {
  queued: "Queued",
  shooting: "Shooting",
  editing: "Editing",
  printing_qa: "Print & QA",
  ready_pickup: "Ready",
};

interface ShootNextAction {
  label: string;
  kind: "stage" | "done";
  stage?: ShootStage;
}

function getShootNextAction(
  currentStage: ShootStage,
  requiresEditing: boolean
): ShootNextAction {
  switch (currentStage) {
    case "queued":
      return { label: "Start Shoot", kind: "stage", stage: "shooting" };
    case "shooting":
      return requiresEditing
        ? { label: "Move to Edit", kind: "stage", stage: "editing" }
        : { label: "Print & QA", kind: "stage", stage: "printing_qa" };
    case "editing":
      return { label: "Print & QA", kind: "stage", stage: "printing_qa" };
    case "printing_qa":
      return { label: "Ready for Pickup", kind: "stage", stage: "ready_pickup" };
    case "ready_pickup":
      return { label: "Mark Done", kind: "done" };
  }
}

function canUseFineHover(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export function TaskCard({
  task,
  assignee,
  currentUserId,
  isAdmin,
  isOnline,
  nowMs,
  studioToday,
  busy = false,
  draggable = false,
  isOverlay = false,
  alwaysShowActions = false,
  hideTodayPill = false,
  onSelect,
  onClaim,
  onMoveStatus,
  onAdvanceShootStage,
}: TaskCardProps) {
  const [stageMenuOpen, setStageMenuOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const hoverTimerRef = useRef<number | null>(null);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const isUnassigned = task.assignee_id === null;
  const isMine = currentUserId !== null && task.assignee_id === currentUserId;
  const canMutate = isAdmin || isMine;
  const canClaim = isUnassigned;
  const isLockedForStaff = !isAdmin && !isUnassigned && !isMine;
  const isDone = task.status === "done";
  const isShoot = task.task_type === "shoot";

  const canDrag = Boolean(
    draggable &&
      !isOverlay &&
      !isDone &&
      isOnline &&
      !busy &&
      !stageMenuOpen &&
      (isAdmin || isMine || isUnassigned)
  );

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
    disabled: !canDrag,
  });

  const {
    onPointerDown: dndOnPointerDown,
    onKeyDown: dndOnKeyDown,
    ...otherDragListeners
  } = (canDrag ? listeners : undefined) ?? {};

  const scheduleBadge = getScheduleBadgeInfo(task.scheduled_date, studioToday);
  const isUpcoming = scheduleBadge.bucket === "upcoming" && !isDone;
  const sla = isShoot ? computeSlaInfo(task.due_at, nowMs, task.completed_at) : null;
  const stageMeta = isShoot ? getShootStageMeta(task.shoot_stage) : null;
  const hasEditingAddon = Boolean(isShoot && task.shootMeta?.requiresEditing);
  const shootNext = stageMeta
    ? getShootNextAction(stageMeta.value, hasEditingAddon)
    : null;

  const handlePointerEnter = () => {
    if (isOverlay || isDragging || stageMenuOpen || !canUseFineHover()) return;
    clearHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => {
      setPreviewOpen(true);
    }, 350);
  };

  const handlePointerLeave = () => {
    clearHoverTimer();
    setPreviewOpen(false);
  };

  const closePreviewImmediately = () => {
    clearHoverTimer();
    setPreviewOpen(false);
  };

  const handleCardPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    closePreviewImmediately();
    if (canDrag) {
      dndOnPointerDown?.(e);
    }
  };

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (canDrag) {
      dndOnKeyDown?.(e);
    }
    if (
      !e.defaultPrevented &&
      !isOverlay &&
      onSelect &&
      (e.key === "Enter" || e.key === " ")
    ) {
      e.preventDefault();
      closePreviewImmediately();
      onSelect(task);
    }
  };

  const assigneeSwatch = assignee
    ? resolveStaffScheduleColor(assignee.id, assignee.schedule_color)
    : null;

  const handleStopPointer = (e: React.PointerEvent) => {
    e.stopPropagation();
  };

  const handleActionClick = (e: React.MouseEvent, fn: () => void) => {
    e.stopPropagation();
    closePreviewImmediately();
    fn();
  };

  const schedulePill = (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] leading-none tabular-nums",
        scheduleBadge.bucket === "overdue"
          ? "border-status-danger-border bg-status-danger-subtle font-semibold text-status-danger"
          : scheduleBadge.bucket === "today"
            ? "border-[#DFDFDB] bg-[#F4F4F1] font-medium text-[#111111]"
            : "border-[#CBD5E1] bg-[#F1F5F9] font-medium text-[#334155]"
      )}
    >
      {scheduleBadge.label}
    </span>
  );

  // Never show Today pill in Today + Overdue view; never duplicate Overdue on shoot cards whose SLA is already overdue
  const showSchedulePillOnShoot =
    (scheduleBadge.bucket === "overdue" && sla?.state !== "overdue") ||
    scheduleBadge.bucket === "upcoming" ||
    (scheduleBadge.bucket === "today" && !hideTodayPill);

  const showSchedulePillOnDaily =
    scheduleBadge.bucket === "overdue" ||
    scheduleBadge.bucket === "upcoming" ||
    (scheduleBadge.bucket === "today" && !hideTodayPill);

  const assigneeChip =
    assignee && assigneeSwatch ? (
      <span
        title={assignee.full_name}
        className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border px-1 text-[9px] font-semibold leading-none"
        style={{
          backgroundColor: assigneeSwatch.bg,
          borderColor: assigneeSwatch.border,
          color: assigneeSwatch.text,
        }}
      >
        {getStaffInitials(assignee.full_name)}
      </span>
    ) : (
      <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
        Unassigned
      </span>
    );

  // Subtle lightweight button chrome (reserves solid #8F1D21 crimson for the page's + New Task CTA)
  const quietBtnClass = cn(
    "inline-flex shrink-0 items-center justify-center gap-1 rounded-md border border-[#E5E5E3] bg-background font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-50",
    alwaysShowActions
      ? "min-h-11 px-3 text-xs"
      : "min-h-11 px-3 text-xs md:min-h-7 md:px-2 md:text-[11px]"
  );

  const cleanedNotes = stripQaSeedTag(task.description);

  const previewBody =
    isShoot && task.shootMeta ? (
      <div className="space-y-2 text-xs">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-semibold text-muted-foreground tabular-nums">
              {task.shootMeta.orderNo}
            </p>
            <p className="text-sm font-semibold text-foreground">
              {task.shootMeta.customerName}
            </p>
            {task.shootMeta.packageName && (
              <p className="text-[11px] text-muted-foreground">
                {task.shootMeta.packageName}
                {task.shootMeta.totalPax
                  ? ` · ${task.shootMeta.totalPax} pax${task.shootMeta.extraMidShootPax > 0 ? ` (+${task.shootMeta.extraMidShootPax} mid-shoot)` : ""}`
                  : ""}
              </p>
            )}
          </div>
          {assignee ? (
            <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground">
              {assignee.full_name}
            </span>
          ) : (
            <span className="shrink-0 text-[10px] text-muted-foreground">
              Unassigned
            </span>
          )}
        </div>

        {(task.shootMeta.sessionAt || task.due_at) && (
          <div className="space-y-0.5 rounded bg-background px-2.5 py-1.5 text-[11px] tabular-nums">
            {task.shootMeta.sessionAt && (
              <p className="text-foreground">
                <span className="text-muted-foreground">Session: </span>
                {formatStudioDateTime(task.shootMeta.sessionAt)}
              </p>
            )}
            {task.due_at && (
              <p
                className={cn(
                  sla?.state === "overdue"
                    ? "font-semibold text-status-danger"
                    : sla?.state === "warning"
                      ? "font-semibold text-status-warning"
                      : "text-foreground"
                )}
              >
                <span className="text-muted-foreground">24h SLA: </span>
                {formatStudioDateTime(task.due_at)}
              </p>
            )}
          </div>
        )}

        {task.shootMeta.backdrops.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {task.shootMeta.backdrops.map((bd) => (
              <span
                key={bd.id}
                className="inline-flex items-center gap-1 rounded border border-[#E5E5E3] bg-background px-1.5 py-0.5 text-[10px] text-foreground"
              >
                <span
                  className="size-2.5 shrink-0 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: bd.hexColor }}
                />
                {bd.name}
              </span>
            ))}
          </div>
        )}

        {(task.shootMeta.printsSummary || task.shootMeta.perksSummary) && (
          <div className="space-y-0.5 text-[11px]">
            {task.shootMeta.printsSummary && (
              <p className="text-foreground">{task.shootMeta.printsSummary}</p>
            )}
            {task.shootMeta.perksSummary && (
              <p className="text-muted-foreground">{task.shootMeta.perksSummary}</p>
            )}
          </div>
        )}

        {(task.shootMeta.addonSummary.length > 0 ||
          task.shootMeta.midShootAddons.length > 0) && (
          <div className="space-y-0.5 border-t border-[#E5E5E3] pt-1.5 text-[11px]">
            {task.shootMeta.addonSummary.length > 0 && (
              <p className="text-foreground">
                <span className="text-muted-foreground">Add-ons: </span>
                {task.shootMeta.addonSummary.join(", ")}
              </p>
            )}
            {task.shootMeta.midShootAddons.map((entry, idx) => (
              <p key={`${entry.orderNo}-${idx}`} className="text-brand">
                <span className="font-mono font-semibold tabular-nums">
                  {formatShortOrderNo(entry.orderNo)}:
                </span>{" "}
                {entry.items.length > 0
                  ? entry.items.join(", ")
                  : "Backdrop update"}
              </p>
            ))}
          </div>
        )}

        <p className="border-t border-[#E5E5E3] pt-1.5 text-[10px] text-muted-foreground">
          Click card to open details
        </p>
      </div>
    ) : (
      <div className="space-y-2 text-xs">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-semibold text-foreground">{task.title}</p>
          <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {task.task_type === "ops" ? "Ops Task" : "Daily Routine"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
          <span>{formatStudioDate(task.scheduled_date)}</span>
          <span>·</span>
          <span className="capitalize">{task.priority} priority</span>
          <span>·</span>
          <span>{assignee ? assignee.full_name : "Unassigned"}</span>
        </div>

        {cleanedNotes && (
          <p className="max-h-28 overflow-hidden rounded bg-background px-2.5 py-1.5 text-[11px] leading-relaxed whitespace-pre-line text-foreground">
            {cleanedNotes}
          </p>
        )}

        <p className="border-t border-[#E5E5E3] pt-1.5 text-[10px] text-muted-foreground">
          Click card to open details
        </p>
      </div>
    );

  // --------------------------------------------------------------------------
  // SHOOT CARD (Ultra-clean 3 lines + desktop hover quick-preview)
  // --------------------------------------------------------------------------
  if (isShoot && task.shootMeta && stageMeta) {
    const showShootActionRow = !isDone && !isOverlay && !isLockedForStaff;

    return (
      <Popover open={previewOpen && !isDragging && !stageMenuOpen && !isOverlay} modal={false}>
        <PopoverAnchor asChild>
          <article
            ref={isOverlay ? undefined : setNodeRef}
            role={onSelect ? "button" : undefined}
            tabIndex={onSelect && !isOverlay ? 0 : undefined}
            {...(canDrag ? attributes : {})}
            {...otherDragListeners}
            onPointerEnter={handlePointerEnter}
            onPointerLeave={handlePointerLeave}
            onPointerDown={handleCardPointerDown}
            onClick={() => {
              closePreviewImmediately();
              if (!isOverlay && !stageMenuOpen && onSelect) onSelect(task);
            }}
            onKeyDown={handleCardKeyDown}
            aria-label={`${task.shootMeta.orderNo} ${task.shootMeta.customerName}`}
            className={cn(
              "group relative flex flex-col gap-1.5 rounded-md border border-[#E5E5E3] border-l-[3px] p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              isUpcoming
                ? "border-l-primary/40 bg-[#FAFAF9]"
                : "border-l-primary bg-card",
              canDrag && "select-none md:touch-none cursor-grab active:cursor-grabbing",
              !canDrag && onSelect && "cursor-pointer",
              !isOverlay && "hover:border-[#C7C7C2]",
              isDragging && "opacity-40",
              isOverlay && "border-primary/50 bg-card shadow-md ring-1 ring-primary/15",
              busy && "pointer-events-none opacity-70"
            )}
          >
            {/* Line 1: Bold Customer Name + short #9024 | SLA indicator + Assignee chip */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate text-sm font-semibold leading-snug text-foreground">
                  {task.shootMeta.customerName}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                  {formatShortOrderNo(task.shootMeta.orderNo)}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {sla && sla.state !== "none" && (
                  <span
                    title="24-hour Google Drive delivery SLA"
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] leading-none tabular-nums",
                      sla.state === "overdue" || sla.state === "late"
                        ? "bg-status-danger-subtle font-semibold text-status-danger"
                        : sla.state === "warning"
                          ? "bg-status-warning-subtle font-semibold text-status-warning"
                          : sla.state === "met"
                            ? "bg-status-success-subtle text-status-success"
                            : "text-muted-foreground"
                    )}
                  >
                    <Clock className="size-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    {sla.label}
                  </span>
                )}
                {assigneeChip}
              </div>
            </div>

            {/* Line 2: Quiet Package + inline 8px backdrop dots + [Editing] + non-duplicate schedule pill */}
            <div className="flex flex-wrap items-center gap-1.5">
              {task.shootMeta.packageName && (
                <span className="truncate text-[11px] text-muted-foreground">
                  {task.shootMeta.packageName}
                </span>
              )}

              {task.shootMeta.backdrops.length > 0 && (
                <div className="flex items-center gap-1">
                  {task.shootMeta.backdrops.slice(0, 5).map((bd) => (
                    <span
                      key={bd.id}
                      title={bd.name}
                      aria-label={bd.name}
                      className="size-2 shrink-0 rounded-full ring-1 ring-black/15"
                      style={{ backgroundColor: bd.hexColor }}
                    />
                  ))}
                  {task.shootMeta.backdrops.length > 5 && (
                    <span className="rounded bg-secondary px-1 py-0 text-[9px] font-medium text-muted-foreground tabular-nums">
                      +{task.shootMeta.backdrops.length - 5}
                    </span>
                  )}
                </div>
              )}

              {hasEditingAddon && (
                <span className="inline-flex items-center gap-0.5 rounded border border-brand-border bg-brand-subtle px-1.5 py-0 text-[9px] font-semibold tracking-wide text-brand uppercase">
                  <Sparkles className="size-2" strokeWidth={2} aria-hidden="true" />
                  Editing
                </span>
              )}

              {showSchedulePillOnShoot && schedulePill}
            </div>

            {/* Line 3: Calm stage pill + Claim / Next-step button & ▾ stage popover */}
            {showShootActionRow && (
              <div className="mt-0.5 flex items-center justify-between gap-2 border-t border-[#E5E5E3]/80 pt-1.5">
                <span className="inline-flex shrink-0 items-center rounded bg-secondary px-2 py-0.5 text-[10px] font-medium text-foreground">
                  {COMPACT_STAGE_LABELS[stageMeta.value]}
                </span>

                <div
                  className="flex items-center gap-1"
                  onPointerDown={handleStopPointer}
                  onClick={(e) => e.stopPropagation()}
                >
                  {isUnassigned && onClaim ? (
                    <button
                      type="button"
                      disabled={!isOnline || busy}
                      onClick={(e) => handleActionClick(e, () => onClaim(task))}
                      className={cn(
                        quietBtnClass,
                        "border-brand-border bg-brand-subtle text-brand hover:bg-brand-subtle/80"
                      )}
                    >
                      <UserPlus className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      <span>Claim</span>
                    </button>
                  ) : canMutate && shootNext ? (
                    <button
                      type="button"
                      disabled={
                        !isOnline ||
                        busy ||
                        (shootNext.kind === "done"
                          ? !onMoveStatus
                          : !onAdvanceShootStage)
                      }
                      onClick={(e) => {
                        if (shootNext.kind === "done" && onMoveStatus) {
                          handleActionClick(e, () => onMoveStatus(task, "done"));
                        } else if (shootNext.stage && onAdvanceShootStage) {
                          const targetStage = shootNext.stage;
                          handleActionClick(e, () =>
                            onAdvanceShootStage(task, targetStage)
                          );
                        }
                      }}
                      className={quietBtnClass}
                    >
                      <span>{shootNext.label}</span>
                      {shootNext.kind === "done" ? (
                        <Check className="size-3" strokeWidth={2} aria-hidden="true" />
                      ) : (
                        <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </button>
                  ) : null}

                  {canMutate && onAdvanceShootStage && (
                    <Popover
                      open={stageMenuOpen}
                      onOpenChange={(open) => {
                        setStageMenuOpen(open);
                        if (open) closePreviewImmediately();
                      }}
                    >
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          disabled={!isOnline || busy}
                          aria-label="Choose shoot stage"
                          onPointerDown={handleStopPointer}
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "inline-flex items-center justify-center rounded-md border border-[#E5E5E3] bg-background text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50",
                            alwaysShowActions
                              ? "min-h-11 min-w-11"
                              : "min-h-11 min-w-11 md:min-h-7 md:min-w-7"
                          )}
                        >
                          <ChevronDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="end"
                        sideOffset={4}
                        onPointerDown={handleStopPointer}
                        onClick={(e) => e.stopPropagation()}
                        className="w-44 p-1"
                      >
                        <div className="px-2 py-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Jump to stage
                        </div>
                        {SHOOT_STAGES.map((st) => {
                          const isCurrent = st.value === stageMeta.value;
                          return (
                            <button
                              key={st.value}
                              type="button"
                              disabled={isCurrent || !isOnline || busy}
                              onClick={(e) => {
                                e.stopPropagation();
                                setStageMenuOpen(false);
                                onAdvanceShootStage(task, st.value);
                              }}
                              className={cn(
                                "flex min-h-9 w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors",
                                isCurrent
                                  ? "bg-brand-subtle font-semibold text-brand"
                                  : "text-foreground hover:bg-secondary"
                              )}
                            >
                              <span>{COMPACT_STAGE_LABELS[st.value]}</span>
                              {isCurrent && (
                                <Check className="size-3" strokeWidth={2} aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}
                        {onMoveStatus && (
                          <>
                            <div className="my-1 border-t border-[#E5E5E3]" />
                            <button
                              type="button"
                              disabled={!isOnline || busy}
                              onClick={(e) => {
                                e.stopPropagation();
                                setStageMenuOpen(false);
                                onMoveStatus(task, "done");
                              }}
                              className="flex min-h-9 w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs font-medium text-foreground hover:bg-secondary"
                            >
                              <Check className="size-3 text-status-success" strokeWidth={2} aria-hidden="true" />
                              <span>Mark Done</span>
                            </button>
                          </>
                        )}
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              </div>
            )}
          </article>
        </PopoverAnchor>
        <PopoverContent
          side="right"
          align="start"
          sideOffset={8}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="pointer-events-none hidden w-72 border-[#E5E5E3] bg-card p-3 shadow-md md:block"
        >
          {previewBody}
        </PopoverContent>
      </Popover>
    );
  }

  // --------------------------------------------------------------------------
  // DAILY & OPS CARD (Ultra-clean 2 lines, inline action + hover preview)
  // --------------------------------------------------------------------------
  const dailyNextAction: {
    label: string;
    target: ActiveTaskStatus | "done";
  } | null =
    task.status === "todo"
      ? { label: "Start", target: "in_progress" }
      : task.status === "in_progress"
        ? { label: "For Review", target: "ready_review" }
        : task.status === "ready_review"
          ? { label: "Done", target: "done" }
          : null;

  const hasDailyAction =
    !isDone &&
    !isOverlay &&
    !isLockedForStaff &&
    ((canClaim && onClaim) || (canMutate && dailyNextAction && onMoveStatus));

  const hasDailyMeta =
    showSchedulePillOnDaily || task.priority === "urgent";

  return (
    <Popover open={previewOpen && !isDragging && !isOverlay} modal={false}>
      <PopoverAnchor asChild>
        <article
          ref={isOverlay ? undefined : setNodeRef}
          role={onSelect ? "button" : undefined}
          tabIndex={onSelect && !isOverlay ? 0 : undefined}
          {...(canDrag ? attributes : {})}
          {...otherDragListeners}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onPointerDown={handleCardPointerDown}
          onClick={() => {
            closePreviewImmediately();
            if (!isOverlay && onSelect) onSelect(task);
          }}
          onKeyDown={handleCardKeyDown}
          aria-label={task.title}
          className={cn(
            "group relative flex flex-col gap-1.5 rounded-md border border-[#E5E5E3] p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            isUpcoming ? "bg-[#FAFAF9]" : "bg-card",
            canDrag && "select-none md:touch-none cursor-grab active:cursor-grabbing",
            !canDrag && onSelect && "cursor-pointer",
            !isOverlay && "hover:border-[#C7C7C2]",
            isDragging && "opacity-40",
            isOverlay && "border-primary/40 bg-card shadow-md ring-1 ring-primary/10",
            busy && "pointer-events-none opacity-70"
          )}
        >
          {/* Line 1: Crisp Title (max 2 lines) + colored Assignee initial chip */}
          <div className="flex items-start justify-between gap-2">
            <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
              {task.title}
            </p>
            {assigneeChip}
          </div>

          {/* Line 2: Exception signals left + inline single action right */}
          {(hasDailyMeta || hasDailyAction) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                {showSchedulePillOnDaily && schedulePill}
                {task.priority === "urgent" && (
                  <span className="inline-flex items-center gap-1 font-semibold text-status-danger">
                    <span
                      className="size-1.5 rounded-full bg-destructive"
                      aria-hidden="true"
                    />
                    Urgent
                  </span>
                )}
              </div>

              {hasDailyAction && (
                <div
                  onPointerDown={handleStopPointer}
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    "ml-auto shrink-0",
                    !alwaysShowActions &&
                      !isUnassigned &&
                      "md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                  )}
                >
                  {canClaim && onClaim ? (
                    <button
                      type="button"
                      disabled={!isOnline || busy}
                      onClick={(e) => handleActionClick(e, () => onClaim(task))}
                      className={cn(
                        quietBtnClass,
                        "border-brand-border bg-brand-subtle text-brand hover:bg-brand-subtle/80"
                      )}
                    >
                      <UserPlus className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      <span>Claim</span>
                    </button>
                  ) : canMutate && dailyNextAction && onMoveStatus ? (
                    <button
                      type="button"
                      disabled={!isOnline || busy}
                      onClick={(e) =>
                        handleActionClick(e, () =>
                          onMoveStatus(task, dailyNextAction.target)
                        )
                      }
                      className={quietBtnClass}
                    >
                      <span>{dailyNextAction.label}</span>
                      {dailyNextAction.target === "done" ? (
                        <Check className="size-3" strokeWidth={2} aria-hidden="true" />
                      ) : (
                        <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </article>
      </PopoverAnchor>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={8}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="pointer-events-none hidden w-72 border-[#E5E5E3] bg-card p-3 shadow-md md:block"
      >
        {previewBody}
      </PopoverContent>
    </Popover>
  );
}
