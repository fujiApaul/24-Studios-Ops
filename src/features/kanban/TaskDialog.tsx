import { useRef, useState, type FormEvent } from "react";
import {
  Archive,
  Camera,
  Check,
  Clock,
  Gift,
  Loader2,
  Lock,
  RotateCcw,
  Sparkles,
  UserPlus,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  SHOOT_STAGES,
  computeSlaInfo,
  formatKanbanError,
  getShootStageMeta,
  getStaffInitials,
  isShootStage,
  type EnrichedTask,
  type ShootStage,
  type TaskPriority,
  type TaskStatus,
} from "@/features/kanban/types";
import { useAuth } from "@/hooks/useAuth";
import {
  formatStudioDate,
  formatStudioDateTime,
  getStudioToday,
  studioDateTimeLocalToIso,
  toStudioDateTimeLocalValue,
} from "@/lib/format";
import { supabase, type StaffDirectoryEntry } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface TaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: EnrichedTask | null;
  staffDirectory: StaffDirectoryEntry[];
  isAdmin: boolean;
  isOnline: boolean;
  nowMs: number;
  defaultAssigneeId?: string | null;
  onSaved: () => Promise<void>;
  onClaim?: (task: EnrichedTask) => Promise<void>;
  onMoveStatus?: (task: EnrichedTask, status: TaskStatus) => Promise<void>;
  onAdvanceShootStage?: (task: EnrichedTask, stage: ShootStage) => Promise<void>;
}

interface TaskFormState {
  title: string;
  description: string;
  taskType: "daily" | "ops";
  priority: TaskPriority;
  assigneeId: string;
  scheduledDate: string;
  dueAtLocal: string;
  status: TaskStatus;
  shootStage: ShootStage;
}

function buildInitialForm(
  task: EnrichedTask | null,
  defaultAssigneeId?: string | null
): TaskFormState {
  if (!task) {
    return {
      title: "",
      description: "",
      taskType: "ops",
      priority: "normal",
      assigneeId: defaultAssigneeId ?? "unassigned",
      scheduledDate: getStudioToday(),
      dueAtLocal: "",
      status: "todo",
      shootStage: "queued",
    };
  }

  return {
    title: task.title,
    description: task.description ?? "",
    taskType: task.task_type === "daily" ? "daily" : "ops",
    priority:
      task.priority === "urgent" || task.priority === "low"
        ? task.priority
        : "normal",
    assigneeId: task.assignee_id ?? "unassigned",
    scheduledDate: task.scheduled_date,
    dueAtLocal: task.due_at
      ? toStudioDateTimeLocalValue(new Date(task.due_at))
      : "",
    status:
      task.status === "in_progress" ||
      task.status === "ready_review" ||
      task.status === "done"
        ? task.status
        : "todo",
    shootStage: isShootStage(task.shoot_stage) ? task.shoot_stage : "queued",
  };
}

export function TaskDialog(props: TaskDialogProps) {
  const { open, onOpenChange, task, defaultAssigneeId } = props;
  const formKey = `${task?.id ?? "new"}-${defaultAssigneeId ?? "none"}-${String(open)}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-xs sm:max-w-lg">
        {open ? <TaskDialogBody key={formKey} {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function TaskDialogBody({
  onOpenChange,
  task,
  staffDirectory,
  isAdmin,
  isOnline,
  nowMs,
  defaultAssigneeId,
  onSaved,
  onClaim,
  onMoveStatus,
  onAdvanceShootStage,
}: TaskDialogProps) {
  const { user } = useAuth();
  const isCreateMode = task === null;
  const isShoot = task?.task_type === "shoot";

  const [form, setForm] = useState<TaskFormState>(() =>
    buildInitialForm(task, defaultAssigneeId)
  );
  const [saving, setSaving] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [pendingCompleteShootConfirm, setPendingCompleteShootConfirm] =
    useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const submitLockRef = useRef(false);
  const actionLockRef = useRef(false);

  const staffById = new Map(staffDirectory.map((s) => [s.id, s]));
  const currentAssignee = task?.assignee_id
    ? (staffById.get(task.assignee_id) ?? null)
    : null;
  const assigneeSwatch = currentAssignee
    ? resolveStaffScheduleColor(currentAssignee.id, currentAssignee.schedule_color)
    : null;

  const currentUserId = user?.id ?? null;
  const isUnassigned = task !== null && task.assignee_id === null;
  const isMine = task !== null && currentUserId !== null && task.assignee_id === currentUserId;
  const isDone = task?.status === "done";
  const sla = isShoot && task ? computeSlaInfo(task.due_at, nowMs, task.completed_at) : null;

  const executeSave = async (throwOnError = false) => {
    if (!isAdmin || submitLockRef.current) return;
    if (!isOnline) {
      const msg = "You are offline. Reconnect before saving tasks.";
      if (throwOnError) throw new Error(msg);
      toast.error(msg);
      return;
    }

    const title = form.title.trim();
    const assigneeId =
      form.assigneeId === "unassigned" ? null : form.assigneeId;
    const dueAtIso = form.dueAtLocal.trim()
      ? studioDateTimeLocalToIso(form.dueAtLocal)
      : null;

    submitLockRef.current = true;
    setSaving(true);
    try {
      if (isCreateMode) {
        if (!user?.id) {
          const msg = "Not signed in.";
          if (throwOnError) throw new Error(msg);
          toast.error(msg);
          return;
        }

        const { error } = await supabase.from("tasks").insert({
          title,
          description: form.description.trim() || null,
          task_type: form.taskType,
          shoot_stage: null,
          priority: form.priority,
          assignee_id: assigneeId,
          scheduled_date: form.scheduledDate,
          due_at: dueAtIso,
          status: form.status === "done" ? "todo" : form.status,
          created_by: user.id,
        });

        if (error) {
          const msg = formatKanbanError(error);
          if (throwOnError) throw new Error(msg);
          toast.error(msg);
          return;
        }

        toast.success("Task added to board.");
      } else if (task) {
        const { error: updateErr } = await supabase
          .from("tasks")
          .update({
            title,
            description: form.description.trim() || null,
            task_type: isShoot ? "shoot" : form.taskType,
            priority: form.priority,
            assignee_id: assigneeId,
            scheduled_date: form.scheduledDate,
            due_at: dueAtIso,
          })
          .eq("id", task.id);

        if (updateErr) {
          const msg = formatKanbanError(updateErr);
          if (throwOnError) throw new Error(msg);
          toast.error(msg);
          return;
        }

        const statusChanged = form.status !== task.status;
        const stageChanged = isShoot && form.shootStage !== task.shoot_stage;

        if (statusChanged || stageChanged) {
          const { error: moveErr } = await supabase.rpc("move_task_status", {
            p_task_id: task.id,
            p_status: form.status,
            p_shoot_stage: isShoot && stageChanged ? form.shootStage : undefined,
          });

          if (moveErr) {
            await onSaved();
            const msg = formatKanbanError(moveErr);
            if (throwOnError) throw new Error(msg);
            toast.error(msg);
            return;
          }
        }

        toast.success("Task updated.");
      }

      await onSaved();
      onOpenChange(false);
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || submitLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before saving tasks.");
      return;
    }

    const title = form.title.trim();
    if (!title) {
      toast.error("Task title is required.");
      return;
    }
    if (!form.scheduledDate) {
      toast.error("Scheduled date is required.");
      return;
    }

    if (
      !isCreateMode &&
      task &&
      isShoot &&
      task.status !== "done" &&
      form.status === "done"
    ) {
      setPendingCompleteShootConfirm(true);
      return;
    }

    await executeSave(false);
  };

  const handleConfirmArchive = async () => {
    if (!task || !isAdmin) return;
    if (!isOnline) {
      throw new Error("You are offline. Reconnect before archiving tasks.");
    }

    const { error } = await supabase.rpc("archive_task", {
      p_task_id: task.id,
    });

    if (error) {
      throw new Error(formatKanbanError(error));
    }

    toast.success("Task archived.");
    await onSaved();
    onOpenChange(false);
  };

  const runStaffAction = async (fn: () => Promise<void>, closeAfter = false) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setActionBusy(true);
    try {
      await fn();
      if (closeAfter) {
        onOpenChange(false);
      }
    } finally {
      actionLockRef.current = false;
      setActionBusy(false);
    }
  };

  const shootSummaryBlock = task?.shootMeta ? (
    <div className="space-y-3 rounded-md border border-[#E5E5E3] border-l-[3px] border-l-primary bg-background p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded border border-[#E5E5E3] bg-card px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
            <Camera className="size-3 text-primary" strokeWidth={1.75} aria-hidden="true" />
            {task.shootMeta.orderNo}
          </span>
          {(task.shootMeta.requiresEditing || task.shoot_stage === "editing") && (
            <span className="inline-flex items-center gap-1 rounded border border-brand-border bg-brand-subtle px-1.5 py-0.5 text-[10px] font-semibold text-brand uppercase">
              <Sparkles className="size-2.5" strokeWidth={2} aria-hidden="true" />
              Editing
            </span>
          )}
          {task.shoot_stage && (
            <Badge
              variant="outline"
              className="rounded-md border-[#E5E5E3] bg-card text-[10px] font-semibold uppercase"
            >
              {getShootStageMeta(task.shoot_stage).label}
            </Badge>
          )}
        </div>

        {sla && sla.state !== "none" && (
          <span
            className={cn(
              "inline-flex items-center gap-1 text-xs font-semibold tabular-nums",
              sla.state === "overdue" || sla.state === "late"
                ? "text-status-danger"
                : sla.state === "warning"
                  ? "text-status-warning"
                  : sla.state === "met"
                    ? "text-status-success"
                    : "text-muted-foreground"
            )}
          >
            <Clock className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            {sla.label}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
            Client
          </p>
          <p className="font-semibold text-foreground">
            {task.shootMeta.customerName}
            {task.shootMeta.totalPax
              ? ` · ${task.shootMeta.totalPax} pax${task.shootMeta.extraMidShootPax > 0 ? ` (+${task.shootMeta.extraMidShootPax} mid-shoot)` : ""}`
              : ""}
          </p>
        </div>

        {task.shootMeta.sessionAt && (
          <div>
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Session Time
            </p>
            <p className="font-medium text-foreground tabular-nums">
              {formatStudioDateTime(task.shootMeta.sessionAt)}
            </p>
          </div>
        )}

        {task.shootMeta.packageName && (
          <div>
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Package
            </p>
            <p className="font-medium text-foreground">{task.shootMeta.packageName}</p>
          </div>
        )}

        {task.shootMeta.printsSummary && (
          <div>
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Prints & Soft Copy
            </p>
            <p className="text-foreground">{task.shootMeta.printsSummary}</p>
          </div>
        )}
      </div>

      {task.shootMeta.backdrops.length > 0 && (
        <div>
          <p className="mb-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
            Backdrops
          </p>
          <div className="flex flex-wrap gap-1.5">
            {task.shootMeta.backdrops.map((bd) => (
              <span
                key={bd.id}
                className="inline-flex items-center gap-1.5 rounded border border-[#E5E5E3] bg-card px-2 py-0.5 text-xs text-foreground"
              >
                <span
                  className="size-3 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: bd.hexColor }}
                  aria-hidden="true"
                />
                {bd.name}
              </span>
            ))}
          </div>
        </div>
      )}

      {task.shootMeta.addonSummary.length > 0 && (
        <div>
          <p className="mb-0.5 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
            Add-ons
          </p>
          <p className="text-xs text-foreground">
            {task.shootMeta.addonSummary.join(" · ")}
          </p>
        </div>
      )}

      {task.shootMeta.midShootAddons.length > 0 && (
        <div>
          <p className="mb-0.5 text-[10px] font-semibold tracking-wider text-brand uppercase">
            Mid-shoot Add-ons
          </p>
          <div className="space-y-0.5 text-xs text-foreground">
            {task.shootMeta.midShootAddons.map((entry, idx) => (
              <p key={`${entry.orderNo}-${idx}`}>
                <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {entry.orderNo}:
                </span>{" "}
                {entry.items.length > 0 ? entry.items.join(", ") : "Backdrop update"}
              </p>
            ))}
          </div>
        </div>
      )}

      {task.shootMeta.freebies.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-foreground">
          <Gift className="size-3.5 text-primary" strokeWidth={1.75} aria-hidden="true" />
          <span>{task.shootMeta.freebies.join(" · ")}</span>
        </div>
      )}
    </div>
  ) : null;

  return (
    <>
      <DialogHeader className="shrink-0 border-b border-[#E5E5E3] px-5 py-4">
          <DialogTitle className="font-display pr-6 text-xl font-semibold text-foreground">
            {isCreateMode
              ? "New Task"
              : isAdmin
                ? isShoot
                  ? "Shoot Task Details"
                  : "Edit Task"
                : isShoot && task?.shootMeta
                  ? task.shootMeta.orderNo
                  : "Task Details"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {isCreateMode
              ? "Create an ad-hoc ops or daily checklist task on the active Kanban board."
              : isAdmin
                ? "Update assignment, schedule, or stage. Changes respect Asia/Manila time."
                : "View task notes and details. Only assigned staff or admins can change status."}
          </DialogDescription>
        </DialogHeader>

        {!isOnline && (
          <div className="flex items-center gap-2 border-b border-status-danger-border bg-status-danger-subtle px-5 py-2 text-xs font-medium text-status-danger">
            <WifiOff className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            Offline — changes are disabled until reconnected.
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {isAdmin ? (
            <form
              id="kanban-task-form"
              onSubmit={(e) => void handleSave(e)}
              className="space-y-4"
            >
              {shootSummaryBlock}

              <div className="space-y-1.5">
                <Label htmlFor="task-title" className="text-xs font-medium">
                  Title
                </Label>
                <Input
                  id="task-title"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="e.g. Restock 4x6 photo paper"
                  maxLength={160}
                  required
                  className="h-10 rounded-md border-[#E5E5E3] bg-card text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="task-desc" className="text-xs font-medium">
                  Notes / Checklist
                </Label>
                <Textarea
                  id="task-desc"
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Details, shoot notes, or steps..."
                  rows={isShoot ? 3 : 4}
                  className="rounded-md border-[#E5E5E3] bg-card text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {!isShoot && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Type</Label>
                    <Select
                      value={form.taskType}
                      onValueChange={(value) =>
                        setForm((prev) => ({
                          ...prev,
                          taskType: value === "daily" ? "daily" : "ops",
                        }))
                      }
                    >
                      <SelectTrigger className="h-10 w-full rounded-md border-[#E5E5E3] bg-card text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ops">Ops Task</SelectItem>
                        <SelectItem value="daily">Daily Routine</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Priority</Label>
                  <Select
                    value={form.priority}
                    onValueChange={(value) =>
                      setForm((prev) => ({
                        ...prev,
                        priority:
                          value === "urgent" || value === "low"
                            ? value
                            : "normal",
                      }))
                    }
                  >
                    <SelectTrigger className="h-10 w-full rounded-md border-[#E5E5E3] bg-card text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="low">Low</SelectItem>
                      <SelectItem value="normal">Normal</SelectItem>
                      <SelectItem value="urgent">Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Assignee</Label>
                  <Select
                    value={form.assigneeId}
                    onValueChange={(value) =>
                      setForm((prev) => ({ ...prev, assigneeId: value }))
                    }
                  >
                    <SelectTrigger className="h-10 w-full rounded-md border-[#E5E5E3] bg-card text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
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
                                className="size-2 rounded-full"
                                style={{ backgroundColor: swatch.accent }}
                              />
                              {member.full_name}
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Column Status</Label>
                  <Select
                    value={form.status}
                    onValueChange={(value) =>
                      setForm((prev) => ({
                        ...prev,
                        status:
                          value === "in_progress" ||
                          value === "ready_review" ||
                          value === "done"
                            ? value
                            : "todo",
                      }))
                    }
                  >
                    <SelectTrigger className="h-10 w-full rounded-md border-[#E5E5E3] bg-card text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todo">To Do</SelectItem>
                      <SelectItem value="in_progress">In Progress</SelectItem>
                      <SelectItem value="ready_review">Ready / Review</SelectItem>
                      {!isCreateMode && (
                        <SelectItem value="done">Done (Completed Log)</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="task-date" className="text-xs font-medium">
                    Scheduled Date (Manila)
                  </Label>
                  <Input
                    id="task-date"
                    type="date"
                    value={form.scheduledDate}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        scheduledDate: e.target.value,
                      }))
                    }
                    required
                    className="h-10 rounded-md border-[#E5E5E3] bg-card text-sm tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="task-due" className="text-xs font-medium">
                    Due / SLA (Optional, PHT)
                  </Label>
                  <Input
                    id="task-due"
                    type="datetime-local"
                    value={form.dueAtLocal}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, dueAtLocal: e.target.value }))
                    }
                    className="h-10 rounded-md border-[#E5E5E3] bg-card text-sm tabular-nums"
                  />
                </div>
              </div>

              {isShoot && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Shoot Stage</Label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {SHOOT_STAGES.map((st) => {
                      const active = form.shootStage === st.value;
                      return (
                        <button
                          key={st.value}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              shootStage: st.value,
                              status:
                                prev.status === "done" ? "done" : st.column,
                            }))
                          }
                          className={cn(
                            "min-h-9 rounded-md border px-1.5 text-[10px] font-semibold transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-[#E5E5E3] bg-background text-muted-foreground hover:bg-secondary hover:text-foreground"
                          )}
                        >
                          {st.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!isCreateMode && task && (
                <div className="rounded-md border border-[#E5E5E3] bg-background px-3 py-2 text-[11px] text-muted-foreground tabular-nums">
                  Created {formatStudioDateTime(task.created_at)}
                  {task.completed_at
                    ? ` · Completed ${formatStudioDateTime(task.completed_at)}`
                    : ""}
                </div>
              )}

              {!isCreateMode && task && (
                <div className="border-t border-[#E5E5E3] pt-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setArchiveConfirmOpen(true)}
                    disabled={!isOnline}
                    className="min-h-10 rounded-md px-2 text-xs font-medium text-destructive hover:bg-status-danger-subtle hover:text-destructive"
                  >
                    <Archive className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Archive Task
                  </Button>
                </div>
              )}
            </form>
          ) : task ? (
            <div className="space-y-4">
              {shootSummaryBlock}

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="outline"
                    className="rounded-md border-[#E5E5E3] bg-background text-[10px] font-semibold uppercase"
                  >
                    {task.task_type}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="rounded-md border-[#E5E5E3] bg-secondary text-[10px] font-semibold uppercase"
                  >
                    {task.status.replace("_", " ")}
                  </Badge>
                  {task.priority === "urgent" && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-status-danger">
                      <span className="size-1.5 rounded-full bg-destructive" />
                      Urgent
                    </span>
                  )}
                </div>
                <h3 className="pt-1 text-base font-semibold text-foreground">
                  {task.title}
                </h3>
              </div>

              {task.description && (
                <div className="rounded-md border border-[#E5E5E3] bg-background p-3 text-xs leading-relaxed whitespace-pre-line text-foreground">
                  {task.description}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Assignee
                  </p>
                  {currentAssignee && assigneeSwatch ? (
                    <span className="mt-1 inline-flex items-center gap-1.5 font-medium text-foreground">
                      <span
                        className="inline-flex size-5 items-center justify-center rounded border text-[9px] font-semibold"
                        style={{
                          backgroundColor: assigneeSwatch.bg,
                          borderColor: assigneeSwatch.border,
                          color: assigneeSwatch.text,
                        }}
                      >
                        {getStaffInitials(currentAssignee.full_name)}
                      </span>
                      {currentAssignee.full_name}
                    </span>
                  ) : (
                    <p className="mt-1 text-muted-foreground">Unassigned</p>
                  )}
                </div>

                <div>
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Scheduled
                  </p>
                  <p className="mt-1 font-medium text-foreground tabular-nums">
                    {formatStudioDate(task.scheduled_date)}
                  </p>
                </div>

                <div>
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Created
                  </p>
                  <p className="mt-1 text-muted-foreground tabular-nums">
                    {formatStudioDateTime(task.created_at)}
                  </p>
                </div>

                {task.completed_at && (
                  <div>
                    <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Completed
                    </p>
                    <p className="mt-1 font-medium text-status-success tabular-nums">
                      {formatStudioDateTime(task.completed_at)}
                    </p>
                  </div>
                )}
              </div>

              {isShoot && isMine && !isDone && onAdvanceShootStage && (
                <div className="space-y-1.5 border-t border-[#E5E5E3] pt-3">
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Update Shoot Stage
                  </p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {SHOOT_STAGES.map((st) => {
                      const active = task.shoot_stage === st.value;
                      return (
                        <button
                          key={st.value}
                          type="button"
                          disabled={!isOnline || actionBusy}
                          onClick={() =>
                            void runStaffAction(() =>
                              onAdvanceShootStage(task, st.value)
                            )
                          }
                          className={cn(
                            "min-h-10 rounded-md border px-1 text-[10px] font-semibold transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-[#E5E5E3] bg-background text-muted-foreground hover:bg-secondary hover:text-foreground"
                          )}
                        >
                          {st.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!isMine && !isUnassigned && !isDone && (
                <div className="flex items-center gap-2 rounded-md border border-[#E5E5E3] bg-background px-3 py-2.5 text-xs text-muted-foreground">
                  <Lock className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    Assigned to{" "}
                    <strong className="font-medium text-foreground">
                      {currentAssignee?.full_name ?? "a coworker"}
                    </strong>
                    . Read-only view.
                  </span>
                </div>
              )}
            </div>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 gap-2 border-t border-[#E5E5E3] bg-background/50 px-5 py-3">
          {isAdmin ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={saving}
                className="min-h-10 rounded-md border-[#E5E5E3] bg-card text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="kanban-task-form"
                disabled={saving || !isOnline}
                className="min-h-10 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-[#75171A]"
              >
                {saving && (
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                )}
                {isCreateMode ? "Create Task" : "Save Changes"}
              </Button>
            </>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              {task && isUnassigned && !isDone && onClaim && (
                <Button
                  type="button"
                  disabled={!isOnline || actionBusy}
                  onClick={() => void runStaffAction(() => onClaim(task))}
                  className="min-h-11 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-[#75171A]"
                >
                  <UserPlus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Claim Task
                </Button>
              )}

              {task && isMine && !isDone && onMoveStatus && (
                <>
                  {task.status === "todo" && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!isOnline || actionBusy}
                      onClick={() =>
                        void runStaffAction(() => onMoveStatus(task, "in_progress"), true)
                      }
                      className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-4 text-xs font-semibold"
                    >
                      Start Task
                    </Button>
                  )}
                  {task.status === "in_progress" && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!isOnline || actionBusy}
                      onClick={() =>
                        void runStaffAction(() => onMoveStatus(task, "ready_review"), true)
                      }
                      className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-4 text-xs font-semibold"
                    >
                      For Review
                    </Button>
                  )}
                  {task.status !== "todo" && (
                    <Button
                      type="button"
                      disabled={!isOnline || actionBusy}
                      onClick={() =>
                        void runStaffAction(
                          () => onMoveStatus(task, "done"),
                          !isShoot
                        )
                      }
                      className="min-h-11 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-[#75171A]"
                    >
                      <Check className="size-3.5" strokeWidth={2} aria-hidden="true" />
                      Mark Done
                    </Button>
                  )}
                </>
              )}

              {task && isDone && isAdmin && onMoveStatus && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!isOnline || actionBusy}
                  onClick={() =>
                    void runStaffAction(() => onMoveStatus(task, "ready_review"), true)
                  }
                  className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-4 text-xs font-semibold"
                >
                  <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Reopen
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-4 text-xs"
              >
                Close
              </Button>
            </div>
          )}
        </DialogFooter>

        <ConfirmActionDialog
          open={archiveConfirmOpen && task !== null}
          onOpenChange={setArchiveConfirmOpen}
          title="Archive Task"
          confirmLabel="Archive Task"
          tone="destructive"
          onConfirm={handleConfirmArchive}
          description={
            task ? (
              <>
                <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2 text-xs text-foreground">
                  {task.task_type === "shoot" && task.shootMeta ? (
                    <p className="font-semibold">
                      <span className="font-mono tabular-nums">
                        {task.shootMeta.orderNo}
                      </span>{" "}
                      — {task.shootMeta.customerName}
                    </p>
                  ) : null}
                  <p
                    className={cn(
                      "font-medium",
                      task.task_type === "shoot" && task.shootMeta
                        ? "mt-0.5 text-muted-foreground"
                        : "font-semibold"
                    )}
                  >
                    {task.title}
                  </p>
                </div>
                <p>
                  This hides the task from the active board and completed logs.
                </p>
              </>
            ) : null
          }
        />

        <ConfirmActionDialog
          open={pendingCompleteShootConfirm && task !== null}
          onOpenChange={setPendingCompleteShootConfirm}
          title="Complete Shoot Task"
          confirmLabel="Mark Shoot Done"
          tone="primary"
          onConfirm={() => executeSave(true)}
          description={
            task ? (
              <>
                <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2 text-xs text-foreground">
                  {task.shootMeta ? (
                    <>
                      <p className="font-semibold">
                        <span className="font-mono tabular-nums">
                          {task.shootMeta.orderNo}
                        </span>{" "}
                        — {task.shootMeta.customerName}
                      </p>
                      {task.shootMeta.packageName && (
                        <p className="mt-0.5 text-muted-foreground">
                          {task.shootMeta.packageName}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="font-semibold">{task.title}</p>
                  )}
                </div>
                <p>
                  Marking this shoot Done moves it to Completed Tasks and locks
                  in its delivery SLA turnaround time.
                </p>
              </>
            ) : null
          }
        />
    </>
  );
}
