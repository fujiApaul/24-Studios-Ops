import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  ChevronDown,
  ChevronRight,
  Columns3,
  History,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Repeat,
  Rows3,
  Search,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import { DailyProgressStrip } from "@/features/kanban/DailyProgressStrip";
import { TaskCard } from "@/features/kanban/TaskCard";
import { TaskDialog } from "@/features/kanban/TaskDialog";
import { TaskTemplatesDialog } from "@/features/kanban/TaskTemplatesDialog";
import {
  ACTIVE_COLUMNS,
  compareTasksForDisplay,
  compareTasksShootsFirst,
  formatKanbanError,
  getShootStageMeta,
  getStaffInitials,
  getSyncedStageForColumn,
  getSyncedStatusForStage,
  parseSpawnDailyTasksResponse,
  type ActiveTaskStatus,
  type BoardViewMode,
  type EnrichedTask,
  type ScheduleFilter,
  type ShootStage,
  type TaskStatus,
  type TypeFilter,
} from "@/features/kanban/types";
import { useKanbanData } from "@/features/kanban/useKanbanData";
import { useAuth } from "@/hooks/useAuth";
import { useOnlineStatus } from "@/lib/offline";
import { supabase, type StaffDirectoryEntry } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const boardCollisionDetection: CollisionDetection = (args) => {
  const pointerHits = pointerWithin(args);
  if (pointerHits.length > 0) return pointerHits;
  return closestCorners(args);
};

interface DropTargetData {
  kind: "col" | "lane";
  status: ActiveTaskStatus;
  assigneeId: string | null | undefined;
}

function parseDropTargetId(rawId: string): DropTargetData | null {
  if (rawId.startsWith("col:")) {
    const status = rawId.slice(4);
    if (status === "todo" || status === "in_progress" || status === "ready_review") {
      return { kind: "col", status, assigneeId: undefined };
    }
    return null;
  }
  if (rawId.startsWith("lane:")) {
    const parts = rawId.split(":");
    if (parts.length !== 3) return null;
    const rawOwner = parts[1];
    const status = parts[2];
    if (status !== "todo" && status !== "in_progress" && status !== "ready_review") {
      return null;
    }
    return {
      kind: "lane",
      status,
      assigneeId: rawOwner === "unassigned" ? null : rawOwner,
    };
  }
  return null;
}

interface DroppableCellProps {
  id: string;
  children: React.ReactNode;
  className?: string;
}

function DroppableCell({ id, children, className }: DroppableCellProps) {
  const { isOver, setNodeRef } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "rounded-md transition-colors",
        isOver && "bg-brand-subtle/70 ring-1 ring-primary/40",
        className
      )}
    >
      {children}
    </div>
  );
}

export function KanbanBoardPage() {
  const { user, profile, isAdmin } = useAuth();
  const isOnline = useOnlineStatus();
  const currentUserId = user?.id ?? null;
  const currentUserDisplayName =
    profile?.full_name?.trim() || user?.email || "you";

  const {
    studioToday,
    activeTasks,
    staffDirectory,
    staffById,
    dailyProgress,
    loading,
    refreshing,
    error,
    nowMs,
    refresh,
    setActiveRawTasks,
    setTodayDoneRawTasks,
  } = useKanbanData();

  // Default to "By Status" so 3 columns stay balanced without empty swimlane voids
  const [viewMode, setViewMode] = useState<BoardViewMode>("status");
  const [scheduleFilter, setScheduleFilter] =
    useState<ScheduleFilter>("today_overdue");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  // Explicit user toggle overrides; lanes with 0 tasks auto-collapse by default
  const [laneOverrides, setLaneOverrides] = useState<Record<string, boolean>>({});

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<EnrichedTask | null>(null);
  const [newTaskDefaultAssignee, setNewTaskDefaultAssignee] = useState<
    string | null
  >(null);

  const [spawning, setSpawning] = useState(false);
  const [busyTaskIds, setBusyTaskIds] = useState<Set<string>>(new Set());
  const [activeDragTaskId, setActiveDragTaskId] = useState<string | null>(null);
  const [pendingClaim, setPendingClaim] = useState<{
    task: EnrichedTask;
    targetStatus?: ActiveTaskStatus;
    closeDialogOnConfirm?: boolean;
  } | null>(null);
  const [pendingCompleteShoot, setPendingCompleteShoot] = useState<{
    task: EnrichedTask;
    closeDialogOnConfirm?: boolean;
  } | null>(null);

  const spawnLockRef = useRef(false);
  const taskLockRef = useRef<Set<string>>(new Set());
  const lastDragEndAtRef = useRef<number>(0);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor)
  );

  const markTaskBusy = (taskId: string, busy: boolean) => {
    setBusyTaskIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(taskId);
      else next.delete(taskId);
      return next;
    });
  };

  const handleViewModeChange = (nextMode: BoardViewMode) => {
    setViewMode(nextMode);
    if (nextMode === "employee") {
      setAssigneeFilter("all");
    }
  };

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeTasks
      .filter((task) => {
        if (scheduleFilter === "today_overdue" && task.scheduled_date > studioToday) {
          return false;
        }
        if (scheduleFilter === "upcoming" && task.scheduled_date <= studioToday) {
          return false;
        }
        if (typeFilter === "daily_ops" && task.task_type === "shoot") {
          return false;
        }
        if (typeFilter === "shoot" && task.task_type !== "shoot") {
          return false;
        }
        if (
          viewMode === "status" &&
          assigneeFilter === "unassigned" &&
          task.assignee_id !== null
        ) {
          return false;
        }
        if (
          viewMode === "status" &&
          assigneeFilter !== "all" &&
          assigneeFilter !== "unassigned" &&
          task.assignee_id !== assigneeFilter
        ) {
          return false;
        }
        if (q) {
          const hay = [
            task.title,
            task.description ?? "",
            task.shootMeta?.orderNo ?? "",
            task.shootMeta?.customerName ?? "",
            task.shootMeta?.packageName ?? "",
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(compareTasksForDisplay);
  }, [
    activeTasks,
    scheduleFilter,
    typeFilter,
    assigneeFilter,
    viewMode,
    searchQuery,
    studioToday,
  ]);

  const activeDragTask = useMemo(
    () =>
      activeDragTaskId
        ? (activeTasks.find((t) => t.id === activeDragTaskId) ?? null)
        : null,
    [activeDragTaskId, activeTasks]
  );

  const tasksByStatus = useMemo(() => {
    const map: Record<ActiveTaskStatus, EnrichedTask[]> = {
      todo: [],
      in_progress: [],
      ready_review: [],
    };
    for (const task of filteredTasks) {
      if (task.status === "in_progress") map.in_progress.push(task);
      else if (task.status === "ready_review") map.ready_review.push(task);
      else map.todo.push(task);
    }
    return map;
  }, [filteredTasks]);

  const visibleSwimlanes = useMemo(() => {
    const lanes: {
      key: string;
      label: string;
      member: StaffDirectoryEntry | null;
      tasks: EnrichedTask[];
    }[] = [];

    const unassignedTasks = filteredTasks.filter((t) => t.assignee_id === null);
    if (unassignedTasks.length > 0) {
      lanes.push({
        key: "unassigned",
        label: "Unassigned",
        member: null,
        tasks: unassignedTasks,
      });
    }

    for (const member of staffDirectory) {
      const memberTasks = filteredTasks.filter((t) => t.assignee_id === member.id);
      lanes.push({
        key: member.id,
        label: member.full_name,
        member,
        tasks: memberTasks,
      });
    }

    return lanes;
  }, [filteredTasks, staffDirectory]);

  const handleLoadRoutines = async () => {
    if (spawnLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before loading routines.");
      return;
    }

    spawnLockRef.current = true;
    setSpawning(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("spawn_daily_tasks");
      if (rpcError) {
        toast.error(formatKanbanError(rpcError));
        return;
      }

      const parsed = parseSpawnDailyTasksResponse(data);
      const count = parsed?.created_count ?? 0;
      if (count > 0) {
        toast.success(
          `Loaded ${count} ${count === 1 ? "routine" : "routines"} for today.`
        );
      } else {
        toast.info(
          "Today's routines are already loaded (0 duplicates created)."
        );
      }
      await refresh({ silent: true });
    } finally {
      spawnLockRef.current = false;
      setSpawning(false);
    }
  };

  const requestClaimTask = async (
    task: EnrichedTask,
    closeDialogOnConfirm = false
  ) => {
    if (!currentUserId) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before claiming tasks.");
      return;
    }
    setPendingClaim({ task, closeDialogOnConfirm });
  };

  const executeConfirmClaim = async () => {
    if (!pendingClaim || !currentUserId) return;
    const { task, targetStatus, closeDialogOnConfirm } = pendingClaim;
    if (taskLockRef.current.has(task.id)) return;
    if (!isOnline) {
      throw new Error("You are offline. Reconnect before claiming tasks.");
    }

    taskLockRef.current.add(task.id);
    markTaskBusy(task.id, true);

    const statusChanged =
      targetStatus !== undefined && targetStatus !== task.status;

    setActiveRawTasks((prev) =>
      prev.map((row) =>
        row.id === task.id
          ? {
              ...row,
              assignee_id: currentUserId,
              status: statusChanged ? targetStatus : row.status,
              shoot_stage:
                statusChanged && row.task_type === "shoot"
                  ? getSyncedStageForColumn(targetStatus, row.shoot_stage)
                  : row.shoot_stage,
            }
          : row
      )
    );

    try {
      const { data, error: rpcError } = await supabase.rpc(
        "claim_unassigned_task",
        { p_task_id: task.id }
      );

      if (rpcError) {
        setActiveRawTasks((prev) =>
          prev.map((row) =>
            row.id === task.id
              ? {
                  ...row,
                  assignee_id: task.assignee_id,
                  status: task.status,
                  shoot_stage: task.shoot_stage,
                }
              : row
          )
        );
        await refresh({ silent: true });
        throw new Error(formatKanbanError(rpcError));
      }

      if (statusChanged && targetStatus) {
        const { error: moveErr } = await supabase.rpc("move_task_status", {
          p_task_id: task.id,
          p_status: targetStatus,
        });
        if (moveErr) {
          await refresh({ silent: true });
          throw new Error(formatKanbanError(moveErr));
        }
        toast.success("Task claimed and moved.");
        await refresh({ silent: true });
      } else {
        if (data) {
          setActiveRawTasks((prev) =>
            prev.map((row) => (row.id === task.id ? { ...row, ...data } : row))
          );
        }
        toast.success("Task claimed and assigned to you.");
      }

      if (closeDialogOnConfirm) {
        setTaskDialogOpen(false);
      }
    } finally {
      taskLockRef.current.delete(task.id);
      markTaskBusy(task.id, false);
    }
  };

  const requestMoveStatus = async (
    task: EnrichedTask,
    targetStatus: TaskStatus,
    closeDialogOnConfirm = false
  ) => {
    if (task.task_type === "shoot" && targetStatus === "done") {
      if (!isOnline) {
        toast.error("You are offline. Reconnect before completing shoots.");
        return;
      }
      setPendingCompleteShoot({ task, closeDialogOnConfirm });
      return;
    }
    await executeMoveStatus(task, targetStatus);
  };

  const executeMoveStatus = async (
    task: EnrichedTask,
    targetStatus: TaskStatus,
    throwOnError = false
  ) => {
    if (taskLockRef.current.has(task.id)) return;
    if (!isOnline) {
      const msg = "You are offline. Reconnect before moving tasks.";
      if (throwOnError) throw new Error(msg);
      toast.error(msg);
      return;
    }

    taskLockRef.current.add(task.id);
    markTaskBusy(task.id, true);

    const prevStatus = task.status;
    const prevStage = task.shoot_stage;
    const isShoot = task.task_type === "shoot";
    const optimisticStage =
      isShoot && targetStatus !== "done"
        ? getSyncedStageForColumn(targetStatus, task.shoot_stage)
        : prevStage;

    if (targetStatus === "done") {
      const nowIso = new Date().toISOString();
      setActiveRawTasks((prev) => prev.filter((row) => row.id !== task.id));
      setTodayDoneRawTasks((prev) => [
        {
          ...task,
          status: "done",
          completed_at: nowIso,
          completed_by: currentUserId,
        },
        ...prev.filter((row) => row.id !== task.id),
      ]);
    } else {
      setActiveRawTasks((prev) =>
        prev.map((row) =>
          row.id === task.id
            ? { ...row, status: targetStatus, shoot_stage: optimisticStage }
            : row
        )
      );
    }

    try {
      const { data, error: rpcError } = await supabase.rpc("move_task_status", {
        p_task_id: task.id,
        p_status: targetStatus,
      });

      if (rpcError) {
        await refresh({ silent: true });
        const msg = formatKanbanError(rpcError);
        if (throwOnError) throw new Error(msg);
        toast.error(msg);
        return;
      }

      if (targetStatus === "done") {
        toast.success("Moved to Completed Tasks Log.");
        if (data) {
          setTodayDoneRawTasks((prev) =>
            prev.map((row) => (row.id === task.id ? { ...row, ...data } : row))
          );
        }
      } else if (data) {
        setActiveRawTasks((prev) =>
          prev.map((row) => (row.id === task.id ? { ...row, ...data } : row))
        );
      }

      if (prevStatus === "done" && targetStatus !== "done") {
        await refresh({ silent: true });
      }
    } finally {
      taskLockRef.current.delete(task.id);
      markTaskBusy(task.id, false);
    }
  };

  const executeConfirmCompleteShoot = async () => {
    if (!pendingCompleteShoot) return;
    const { task, closeDialogOnConfirm } = pendingCompleteShoot;
    await executeMoveStatus(task, "done", true);
    if (closeDialogOnConfirm) {
      setTaskDialogOpen(false);
    }
  };

  const handleAdvanceShootStage = async (
    task: EnrichedTask,
    nextStage: ShootStage
  ) => {
    if (task.task_type !== "shoot" || taskLockRef.current.has(task.id)) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before updating shoot stage.");
      return;
    }

    const syncedStatus = getSyncedStatusForStage(nextStage);
    taskLockRef.current.add(task.id);
    markTaskBusy(task.id, true);

    const prevStatus = task.status;
    const prevStage = task.shoot_stage;

    setActiveRawTasks((prev) =>
      prev.map((row) =>
        row.id === task.id
          ? { ...row, status: syncedStatus, shoot_stage: nextStage }
          : row
      )
    );

    try {
      const { data, error: rpcError } = await supabase.rpc("move_task_status", {
        p_task_id: task.id,
        p_status: syncedStatus,
        p_shoot_stage: nextStage,
      });

      if (rpcError) {
        setActiveRawTasks((prev) =>
          prev.map((row) =>
            row.id === task.id
              ? { ...row, status: prevStatus, shoot_stage: prevStage }
              : row
          )
        );
        toast.error(formatKanbanError(rpcError));
        await refresh({ silent: true });
        return;
      }

      if (data) {
        setActiveRawTasks((prev) =>
          prev.map((row) => (row.id === task.id ? { ...row, ...data } : row))
        );
      }

      const stageLabel = getShootStageMeta(nextStage).label;
      if (syncedStatus !== prevStatus) {
        const colLabel =
          ACTIVE_COLUMNS.find((c) => c.status === syncedStatus)?.label ??
          syncedStatus;
        toast.success(`Stage: ${stageLabel} · Moved to ${colLabel}`);
      } else {
        toast.success(`Shoot stage updated to ${stageLabel}.`);
      }
    } finally {
      taskLockRef.current.delete(task.id);
      markTaskBusy(task.id, false);
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    window.getSelection()?.removeAllRanges();
    setActiveDragTaskId(String(event.active.id));
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    lastDragEndAtRef.current = Date.now();
    setActiveDragTaskId(null);
    if (!event.over) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before moving tasks.");
      return;
    }

    const taskId = String(event.active.id);
    const task = activeTasks.find((t) => t.id === taskId);
    const overId = String(event.over.id);
    if (!task) return;

    if (overId === "col:done" || overId.endsWith(":done")) {
      if (task.task_type === "shoot") {
        setPendingCompleteShoot({ task });
      } else {
        await executeMoveStatus(task, "done");
      }
      return;
    }

    const drop = parseDropTargetId(overId);
    if (!drop) return;

    const targetStatus = drop.status;
    const statusChanged = targetStatus !== task.status;
    const assigneeSpecified = drop.assigneeId !== undefined;
    const targetAssigneeId = assigneeSpecified ? drop.assigneeId : task.assignee_id;
    const assigneeChanged = targetAssigneeId !== task.assignee_id;

    if (!statusChanged && !assigneeChanged) return;
    if (taskLockRef.current.has(task.id)) return;

    if (!isAdmin) {
      if (task.assignee_id === null) {
        if (assigneeChanged && targetAssigneeId !== currentUserId) {
          toast.error("You can only claim unassigned tasks for yourself.");
          return;
        }
        setPendingClaim({
          task,
          targetStatus: statusChanged ? targetStatus : undefined,
        });
        return;
      }

      if (task.assignee_id !== currentUserId) {
        toast.error("You can only move tasks assigned to you.");
        return;
      }

      if (assigneeChanged) {
        toast.error("Only admins can reassign tasks to another employee.");
        return;
      }

      await requestMoveStatus(task, targetStatus);
      return;
    }

    taskLockRef.current.add(task.id);
    markTaskBusy(task.id, true);
    const optimisticStage =
      task.task_type === "shoot"
        ? getSyncedStageForColumn(targetStatus, task.shoot_stage)
        : null;

    setActiveRawTasks((prev) =>
      prev.map((row) =>
        row.id === task.id
          ? {
              ...row,
              assignee_id: targetAssigneeId ?? null,
              status: targetStatus,
              shoot_stage: optimisticStage,
            }
          : row
      )
    );

    try {
      if (assigneeChanged) {
        const { error: assignErr } = await supabase
          .from("tasks")
          .update({ assignee_id: targetAssigneeId ?? null })
          .eq("id", task.id);

        if (assignErr) {
          toast.error(formatKanbanError(assignErr));
          await refresh({ silent: true });
          return;
        }
      }

      if (statusChanged) {
        const { data, error: moveErr } = await supabase.rpc(
          "move_task_status",
          {
            p_task_id: task.id,
            p_status: targetStatus,
          }
        );

        if (moveErr) {
          toast.error(formatKanbanError(moveErr));
          await refresh({ silent: true });
          return;
        }

        if (data) {
          setActiveRawTasks((prev) =>
            prev.map((row) => (row.id === task.id ? { ...row, ...data } : row))
          );
        }
      }

      if (assigneeChanged && statusChanged) {
        toast.success("Task reassigned and moved.");
      } else if (assigneeChanged) {
        const ownerName = targetAssigneeId
          ? (staffById.get(targetAssigneeId)?.full_name ?? "staff")
          : "Unassigned";
        toast.success(`Assigned to ${ownerName}.`);
      }
    } finally {
      taskLockRef.current.delete(task.id);
      markTaskBusy(task.id, false);
    }
  };

  const toggleLaneCollapse = (laneKey: string, currentlyCollapsed: boolean) => {
    setLaneOverrides((prev) => ({
      ...prev,
      [laneKey]: !currentlyCollapsed,
    }));
  };

  const openCreateTask = (defaultAssignee: string | null = null) => {
    setSelectedTask(null);
    setNewTaskDefaultAssignee(defaultAssignee);
    setTaskDialogOpen(true);
  };

  const openTaskDetails = (task: EnrichedTask) => {
    if (Date.now() - lastDragEndAtRef.current < 180) return;
    setSelectedTask(task);
    setNewTaskDefaultAssignee(null);
    setTaskDialogOpen(true);
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        kicker="WORKFLOW"
        title="Tasks & Routines"
        subtitle="Daily studio checklists, ops tasks, and POS shoot deliveries."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* 1. Completed — lowest weight (navigation only) */}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="min-h-11 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground md:min-h-10"
            >
              <Link to="/kanban/completed">
                <History className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Completed</span>
                {!loading && dailyProgress.doneCount > 0 && (
                  <span className="ml-0.5 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-foreground tabular-nums">
                    {dailyProgress.doneCount}
                  </span>
                )}
              </Link>
            </Button>

            {isAdmin && (
              <>
                {/* 2. Routines — neutral outline (infrequent template config) */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTemplatesOpen(true)}
                  className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary md:min-h-10"
                >
                  <Repeat className="size-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
                  Routines
                </Button>

                {/* 3. Load Today's Routines — crimson-outlined secondary (daily studio action) */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleLoadRoutines()}
                  disabled={spawning || !isOnline}
                  className="min-h-11 rounded-md border-brand/30 bg-card px-3 text-xs font-semibold text-brand hover:bg-brand/5 hover:text-brand md:min-h-10"
                >
                  {spawning ? (
                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <ListChecks className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  Load Today&rsquo;s Routines
                </Button>

                {/* 4. + New Task — sole solid Aperture Crimson primary CTA */}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openCreateTask(null)}
                  disabled={!isOnline}
                  className="min-h-11 rounded-md bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-[#75171A] md:min-h-10"
                >
                  <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                  New Task
                </Button>
              </>
            )}
          </div>
        }
      />

      {!isOnline && (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-3.5 py-2 text-xs font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          Offline — moves, claims, and edits are paused until reconnected.
        </div>
      )}

      <DailyProgressStrip
        progress={dailyProgress}
        studioToday={studioToday}
        loading={loading}
      />

      {/* Unified single-row calm filter bar */}
      <section
        aria-label="Board filters and view options"
        className="flex flex-col gap-2 rounded-md border border-[#E5E5E3] bg-card px-3 py-2 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented View Toggle */}
          <div
            role="group"
            aria-label="Board layout"
            className="inline-flex rounded-md border border-[#E5E5E3] bg-background p-0.5"
          >
            <button
              type="button"
              onClick={() => handleViewModeChange("status")}
              aria-pressed={viewMode === "status"}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded px-2.5 text-xs transition-colors",
                viewMode === "status"
                  ? "bg-card font-semibold text-foreground shadow-xs"
                  : "font-medium text-muted-foreground hover:text-foreground"
              )}
            >
              <Columns3 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              By Status
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange("employee")}
              aria-pressed={viewMode === "employee"}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded px-2.5 text-xs transition-colors",
                viewMode === "employee"
                  ? "bg-card font-semibold text-foreground shadow-xs"
                  : "font-medium text-muted-foreground hover:text-foreground"
              )}
            >
              <Rows3 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              By Employee
            </button>
          </div>

          <Select
            value={scheduleFilter}
            onValueChange={(value) =>
              setScheduleFilter(
                value === "upcoming" || value === "all" ? value : "today_overdue"
              )
            }
          >
            <SelectTrigger
              aria-label="Schedule filter"
              className="h-9 w-[150px] rounded-md border-[#E5E5E3] bg-card text-xs text-foreground"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today_overdue">Today + Overdue</SelectItem>
              <SelectItem value="upcoming">Upcoming</SelectItem>
              <SelectItem value="all">All Active</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={typeFilter}
            onValueChange={(value) =>
              setTypeFilter(
                value === "daily_ops" || value === "shoot" ? value : "all"
              )
            }
          >
            <SelectTrigger
              aria-label="Task type filter"
              className="h-9 w-[128px] rounded-md border-[#E5E5E3] bg-card text-xs text-foreground"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="daily_ops">Daily & Ops</SelectItem>
              <SelectItem value="shoot">Shoots</SelectItem>
            </SelectContent>
          </Select>

          {viewMode === "status" && (
            <Select value={assigneeFilter} onValueChange={setAssigneeFilter}>
              <SelectTrigger
                aria-label="Assignee filter"
                className="h-9 w-[150px] rounded-md border-[#E5E5E3] bg-card text-xs text-foreground"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Staff</SelectItem>
                <SelectItem value="unassigned">Unassigned</SelectItem>
                {staffDirectory.map((member) => {
                  const swatch = resolveStaffScheduleColor(
                    member.id,
                    member.schedule_color
                  );
                  return (
                    <SelectItem key={member.id} value={member.id}>
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: swatch.accent }}
                        />
                        <span>{member.full_name}</span>
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-initial">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title or ORD-..."
              aria-label="Search tasks"
              className="h-9 rounded-md border-[#E5E5E3] bg-background pr-7 pl-8 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => void refresh()}
            disabled={refreshing || !isOnline}
            aria-label="Refresh board"
            className="size-9 shrink-0 rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <RefreshCw
              className={cn("size-3.5", refreshing && "animate-spin")}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </Button>
        </div>
      </section>

      {/* Main Board Area */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-md border border-[#E5E5E3] bg-card py-20 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          Loading Kanban board...
        </div>
      ) : error ? (
        <div className="rounded-md border border-status-danger-border bg-status-danger-subtle p-4 text-sm text-status-danger">
          {error}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={boardCollisionDetection}
          onDragStart={handleDragStart}
          onDragEnd={(event) => void handleDragEnd(event)}
          onDragCancel={() => {
            lastDragEndAtRef.current = Date.now();
            setActiveDragTaskId(null);
          }}
        >
          {viewMode === "status" ? (
            <div className="overflow-x-auto pb-2">
              <div className="grid min-w-0 grid-cols-1 gap-3.5 md:min-w-[820px] md:grid-cols-3">
                {ACTIVE_COLUMNS.map((col) => {
                  const colTasks = tasksByStatus[col.status];
                  return (
                    <DroppableCell
                      key={col.status}
                      id={`col:${col.status}`}
                      className="flex min-h-[240px] flex-col rounded-md border border-[#E5E5E3] bg-background p-2.5"
                    >
                      <div className="sticky top-0 z-10 mb-2.5 flex items-center justify-between gap-2 rounded-md bg-background/95 px-1 py-1 backdrop-blur-xs">
                        <div className="flex items-center gap-2">
                          <h2 className="text-xs font-semibold tracking-wider text-foreground uppercase">
                            {col.label}
                          </h2>
                          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-secondary px-1.5 text-[11px] font-semibold text-muted-foreground tabular-nums">
                            {colTasks.length}
                          </span>
                        </div>
                      </div>

                      {colTasks.length === 0 ? (
                        <div className="flex flex-1 items-center justify-center px-3 py-8 text-center text-xs text-muted-foreground/75">
                          {col.emptyHint}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {(() => {
                            const orderedTasks =
                              typeFilter === "all"
                                ? [...colTasks].sort(compareTasksShootsFirst)
                                : colTasks;
                            const firstDailyIdx =
                              typeFilter === "all"
                                ? orderedTasks.findIndex(
                                    (t) => t.task_type !== "shoot"
                                  )
                                : -1;
                            const showDivider = firstDailyIdx > 0;

                            return orderedTasks.map((task, idx) => (
                              <div key={task.id} className="contents">
                                {showDivider && idx === firstDailyIdx && (
                                  <div className="flex items-center gap-2 pt-1 pb-0.5">
                                    <span className="h-px flex-1 bg-[#E5E5E3]" />
                                    <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                      Daily & Ops
                                    </span>
                                    <span className="h-px flex-1 bg-[#E5E5E3]" />
                                  </div>
                                )}
                                <TaskCard
                                  task={task}
                                  assignee={
                                    task.assignee_id
                                      ? (staffById.get(task.assignee_id) ?? null)
                                      : null
                                  }
                                  currentUserId={currentUserId}
                                  isAdmin={isAdmin}
                                  isOnline={isOnline}
                                  nowMs={nowMs}
                                  studioToday={studioToday}
                                  busy={busyTaskIds.has(task.id)}
                                  draggable
                                  hideTodayPill={scheduleFilter === "today_overdue"}
                                  onSelect={openTaskDetails}
                                  onClaim={(t) => void requestClaimTask(t)}
                                  onMoveStatus={(t, st) => void requestMoveStatus(t, st)}
                                  onAdvanceShootStage={(t, sg) =>
                                    void handleAdvanceShootStage(t, sg)
                                  }
                                />
                              </div>
                            ));
                          })()}
                        </div>
                      )}
                    </DroppableCell>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto pb-2">
              <div className="min-w-0 space-y-2.5 lg:min-w-[920px]">
                {/* Sticky 3-Column Header Row */}
                <div className="hidden grid-cols-3 gap-2.5 rounded-md border border-[#E5E5E3] bg-card px-3 py-2 lg:grid">
                  {ACTIVE_COLUMNS.map((col) => (
                    <div key={col.status} className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold tracking-wider text-foreground uppercase">
                        {col.label}
                      </span>
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-secondary px-1.5 text-[10px] font-semibold text-muted-foreground tabular-nums">
                        {tasksByStatus[col.status].length}
                      </span>
                    </div>
                  ))}
                </div>

                {visibleSwimlanes.length === 0 ? (
                  <div className="rounded-md border border-[#E5E5E3] bg-card py-12 text-center">
                    <p className="text-sm font-medium text-foreground">
                      No matching tasks
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Adjust filters above or click &ldquo;Load Today&rsquo;s Routines&rdquo;.
                    </p>
                  </div>
                ) : (
                  visibleSwimlanes.map((lane) => {
                    // Auto-collapse lanes with 0 active tasks unless user toggled open
                    const isCollapsed =
                      laneOverrides[lane.key] ?? lane.tasks.length === 0;
                    const swatch = lane.member
                      ? resolveStaffScheduleColor(
                          lane.member.id,
                          lane.member.schedule_color
                        )
                      : null;

                    return (
                      <section
                        key={lane.key}
                        aria-label={`${lane.label} swimlane`}
                        className="group/lane overflow-hidden rounded-md border border-[#E5E5E3] bg-card"
                      >
                        <div
                          className={cn(
                            "flex items-center justify-between gap-2 bg-card px-3 py-1.5",
                            !isCollapsed && "border-b border-[#E5E5E3]"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => toggleLaneCollapse(lane.key, isCollapsed)}
                            aria-expanded={!isCollapsed}
                            className="flex min-h-8 min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            {isCollapsed ? (
                              <ChevronRight
                                className="size-3.5 shrink-0 text-muted-foreground"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronDown
                                className="size-3.5 shrink-0 text-muted-foreground"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            )}

                            {swatch && lane.member ? (
                              <span
                                className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border text-[9px] font-semibold"
                                style={{
                                  backgroundColor: swatch.bg,
                                  borderColor: swatch.border,
                                  color: swatch.text,
                                }}
                              >
                                {getStaffInitials(lane.member.full_name)}
                              </span>
                            ) : (
                              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-dashed border-[#C7C7C2] bg-background text-[9px] font-semibold text-muted-foreground">
                                ?
                              </span>
                            )}

                            <span className="truncate text-xs font-semibold text-foreground">
                              {lane.label}
                            </span>

                            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-secondary px-1 text-[10px] font-semibold text-muted-foreground tabular-nums">
                              {lane.tasks.length}
                            </span>
                          </button>

                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                openCreateTask(lane.member ? lane.member.id : null)
                              }
                              disabled={!isOnline}
                              className={cn(
                                "inline-flex min-h-7 shrink-0 items-center gap-1 rounded px-2 text-[11px] font-medium text-muted-foreground transition-opacity hover:bg-secondary hover:text-foreground disabled:opacity-50",
                                lane.tasks.length === 0
                                  ? "md:opacity-0 md:group-hover/lane:opacity-100 md:focus-visible:opacity-100"
                                  : ""
                              )}
                            >
                              <Plus className="size-3" strokeWidth={1.75} aria-hidden="true" />
                              <span>Add</span>
                            </button>
                          )}
                        </div>

                        {!isCollapsed && (
                          <div className="grid grid-cols-1 gap-2 bg-background p-2 lg:grid-cols-3">
                            {ACTIVE_COLUMNS.map((col) => {
                              const cellTasks = lane.tasks.filter((t) =>
                                col.status === "todo"
                                  ? t.status !== "in_progress" &&
                                    t.status !== "ready_review"
                                  : t.status === col.status
                              );

                              return (
                                <DroppableCell
                                  key={`${lane.key}:${col.status}`}
                                  id={`lane:${lane.key}:${col.status}`}
                                  className="flex min-h-[72px] flex-col gap-2 rounded-md p-1"
                                >
                                  {cellTasks.length > 0 && (
                                    <div className="flex items-center justify-between px-1 lg:hidden">
                                      <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                        {col.label}
                                      </span>
                                      <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                                        {cellTasks.length}
                                      </span>
                                    </div>
                                  )}

                                  {cellTasks.map((task) => (
                                    <TaskCard
                                      key={task.id}
                                      task={task}
                                      assignee={lane.member}
                                      currentUserId={currentUserId}
                                      isAdmin={isAdmin}
                                      isOnline={isOnline}
                                      nowMs={nowMs}
                                      studioToday={studioToday}
                                      busy={busyTaskIds.has(task.id)}
                                      draggable
                                      hideTodayPill={scheduleFilter === "today_overdue"}
                                      onSelect={openTaskDetails}
                                      onClaim={(t) => void requestClaimTask(t)}
                                      onMoveStatus={(t, st) =>
                                        void requestMoveStatus(t, st)
                                      }
                                      onAdvanceShootStage={(t, sg) =>
                                        void handleAdvanceShootStage(t, sg)
                                      }
                                    />
                                  ))}
                                </DroppableCell>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <DragOverlay zIndex={60} className="pointer-events-none">
            {activeDragTask ? (
              <div className="w-[290px]">
                <TaskCard
                  task={activeDragTask}
                  assignee={
                    activeDragTask.assignee_id
                      ? (staffById.get(activeDragTask.assignee_id) ?? null)
                      : null
                  }
                  currentUserId={currentUserId}
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  nowMs={nowMs}
                  studioToday={studioToday}
                  isOverlay
                />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <TaskTemplatesDialog
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        staffDirectory={staffDirectory}
        isOnline={isOnline}
        onTemplatesChanged={() => void refresh({ silent: true })}
      />

      <TaskDialog
        open={taskDialogOpen}
        onOpenChange={setTaskDialogOpen}
        task={selectedTask}
        staffDirectory={staffDirectory}
        isAdmin={isAdmin}
        isOnline={isOnline}
        nowMs={nowMs}
        defaultAssigneeId={newTaskDefaultAssignee}
        onSaved={() => refresh({ silent: true })}
        onClaim={(t) => requestClaimTask(t, true)}
        onMoveStatus={(t, st) => requestMoveStatus(t, st, true)}
        onAdvanceShootStage={handleAdvanceShootStage}
      />

      <ConfirmActionDialog
        open={pendingClaim !== null}
        onOpenChange={(open) => {
          if (!open) setPendingClaim(null);
        }}
        title="Claim Task"
        confirmLabel="Claim Task"
        tone="primary"
        onConfirm={executeConfirmClaim}
        description={
          pendingClaim ? (
            <>
              <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2 text-xs text-foreground">
                {pendingClaim.task.task_type === "shoot" &&
                pendingClaim.task.shootMeta ? (
                  <>
                    <p className="font-mono font-semibold tabular-nums">
                      {pendingClaim.task.shootMeta.orderNo} —{" "}
                      <span className="font-sans">
                        {pendingClaim.task.shootMeta.customerName}
                      </span>
                    </p>
                    {pendingClaim.task.shootMeta.packageName && (
                      <p className="mt-0.5 text-muted-foreground">
                        {pendingClaim.task.shootMeta.packageName}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="font-semibold">{pendingClaim.task.title}</p>
                )}
              </div>
              <p>
                Assign this task to you (
                <span className="font-semibold text-foreground">
                  {currentUserDisplayName}
                </span>
                )?
              </p>
            </>
          ) : null
        }
      />

      <ConfirmActionDialog
        open={pendingCompleteShoot !== null}
        onOpenChange={(open) => {
          if (!open) setPendingCompleteShoot(null);
        }}
        title="Complete Shoot Task"
        confirmLabel="Mark Shoot Done"
        tone="primary"
        onConfirm={executeConfirmCompleteShoot}
        description={
          pendingCompleteShoot ? (
            <>
              <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2 text-xs text-foreground">
                {pendingCompleteShoot.task.shootMeta ? (
                  <>
                    <p className="font-semibold">
                      <span className="font-mono tabular-nums">
                        {pendingCompleteShoot.task.shootMeta.orderNo}
                      </span>{" "}
                      — {pendingCompleteShoot.task.shootMeta.customerName}
                    </p>
                    {pendingCompleteShoot.task.shootMeta.packageName && (
                      <p className="mt-0.5 text-muted-foreground">
                        {pendingCompleteShoot.task.shootMeta.packageName}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="font-semibold">
                    {pendingCompleteShoot.task.title}
                  </p>
                )}
              </div>
              <p>
                Marking this shoot Done moves it to Completed Tasks and locks in
                its delivery SLA turnaround time.
              </p>
            </>
          ) : null
        }
      />
    </div>
  );
}
