import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, Pencil, Plus, Repeat, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  ISO_WEEKDAYS,
  formatKanbanError,
  formatWeekdaysSummary,
  type TaskPriority,
  type TaskTemplateRow,
} from "@/features/kanban/types";
import { useAuth } from "@/hooks/useAuth";
import { supabase, type StaffDirectoryEntry } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface TaskTemplatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  staffDirectory: StaffDirectoryEntry[];
  isOnline: boolean;
  onTemplatesChanged?: () => void;
}

interface TemplateFormState {
  title: string;
  description: string;
  taskType: "daily" | "ops";
  priority: TaskPriority;
  defaultAssigneeId: string;
  daysOfWeek: number[];
  sortOrder: string;
}

const EMPTY_FORM: TemplateFormState = {
  title: "",
  description: "",
  taskType: "daily",
  priority: "normal",
  defaultAssigneeId: "unassigned",
  daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
  sortOrder: "10",
};

export function TaskTemplatesDialog({
  open,
  onOpenChange,
  staffDirectory,
  isOnline,
  onTemplatesChanged,
}: TaskTemplatesDialogProps) {
  const { user } = useAuth();

  const [templates, setTemplates] = useState<TaskTemplateRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TemplateFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const saveLockRef = useRef(false);
  const toggleLockRef = useRef<Set<string>>(new Set());

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: fetchError } = await supabase
      .from("task_templates")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true });

    if (fetchError) {
      setError(formatKanbanError(fetchError));
      setLoading(false);
      return;
    }

    setTemplates(data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;

    const run = async () => {
      const { data, error: fetchError } = await supabase
        .from("task_templates")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("title", { ascending: true });

      if (!active) return;

      if (fetchError) {
        setError(formatKanbanError(fetchError));
        setLoading(false);
        return;
      }

      setError(null);
      setTemplates(data ?? []);
      setLoading(false);
    };

    void run();

    return () => {
      active = false;
    };
  }, [open]);

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setFormOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    }
    onOpenChange(nextOpen);
  };

  const startCreate = () => {
    const maxSort = templates.reduce((max, t) => Math.max(max, t.sort_order), 0);
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      sortOrder: String(maxSort + 1),
    });
    setFormOpen(true);
  };

  const startEdit = (tpl: TaskTemplateRow) => {
    setEditingId(tpl.id);
    setForm({
      title: tpl.title,
      description: tpl.description ?? "",
      taskType: tpl.task_type === "ops" ? "ops" : "daily",
      priority:
        tpl.priority === "urgent" || tpl.priority === "low"
          ? tpl.priority
          : "normal",
      defaultAssigneeId: tpl.default_assignee_id ?? "unassigned",
      daysOfWeek: [...tpl.days_of_week].sort((a, b) => a - b),
      sortOrder: String(tpl.sort_order),
    });
    setFormOpen(true);
  };

  const toggleWeekday = (isoDay: number) => {
    setForm((prev) => {
      const exists = prev.daysOfWeek.includes(isoDay);
      const next = exists
        ? prev.daysOfWeek.filter((d) => d !== isoDay)
        : [...prev.daysOfWeek, isoDay].sort((a, b) => a - b);
      return { ...prev, daysOfWeek: next };
    });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (saveLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect to save routine templates.");
      return;
    }

    const title = form.title.trim();
    if (!title) {
      toast.error("Routine title is required.");
      return;
    }
    if (form.daysOfWeek.length === 0) {
      toast.error("Select at least one active weekday.");
      return;
    }

    const sortOrder = Number.parseInt(form.sortOrder, 10);
    const safeSortOrder = Number.isFinite(sortOrder) ? sortOrder : 0;
    const assigneeId =
      form.defaultAssigneeId === "unassigned" ? null : form.defaultAssigneeId;

    saveLockRef.current = true;
    setSaving(true);
    try {
      if (editingId) {
        const { error: updateErr } = await supabase
          .from("task_templates")
          .update({
            title,
            description: form.description.trim() || null,
            task_type: form.taskType,
            priority: form.priority,
            default_assignee_id: assigneeId,
            days_of_week: form.daysOfWeek,
            sort_order: safeSortOrder,
          })
          .eq("id", editingId);

        if (updateErr) {
          toast.error(formatKanbanError(updateErr));
          return;
        }
        toast.success("Routine template updated.");
      } else {
        const { error: insertErr } = await supabase
          .from("task_templates")
          .insert({
            title,
            description: form.description.trim() || null,
            task_type: form.taskType,
            priority: form.priority,
            default_assignee_id: assigneeId,
            days_of_week: form.daysOfWeek,
            sort_order: safeSortOrder,
            is_active: true,
            created_by: user?.id ?? null,
          });

        if (insertErr) {
          toast.error(formatKanbanError(insertErr));
          return;
        }
        toast.success("Routine template created.");
      }

      setFormOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadTemplates();
      onTemplatesChanged?.();
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const handleToggleActive = async (tpl: TaskTemplateRow, nextActive: boolean) => {
    if (toggleLockRef.current.has(tpl.id)) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect to update routine templates.");
      return;
    }

    toggleLockRef.current.add(tpl.id);
    setTogglingId(tpl.id);
    setTemplates((prev) =>
      prev.map((row) =>
        row.id === tpl.id ? { ...row, is_active: nextActive } : row
      )
    );

    try {
      const { error: updateErr } = await supabase
        .from("task_templates")
        .update({ is_active: nextActive })
        .eq("id", tpl.id);

      if (updateErr) {
        setTemplates((prev) =>
          prev.map((row) =>
            row.id === tpl.id ? { ...row, is_active: tpl.is_active } : row
          )
        );
        toast.error(formatKanbanError(updateErr));
        return;
      }

      toast.success(
        nextActive
          ? `"${tpl.title}" enabled for daily routines.`
          : `"${tpl.title}" paused (archived from future loads).`
      );
      onTemplatesChanged?.();
    } finally {
      toggleLockRef.current.delete(tpl.id);
      setTogglingId(null);
    }
  };

  const staffById = new Map(staffDirectory.map((s) => [s.id, s]));

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-xs sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b border-[#E5E5E3] px-5 py-4">
          <div className="flex items-start justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="font-display flex items-center gap-2 text-xl font-semibold text-foreground">
                <Repeat className="size-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                Recurring Daily Routines
              </DialogTitle>
              <DialogDescription className="mt-1 text-xs text-muted-foreground">
                Configure checklist templates spawned by &ldquo;Load Today&rsquo;s Routines&rdquo;.
                Toggle off to archive without losing task history.
              </DialogDescription>
            </div>
            {!formOpen && (
              <Button
                type="button"
                size="sm"
                onClick={startCreate}
                disabled={!isOnline}
                className="min-h-10 shrink-0 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-[#75171A]"
              >
                <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                New Routine
              </Button>
            )}
          </div>
        </DialogHeader>

        {!isOnline && (
          <div className="flex items-center gap-2 border-b border-status-danger-border bg-status-danger-subtle px-5 py-2 text-xs font-medium text-status-danger">
            <WifiOff className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            Offline — template edits are temporarily disabled.
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {formOpen && (
            <form
              onSubmit={(e) => void handleSave(e)}
              className="mb-5 space-y-4 rounded-md border border-[#E5E5E3] bg-background p-4"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold tracking-wider text-foreground uppercase">
                  {editingId ? "Edit Routine Template" : "Add Routine Template"}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingId(null);
                  }}
                  className="h-8 px-2 text-xs text-muted-foreground"
                >
                  Cancel
                </Button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tpl-title" className="text-xs font-medium">
                  Title
                </Label>
                <Input
                  id="tpl-title"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="e.g. Opening Check: Lights, Camera & Tether"
                  maxLength={140}
                  required
                  className="h-10 rounded-md border-[#E5E5E3] bg-card text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tpl-desc" className="text-xs font-medium">
                  Checklist Notes
                </Label>
                <Textarea
                  id="tpl-desc"
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Short instructions or steps for staff..."
                  rows={2}
                  className="rounded-md border-[#E5E5E3] bg-card text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Type</Label>
                  <Select
                    value={form.taskType}
                    onValueChange={(value) =>
                      setForm((prev) => ({
                        ...prev,
                        taskType: value === "ops" ? "ops" : "daily",
                      }))
                    }
                  >
                    <SelectTrigger className="h-10 w-full rounded-md border-[#E5E5E3] bg-card text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="daily">Daily Routine</SelectItem>
                      <SelectItem value="ops">Ops Task</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Priority</Label>
                  <Select
                    value={form.priority}
                    onValueChange={(value) =>
                      setForm((prev) => ({
                        ...prev,
                        priority:
                          value === "urgent" || value === "low" ? value : "normal",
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
                  <Label htmlFor="tpl-sort" className="text-xs font-medium">
                    Sort Order
                  </Label>
                  <Input
                    id="tpl-sort"
                    type="number"
                    min={0}
                    step={1}
                    value={form.sortOrder}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, sortOrder: e.target.value }))
                    }
                    className="h-10 rounded-md border-[#E5E5E3] bg-card text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Default Assignee</Label>
                <Select
                  value={form.defaultAssigneeId}
                  onValueChange={(value) =>
                    setForm((prev) => ({ ...prev, defaultAssigneeId: value }))
                  }
                >
                  <SelectTrigger className="h-10 w-full rounded-md border-[#E5E5E3] bg-card text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned (Open to Claim)</SelectItem>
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
                            <span>{member.full_name}</span>
                          </span>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Active Weekdays</Label>
                <div className="flex flex-wrap gap-1.5">
                  {ISO_WEEKDAYS.map((day) => {
                    const active = form.daysOfWeek.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => toggleWeekday(day.value)}
                        aria-pressed={active}
                        className={cn(
                          "min-h-10 min-w-[46px] rounded-md border px-2.5 text-xs font-semibold transition-colors",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-[#E5E5E3] bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                        )}
                      >
                        {day.short}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingId(null);
                  }}
                  className="min-h-10 rounded-md border-[#E5E5E3] bg-card text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving || !isOnline}
                  className="min-h-10 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-[#75171A]"
                >
                  {saving ? (
                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : null}
                  {editingId ? "Save Changes" : "Create Routine"}
                </Button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              Loading routine templates...
            </div>
          ) : error ? (
            <div className="rounded-md border border-status-danger-border bg-status-danger-subtle p-3 text-xs text-status-danger">
              {error}
            </div>
          ) : templates.length === 0 ? (
            <div className="rounded-md border border-dashed border-[#E5E5E3] bg-background py-10 text-center">
              <p className="text-sm font-medium text-foreground">No routine templates yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Add recurring checklists for opening, closing, or weekly maintenance.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {templates.map((tpl) => {
                const assignee = tpl.default_assignee_id
                  ? staffById.get(tpl.default_assignee_id)
                  : undefined;
                const swatch = assignee
                  ? resolveStaffScheduleColor(assignee.id, assignee.schedule_color)
                  : null;

                return (
                  <div
                    key={tpl.id}
                    className={cn(
                      "flex flex-col gap-3 rounded-md border border-[#E5E5E3] bg-card p-3 sm:flex-row sm:items-center sm:justify-between",
                      !tpl.is_active && "bg-background/80 opacity-75"
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium text-foreground">
                          {tpl.title}
                        </p>
                        {tpl.priority === "urgent" && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-status-danger-subtle px-1.5 py-0.5 text-[10px] font-semibold text-status-danger uppercase">
                            <span className="size-1.5 rounded-full bg-destructive" />
                            Urgent
                          </span>
                        )}
                        <Badge
                          variant="outline"
                          className="rounded-md border-[#E5E5E3] bg-secondary px-1.5 py-0 text-[10px] font-medium text-muted-foreground uppercase"
                        >
                          {tpl.task_type}
                        </Badge>
                        {!tpl.is_active && (
                          <Badge
                            variant="outline"
                            className="rounded-md border-[#E5E5E3] bg-background px-1.5 py-0 text-[10px] font-medium text-muted-foreground uppercase"
                          >
                            Paused
                          </Badge>
                        )}
                      </div>

                      {tpl.description && (
                        <p className="line-clamp-1 text-xs text-muted-foreground">
                          {tpl.description}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span>{formatWeekdaysSummary(tpl.days_of_week)}</span>
                        <span>·</span>
                        {assignee && swatch ? (
                          <span className="inline-flex items-center gap-1 text-foreground">
                            <span
                              className="size-2 rounded-full"
                              style={{ backgroundColor: swatch.accent }}
                            />
                            {assignee.full_name}
                          </span>
                        ) : (
                          <span>Unassigned</span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3 self-end sm:self-center">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => startEdit(tpl)}
                        disabled={!isOnline}
                        className="min-h-9 rounded-md border-[#E5E5E3] bg-card px-2.5 text-xs"
                      >
                        <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                        Edit
                      </Button>

                      <div className="flex items-center gap-1.5">
                        <Switch
                          checked={tpl.is_active}
                          disabled={!isOnline || togglingId === tpl.id}
                          onCheckedChange={(checked) =>
                            void handleToggleActive(tpl, checked)
                          }
                          aria-label={`Toggle ${tpl.title} active`}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
