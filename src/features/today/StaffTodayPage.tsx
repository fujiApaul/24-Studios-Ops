import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Columns3,
  Loader2,
  ReceiptText,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ClockCard } from "@/features/attendance/ClockCard";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import type { ShiftRow } from "@/features/attendance/types";
import { TaskCard } from "@/features/kanban/TaskCard";
import { TaskDialog } from "@/features/kanban/TaskDialog";
import {
  compareTasksShootsFirst,
  formatKanbanError,
  getFirstName,
  getShootStageMeta,
  getSyncedStageForColumn,
  getSyncedStatusForStage,
  type EnrichedTask,
  type ShootStage,
  type TaskStatus,
} from "@/features/kanban/types";
import { useKanbanData } from "@/features/kanban/useKanbanData";
import { useAuth } from "@/hooks/useAuth";
import {
  computeShiftDurationHours,
  formatHours,
  formatSqlTime,
  formatStudioDate,
  getStudioToday,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";

export function StaffTodayPage() {
  const { user, profile, isAdmin } = useAuth();
  const isOnline = useOnlineStatus();
  const currentUserId = user?.id ?? null;
  const studioToday = getStudioToday();

  const {
    activeTasks,
    todayDoneTasks,
    staffDirectory,
    staffById,
    loading: tasksLoading,
    error: tasksError,
    nowMs,
    refresh: refreshTasks,
    setActiveRawTasks,
    setTodayDoneRawTasks,
  } = useKanbanData();

  const [todayShifts, setTodayShifts] = useState<ShiftRow[]>([]);
  const [shiftsLoading, setShiftsLoading] = useState(true);
  const [unassignedOpen, setUnassignedOpen] = useState(false);

  const [selectedTask, setSelectedTask] = useState<EnrichedTask | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [busyTaskIds, setBusyTaskIds] = useState<Set<string>>(new Set());
  const [pendingClaim, setPendingClaim] = useState<{
    task: EnrichedTask;
    closeDialogOnConfirm?: boolean;
  } | null>(null);
  const [pendingCompleteShoot, setPendingCompleteShoot] = useState<{
    task: EnrichedTask;
    closeDialogOnConfirm?: boolean;
  } | null>(null);

  const taskLockRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;

    const run = async () => {
      const { data, error } = await supabase
        .from("shifts")
        .select("*")
        .eq("user_id", currentUserId)
        .eq("shift_date", getStudioToday())
        .eq("is_active", true)
        .order("start_time", { ascending: true });

      if (!active) return;

      if (error) {
        toast.error(formatKanbanError(error));
        setShiftsLoading(false);
        return;
      }

      setTodayShifts(data ?? []);
      setShiftsLoading(false);
    };

    void run();

    return () => {
      active = false;
    };
  }, [currentUserId]);

  const personalColor = useMemo(
    () =>
      resolveStaffScheduleColor(
        currentUserId ?? "studio-default",
        profile?.schedule_color
      ),
    [currentUserId, profile?.schedule_color]
  );

  const myTasks = useMemo(() => {
    if (!currentUserId) return [];
    return activeTasks
      .filter(
        (t) => t.assignee_id === currentUserId && t.scheduled_date <= studioToday
      )
      .sort(compareTasksShootsFirst);
  }, [activeTasks, currentUserId, studioToday]);

  const myDoneTodayCount = useMemo(() => {
    if (!currentUserId) return 0;
    return todayDoneTasks.filter(
      (t) => (t.completed_by ?? t.assignee_id) === currentUserId
    ).length;
  }, [todayDoneTasks, currentUserId]);

  const unassignedToday = useMemo(() => {
    return activeTasks
      .filter((t) => t.assignee_id === null && t.scheduled_date <= studioToday)
      .sort(compareTasksShootsFirst);
  }, [activeTasks, studioToday]);

  const markBusy = (taskId: string, busy: boolean) => {
    setBusyTaskIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(taskId);
      else next.delete(taskId);
      return next;
    });
  };

  const requestClaim = async (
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
    const { task, closeDialogOnConfirm } = pendingClaim;
    if (taskLockRef.current.has(task.id)) return;
    if (!isOnline) {
      throw new Error("You are offline. Reconnect before claiming tasks.");
    }

    taskLockRef.current.add(task.id);
    markBusy(task.id, true);
    setActiveRawTasks((prev) =>
      prev.map((row) =>
        row.id === task.id ? { ...row, assignee_id: currentUserId } : row
      )
    );

    try {
      const { data, error } = await supabase.rpc("claim_unassigned_task", {
        p_task_id: task.id,
      });

      if (error) {
        setActiveRawTasks((prev) =>
          prev.map((row) =>
            row.id === task.id ? { ...row, assignee_id: null } : row
          )
        );
        await refreshTasks({ silent: true });
        throw new Error(formatKanbanError(error));
      }

      if (data) {
        setActiveRawTasks((prev) =>
          prev.map((row) => (row.id === task.id ? { ...row, ...data } : row))
        );
      }
      toast.success("Task claimed and added to My Tasks.");
      if (closeDialogOnConfirm) {
        setDetailOpen(false);
      }
    } finally {
      taskLockRef.current.delete(task.id);
      markBusy(task.id, false);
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
      const msg = "You are offline. Reconnect before updating tasks.";
      if (throwOnError) throw new Error(msg);
      toast.error(msg);
      return;
    }

    taskLockRef.current.add(task.id);
    markBusy(task.id, true);

    const optimisticStage =
      task.task_type === "shoot" && targetStatus !== "done"
        ? getSyncedStageForColumn(targetStatus, task.shoot_stage)
        : task.shoot_stage;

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
      const { data, error } = await supabase.rpc("move_task_status", {
        p_task_id: task.id,
        p_status: targetStatus,
      });

      if (error) {
        await refreshTasks({ silent: true });
        const msg = formatKanbanError(error);
        if (throwOnError) throw new Error(msg);
        toast.error(msg);
        return;
      }

      if (targetStatus === "done") {
        toast.success("Task marked Done.");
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
    } finally {
      taskLockRef.current.delete(task.id);
      markBusy(task.id, false);
    }
  };

  const executeConfirmCompleteShoot = async () => {
    if (!pendingCompleteShoot) return;
    const { task, closeDialogOnConfirm } = pendingCompleteShoot;
    await executeMoveStatus(task, "done", true);
    if (closeDialogOnConfirm) {
      setDetailOpen(false);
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
    markBusy(task.id, true);

    setActiveRawTasks((prev) =>
      prev.map((row) =>
        row.id === task.id
          ? { ...row, status: syncedStatus, shoot_stage: nextStage }
          : row
      )
    );

    try {
      const { data, error } = await supabase.rpc("move_task_status", {
        p_task_id: task.id,
        p_status: syncedStatus,
        p_shoot_stage: nextStage,
      });

      if (error) {
        toast.error(formatKanbanError(error));
        await refreshTasks({ silent: true });
        return;
      }

      if (data) {
        setActiveRawTasks((prev) =>
          prev.map((row) => (row.id === task.id ? { ...row, ...data } : row))
        );
      }
      toast.success(`Shoot stage: ${getShootStageMeta(nextStage).label}`);
    } finally {
      taskLockRef.current.delete(task.id);
      markBusy(task.id, false);
    }
  };

  const displayName = profile?.full_name ?? user?.email?.split("@")[0] ?? "Team";
  const firstName = getFirstName(displayName);
  const myTotalToday = myTasks.length + myDoneTodayCount;

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={`DAILY BRIEF · ${formatStudioDate(studioToday).toUpperCase()}`}
        title="Today at 24 Studios"
        subtitle={`Welcome back, ${firstName}. Clock in, check your shift, and tackle today's tasks.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary md:min-h-10"
            >
              <Link to="/kanban">
                <Columns3 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                Kanban Board
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary md:min-h-10"
            >
              <Link to="/pos">
                <ReceiptText className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                Open POS
              </Link>
            </Button>
          </div>
        }
      />

      {!isOnline && (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-2.5 text-xs font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          Offline — clock actions and task updates are paused until reconnected.
        </div>
      )}

      {/* Top Section: Reused Phase 3 ClockCard */}
      <ClockCard />

      {/* Today's Shift Card */}
      <section aria-label="Today's shift" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-xs font-semibold tracking-wider text-foreground uppercase">
              Today&rsquo;s Shift
            </h2>
          </div>
          <Link
            to="/shifts"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
          >
            View Schedule
            <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>

        {shiftsLoading ? (
          <Card className="flex items-center gap-2 rounded-md border border-[#E5E5E3] bg-card px-4 py-5 text-sm text-muted-foreground shadow-none">
            <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            Checking your shift...
          </Card>
        ) : todayShifts.length === 0 ? (
          <Card className="flex flex-col gap-2 rounded-md border border-[#E5E5E3] bg-card p-4 shadow-none sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">
                No shift scheduled today
              </p>
              <p className="text-xs text-muted-foreground">
                Check the weekly schedule for your upcoming shifts.
              </p>
            </div>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="min-h-10 self-start rounded-md border-[#E5E5E3] bg-background text-xs sm:self-auto"
            >
              <Link to="/shifts">Weekly Shifts</Link>
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {todayShifts.map((shift) => {
              const durationHrs = computeShiftDurationHours(
                shift.start_time,
                shift.end_time
              );
              return (
                <div
                  key={shift.id}
                  className="space-y-1.5 rounded-md border border-l-[4px] p-4"
                  style={{
                    backgroundColor: personalColor.bg,
                    borderColor: personalColor.border,
                    borderLeftColor: personalColor.accent,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-base font-semibold text-[#111111] tabular-nums">
                      {formatSqlTime(shift.start_time)} – {formatSqlTime(shift.end_time)}
                    </p>
                    <span
                      className="rounded-md bg-card/80 px-2 py-0.5 text-xs font-semibold tabular-nums"
                      style={{ color: personalColor.text }}
                    >
                      {formatHours(durationHrs)}
                    </span>
                  </div>
                  <p
                    className="text-xs font-semibold tracking-wider uppercase"
                    style={{ color: personalColor.text }}
                  >
                    {shift.role_label}
                  </p>
                  {shift.notes && (
                    <p className="text-xs text-[#111111]/80">{shift.notes}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* My Tasks (Today + Overdue) */}
      <section aria-label="My assigned tasks" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold tracking-wider text-foreground uppercase">
              My Tasks · Today & Overdue
            </h2>
            <Badge
              variant="outline"
              className="rounded-md border-[#E5E5E3] bg-card px-2 py-0.5 text-[11px] font-semibold tabular-nums"
            >
              {myDoneTodayCount}/{myTotalToday} done today
            </Badge>
          </div>

          <Link
            to="/kanban"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
          >
            Full Kanban Board
            <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>

        {tasksLoading ? (
          <Card className="flex items-center justify-center gap-2 rounded-md border border-[#E5E5E3] bg-card py-12 text-sm text-muted-foreground shadow-none">
            <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            Loading your tasks...
          </Card>
        ) : tasksError ? (
          <Card className="rounded-md border border-status-danger-border bg-status-danger-subtle p-4 text-sm text-status-danger shadow-none">
            {tasksError}
          </Card>
        ) : myTasks.length === 0 ? (
          <Card className="rounded-md border border-dashed border-[#E5E5E3] bg-card py-10 text-center shadow-none">
            <p className="text-sm font-medium text-foreground">
              You&rsquo;re all caught up
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              No overdue or today-scheduled tasks are currently assigned to you.
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {myTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                assignee={
                  task.assignee_id ? (staffById.get(task.assignee_id) ?? null) : null
                }
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                isOnline={isOnline}
                nowMs={nowMs}
                studioToday={studioToday}
                busy={busyTaskIds.has(task.id)}
                draggable={false}
                alwaysShowActions
                hideTodayPill
                onSelect={(t) => {
                  setSelectedTask(t);
                  setDetailOpen(true);
                }}
                onMoveStatus={(t, st) => void requestMoveStatus(t, st)}
                onAdvanceShootStage={(t, sg) => void handleAdvanceShootStage(t, sg)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Open / Unassigned Today (Collapsible) */}
      {!tasksLoading && unassignedToday.length > 0 && (
        <section
          aria-label="Open unassigned tasks"
          className="overflow-hidden rounded-md border border-[#E5E5E3] bg-card"
        >
          <button
            type="button"
            onClick={() => setUnassignedOpen((prev) => !prev)}
            aria-expanded={unassignedOpen}
            className="flex min-h-12 w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-background"
          >
            <div className="flex items-center gap-2">
              {unassignedOpen ? (
                <ChevronDown className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ChevronRight className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span className="text-xs font-semibold tracking-wider text-foreground uppercase">
                Open / Unassigned Today
              </span>
              <Badge
                variant="outline"
                className="rounded-md border-brand-border bg-brand-subtle px-1.5 py-0 text-[10px] font-semibold text-brand tabular-nums"
              >
                {unassignedToday.length}
              </Badge>
            </div>
            <span className="text-xs text-muted-foreground">
              Tap to claim
            </span>
          </button>

          {unassignedOpen && (
            <div className="grid grid-cols-1 gap-3 border-t border-[#E5E5E3] bg-background p-3 md:grid-cols-2">
              {unassignedToday.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  assignee={null}
                  currentUserId={currentUserId}
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  nowMs={nowMs}
                  studioToday={studioToday}
                  busy={busyTaskIds.has(task.id)}
                  draggable={false}
                  alwaysShowActions
                  hideTodayPill
                  onSelect={(t) => {
                    setSelectedTask(t);
                    setDetailOpen(true);
                  }}
                  onClaim={(t) => void requestClaim(t)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      <TaskDialog
        open={detailOpen}
        onOpenChange={setDetailOpen}
        task={selectedTask}
        staffDirectory={staffDirectory}
        isAdmin={isAdmin}
        isOnline={isOnline}
        nowMs={nowMs}
        onSaved={() => refreshTasks({ silent: true })}
        onClaim={(t) => requestClaim(t, true)}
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
                  {displayName}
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
