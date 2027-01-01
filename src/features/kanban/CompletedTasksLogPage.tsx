import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Eye,
  Loader2,
  RotateCcw,
  Search,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import { DailyProgressStrip } from "@/features/kanban/DailyProgressStrip";
import { TaskDialog } from "@/features/kanban/TaskDialog";
import {
  LINKED_CHILD_ORDER_SELECT,
  TASK_SELECT_WITH_ORDER,
  computeDailyProgress,
  computeSlaInfo,
  enrichTask,
  formatKanbanError,
  getStaffInitials,
  groupLinkedChildrenByParent,
  studioYmdEndIso,
  studioYmdStartIso,
  type AddonLookupItem,
  type BackdropLookupItem,
  type EnrichedTask,
  type LinkedChildOrderRel,
  type PackageLookupItem,
  type TaskRow,
  type TaskWithOrder,
  type TypeFilter,
} from "@/features/kanban/types";
import { useAuth } from "@/hooks/useAuth";
import {
  addDaysYmd,
  exportToCsv,
  formatStudioDateTime,
  getStudioMonthRange,
  getStudioToday,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase, type StaffDirectoryEntry } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;

type DatePreset = "today" | "last7" | "month" | "custom";

export function CompletedTasksLogPage() {
  const { isAdmin } = useAuth();
  const isOnline = useOnlineStatus();
  const studioToday = getStudioToday();
  const monthRange = getStudioMonthRange(studioToday);

  const [datePreset, setDatePreset] = useState<DatePreset>("last7");
  const [startDate, setStartDate] = useState<string>(addDaysYmd(studioToday, -6));
  const [endDate, setEndDate] = useState<string>(studioToday);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [staffFilter, setStaffFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(0);

  const [rows, setRows] = useState<TaskWithOrder[]>([]);
  const [linkedChildren, setLinkedChildren] = useState<LinkedChildOrderRel[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [progressTasks, setProgressTasks] = useState<TaskRow[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<StaffDirectoryEntry[]>([]);
  const [packages, setPackages] = useState<PackageLookupItem[]>([]);
  const [addons, setAddons] = useState<AddonLookupItem[]>([]);
  const [backdrops, setBackdrops] = useState<BackdropLookupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [selectedTask, setSelectedTask] = useState<EnrichedTask | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [reopenTarget, setReopenTarget] = useState<EnrichedTask | null>(null);
  const [reopening, setReopening] = useState(false);

  const catalogLoadedRef = useRef(false);
  const reopenLockRef = useRef(false);

  const packageMap = useMemo(
    () => new Map(packages.map((p) => [p.id, p])),
    [packages]
  );
  const addonMap = useMemo(
    () => new Map(addons.map((a) => [a.id, a])),
    [addons]
  );
  const backdropById = useMemo(
    () => new Map(backdrops.map((b) => [b.id, b])),
    [backdrops]
  );
  const backdropByName = useMemo(
    () => new Map(backdrops.map((b) => [b.name.trim().toLowerCase(), b])),
    [backdrops]
  );
  const linkedChildrenByParentId = useMemo(
    () => groupLinkedChildrenByParent(linkedChildren),
    [linkedChildren]
  );
  const staffById = useMemo(
    () => new Map(staffDirectory.map((s) => [s.id, s])),
    [staffDirectory]
  );

  const applyPreset = (preset: DatePreset) => {
    setDatePreset(preset);
    setPage(0);
    if (preset === "today") {
      setStartDate(studioToday);
      setEndDate(studioToday);
    } else if (preset === "last7") {
      setStartDate(addDaysYmd(studioToday, -6));
      setEndDate(studioToday);
    } else if (preset === "month") {
      setStartDate(monthRange.start);
      setEndDate(monthRange.end);
    }
  };

  const loadData = useCallback(async () => {
    const today = getStudioToday();
    setLoading(true);
    setError(null);

    try {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;

      let query = supabase
        .from("tasks")
        .select(TASK_SELECT_WITH_ORDER, { count: "exact" })
        .eq("is_archived", false)
        .eq("status", "done")
        .not("completed_at", "is", null)
        .gte("completed_at", studioYmdStartIso(startDate))
        .lte("completed_at", studioYmdEndIso(endDate))
        .order("completed_at", { ascending: false })
        .range(from, to);

      if (typeFilter === "daily_ops") {
        query = query.in("task_type", ["daily", "ops"]);
      } else if (typeFilter === "shoot") {
        query = query.eq("task_type", "shoot");
      }

      if (staffFilter !== "all") {
        query = query.or(`completed_by.eq.${staffFilter},and(completed_by.is.null,assignee_id.eq.${staffFilter})`);
      }

      const trimmedSearch = searchQuery.trim();
      if (trimmedSearch) {
        const escaped = trimmedSearch.replace(/[,()]/g, " ");
        query = query.ilike("title", `%${escaped}%`);
      }

      const progressPromise = supabase
        .from("tasks")
        .select("*")
        .eq("is_archived", false)
        .or(`scheduled_date.eq.${today},completed_at.gte.${studioYmdStartIso(today)}`);

      const staffPromise = supabase.rpc("get_staff_directory");

      if (!catalogLoadedRef.current) {
        const [logRes, progRes, staffRes, pkgRes, addonRes, bdRes] =
          await Promise.all([
            query,
            progressPromise,
            staffPromise,
            supabase
              .from("packages")
              .select(
                "id, name, duration_mins, included_strips, included_polaroids, included_postcards, perks_summary"
              ),
            supabase
              .from("addons")
              .select("id, name, category, requires_editing"),
            supabase.from("backdrops").select("id, name, hex_color"),
          ]);

        const firstErr =
          logRes.error ??
          progRes.error ??
          staffRes.error ??
          pkgRes.error ??
          addonRes.error ??
          bdRes.error;

        if (firstErr) {
          setError(formatKanbanError(firstErr));
          return;
        }

        const loadedRows = (logRes.data ?? []) as unknown as TaskWithOrder[];
        const parentIds = Array.from(
          new Set(
            loadedRows
              .map((r) => r.order_id)
              .filter((id): id is string => typeof id === "string" && id.length > 0)
          )
        );
        const childRes =
          parentIds.length > 0
            ? await supabase
                .from("orders")
                .select(LINKED_CHILD_ORDER_SELECT)
                .in("parent_order_id", parentIds)
                .neq("payment_status", "voided")
                .order("created_at", { ascending: true })
            : { data: [] };

        setRows(loadedRows);
        setLinkedChildren((childRes.data ?? []) as unknown as LinkedChildOrderRel[]);
        setTotalCount(logRes.count ?? 0);
        setProgressTasks(progRes.data ?? []);
        setStaffDirectory(staffRes.data ?? []);
        setPackages(pkgRes.data ?? []);
        setAddons(addonRes.data ?? []);
        setBackdrops(bdRes.data ?? []);
        catalogLoadedRef.current = true;
        setNowMs(Date.now());
        return;
      }

      const [logRes, progRes, staffRes] = await Promise.all([
        query,
        progressPromise,
        staffPromise,
      ]);

      const firstErr = logRes.error ?? progRes.error ?? staffRes.error;
      if (firstErr) {
        setError(formatKanbanError(firstErr));
        return;
      }

      const loadedRows = (logRes.data ?? []) as unknown as TaskWithOrder[];
      const parentIds = Array.from(
        new Set(
          loadedRows
            .map((r) => r.order_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0)
        )
      );
      const childRes =
        parentIds.length > 0
          ? await supabase
              .from("orders")
              .select(LINKED_CHILD_ORDER_SELECT)
              .in("parent_order_id", parentIds)
              .neq("payment_status", "voided")
              .order("created_at", { ascending: true })
          : { data: [] };

      setRows(loadedRows);
      setLinkedChildren((childRes.data ?? []) as unknown as LinkedChildOrderRel[]);
      setTotalCount(logRes.count ?? 0);
      setProgressTasks(progRes.data ?? []);
      setStaffDirectory(staffRes.data ?? []);
      setNowMs(Date.now());
    } catch (err) {
      setError(formatKanbanError(err));
    } finally {
      setLoading(false);
    }
  }, [page, startDate, endDate, typeFilter, staffFilter, searchQuery]);

  useEffect(() => {
    let active = true;
    const today = getStudioToday();

    const run = async () => {
      try {
        const from = page * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;

        let query = supabase
          .from("tasks")
          .select(TASK_SELECT_WITH_ORDER, { count: "exact" })
          .eq("is_archived", false)
          .eq("status", "done")
          .not("completed_at", "is", null)
          .gte("completed_at", studioYmdStartIso(startDate))
          .lte("completed_at", studioYmdEndIso(endDate))
          .order("completed_at", { ascending: false })
          .range(from, to);

        if (typeFilter === "daily_ops") {
          query = query.in("task_type", ["daily", "ops"]);
        } else if (typeFilter === "shoot") {
          query = query.eq("task_type", "shoot");
        }

        if (staffFilter !== "all") {
          query = query.or(
            `completed_by.eq.${staffFilter},and(completed_by.is.null,assignee_id.eq.${staffFilter})`
          );
        }

        const trimmedSearch = searchQuery.trim();
        if (trimmedSearch) {
          const escaped = trimmedSearch.replace(/[,()]/g, " ");
          query = query.ilike("title", `%${escaped}%`);
        }

        const progressPromise = supabase
          .from("tasks")
          .select("*")
          .eq("is_archived", false)
          .or(`scheduled_date.eq.${today},completed_at.gte.${studioYmdStartIso(today)}`);

        const staffPromise = supabase.rpc("get_staff_directory");

        if (!catalogLoadedRef.current) {
          const [logRes, progRes, staffRes, pkgRes, addonRes, bdRes] =
            await Promise.all([
              query,
              progressPromise,
              staffPromise,
              supabase
                .from("packages")
                .select(
                  "id, name, duration_mins, included_strips, included_polaroids, included_postcards, perks_summary"
                ),
              supabase
                .from("addons")
                .select("id, name, category, requires_editing"),
              supabase.from("backdrops").select("id, name, hex_color"),
            ]);

          if (!active) return;

          const firstErr =
            logRes.error ??
            progRes.error ??
            staffRes.error ??
            pkgRes.error ??
            addonRes.error ??
            bdRes.error;

          if (firstErr) {
            setError(formatKanbanError(firstErr));
            return;
          }

          const loadedRows = (logRes.data ?? []) as unknown as TaskWithOrder[];
          const parentIds = Array.from(
            new Set(
              loadedRows
                .map((r) => r.order_id)
                .filter((id): id is string => typeof id === "string" && id.length > 0)
            )
          );
          const childRes =
            parentIds.length > 0
              ? await supabase
                  .from("orders")
                  .select(LINKED_CHILD_ORDER_SELECT)
                  .in("parent_order_id", parentIds)
                  .neq("payment_status", "voided")
                  .order("created_at", { ascending: true })
              : { data: [] };

          if (!active) return;

          setRows(loadedRows);
          setLinkedChildren((childRes.data ?? []) as unknown as LinkedChildOrderRel[]);
          setTotalCount(logRes.count ?? 0);
          setProgressTasks(progRes.data ?? []);
          setStaffDirectory(staffRes.data ?? []);
          setPackages(pkgRes.data ?? []);
          setAddons(addonRes.data ?? []);
          setBackdrops(bdRes.data ?? []);
          catalogLoadedRef.current = true;
          setError(null);
          setNowMs(Date.now());
          return;
        }

        const [logRes, progRes, staffRes] = await Promise.all([
          query,
          progressPromise,
          staffPromise,
        ]);

        if (!active) return;

        const firstErr = logRes.error ?? progRes.error ?? staffRes.error;
        if (firstErr) {
          setError(formatKanbanError(firstErr));
          return;
        }

        const loadedRows = (logRes.data ?? []) as unknown as TaskWithOrder[];
        const parentIds = Array.from(
          new Set(
            loadedRows
              .map((r) => r.order_id)
              .filter((id): id is string => typeof id === "string" && id.length > 0)
          )
        );
        const childRes =
          parentIds.length > 0
            ? await supabase
                .from("orders")
                .select(LINKED_CHILD_ORDER_SELECT)
                .in("parent_order_id", parentIds)
                .neq("payment_status", "voided")
                .order("created_at", { ascending: true })
            : { data: [] };

        if (!active) return;

        setRows(loadedRows);
        setLinkedChildren((childRes.data ?? []) as unknown as LinkedChildOrderRel[]);
        setTotalCount(logRes.count ?? 0);
        setProgressTasks(progRes.data ?? []);
        setStaffDirectory(staffRes.data ?? []);
        setError(null);
        setNowMs(Date.now());
      } catch (err) {
        if (!active) return;
        setError(formatKanbanError(err));
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void run();

    return () => {
      active = false;
    };
  }, [page, startDate, endDate, typeFilter, staffFilter, searchQuery]);

  const enrichedRows = useMemo(
    () =>
      rows.map((row) =>
        enrichTask(
          row,
          packageMap,
          addonMap,
          backdropById,
          backdropByName,
          linkedChildrenByParentId
        )
      ),
    [rows, packageMap, addonMap, backdropById, backdropByName, linkedChildrenByParentId]
  );

  const dailyProgress = useMemo(
    () => computeDailyProgress(progressTasks, studioToday, staffDirectory),
    [progressTasks, studioToday, staffDirectory]
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(totalCount, (page + 1) * PAGE_SIZE);

  const handleReopenConfirm = async () => {
    if (!reopenTarget || !isAdmin || reopenLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before reopening tasks.");
      return;
    }

    reopenLockRef.current = true;
    setReopening(true);
    try {
      const { error: rpcErr } = await supabase.rpc("move_task_status", {
        p_task_id: reopenTarget.id,
        p_status: "ready_review",
      });

      if (rpcErr) {
        toast.error(formatKanbanError(rpcErr));
        return;
      }

      toast.success("Task reopened to Ready / Review.");
      setReopenTarget(null);
      await loadData();
    } finally {
      reopenLockRef.current = false;
      setReopening(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Title / Order",
      "Type",
      "Shoot Stage",
      "Scheduled Date",
      "Completed By",
      "Completed At (Manila)",
      "SLA Status",
      "Notes",
    ];

    const csvRows = enrichedRows.map((task) => {
      const ownerId = task.completed_by ?? task.assignee_id;
      const ownerName = ownerId ? (staffById.get(ownerId)?.full_name ?? "") : "";
      const sla =
        task.task_type === "shoot"
          ? computeSlaInfo(task.due_at, nowMs, task.completed_at)
          : null;
      return [
        task.shootMeta ? `${task.shootMeta.orderNo} — ${task.shootMeta.customerName}` : task.title,
        task.task_type,
        task.shoot_stage ?? "",
        task.scheduled_date,
        ownerName,
        task.completed_at ? formatStudioDateTime(task.completed_at) : "",
        sla && sla.state !== "none" ? sla.label : "",
        task.description ?? "",
      ];
    });

    exportToCsv(`24-studios-completed-tasks-${studioToday}.csv`, headers, csvRows);
    toast.success(`Exported ${enrichedRows.length} completed tasks.`);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        kicker="WORKFLOW · COMPLETED LOG"
        title="Completed Tasks"
        subtitle="Audit trail of finished studio routines, ops work, and delivered shoots."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="min-h-10 rounded-md border-[#E5E5E3] bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
            >
              <Link to="/kanban">
                <Columns3 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                Active Board
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={enrichedRows.length === 0}
              className="min-h-10 rounded-md border-[#E5E5E3] bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
            >
              <Download className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              Export CSV
            </Button>
          </div>
        }
      />

      {!isOnline && (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-2.5 text-xs font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          Offline — log updates and reopen actions are paused.
        </div>
      )}

      <DailyProgressStrip
        progress={dailyProgress}
        studioToday={studioToday}
        loading={loading && progressTasks.length === 0}
      />

      {/* Filter Bar */}
      <Card className="gap-3 rounded-md border border-[#E5E5E3] bg-card p-3 shadow-none">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { value: "today", label: "Today" },
                { value: "last7", label: "Last 7 Days" },
                { value: "month", label: "This Month" },
                { value: "custom", label: "Custom" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => applyPreset(opt.value)}
                aria-pressed={datePreset === opt.value}
                className={cn(
                  "min-h-9 rounded-md border px-2.5 text-xs font-medium transition-colors",
                  datePreset === opt.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-[#E5E5E3] bg-background text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}

            {datePreset === "custom" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setPage(0);
                  }}
                  aria-label="Start date"
                  className="h-9 w-[140px] rounded-md border-[#E5E5E3] bg-background text-xs tabular-nums"
                />
                <span className="text-xs text-muted-foreground">to</span>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setPage(0);
                  }}
                  aria-label="End date"
                  className="h-9 w-[140px] rounded-md border-[#E5E5E3] bg-background text-xs tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={typeFilter}
              onValueChange={(value) => {
                setTypeFilter(
                  value === "daily_ops" || value === "shoot" ? value : "all"
                );
                setPage(0);
              }}
            >
              <SelectTrigger className="h-9 w-[140px] rounded-md border-[#E5E5E3] bg-background text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="daily_ops">Daily & Ops</SelectItem>
                <SelectItem value="shoot">Shoots Only</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={staffFilter}
              onValueChange={(value) => {
                setStaffFilter(value);
                setPage(0);
              }}
            >
              <SelectTrigger className="h-9 w-[160px] rounded-md border-[#E5E5E3] bg-background text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Staff</SelectItem>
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

            <div className="relative min-w-[180px] flex-1 sm:flex-initial">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(0);
                }}
                placeholder="Search title or ORD-..."
                className="h-9 rounded-md border-[#E5E5E3] bg-background pl-8 text-xs"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Results */}
      {loading ? (
        <Card className="flex items-center justify-center gap-2 rounded-md border border-[#E5E5E3] bg-card py-16 text-sm text-muted-foreground shadow-none">
          <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          Loading completed tasks...
        </Card>
      ) : error ? (
        <Card className="rounded-md border border-status-danger-border bg-status-danger-subtle p-4 text-sm text-status-danger shadow-none">
          {error}
        </Card>
      ) : enrichedRows.length === 0 ? (
        <Card className="rounded-md border border-dashed border-[#E5E5E3] bg-card py-14 text-center shadow-none">
          <p className="text-sm font-medium text-foreground">
            No completed tasks found
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try expanding the date range or clearing filters.
          </p>
        </Card>
      ) : (
        <>
          {/* Desktop Table */}
          <Card className="hidden overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-none md:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-secondary/60 hover:bg-secondary/60">
                  <TableHead className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Task / Order
                  </TableHead>
                  <TableHead className="w-[110px] text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Type
                  </TableHead>
                  <TableHead className="w-[180px] text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Completed By
                  </TableHead>
                  <TableHead className="w-[180px] text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Completed At
                  </TableHead>
                  <TableHead className="w-[120px] text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Shoot SLA
                  </TableHead>
                  <TableHead className="w-[140px] text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {enrichedRows.map((task) => {
                  const ownerId = task.completed_by ?? task.assignee_id;
                  const owner = ownerId ? (staffById.get(ownerId) ?? null) : null;
                  const swatch = owner
                    ? resolveStaffScheduleColor(owner.id, owner.schedule_color)
                    : null;
                  const sla =
                    task.task_type === "shoot"
                      ? computeSlaInfo(task.due_at, nowMs, task.completed_at)
                      : null;

                  return (
                    <TableRow key={task.id} className="hover:bg-background/70">
                      <TableCell className="max-w-[360px]">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTask(task);
                            setDetailOpen(true);
                          }}
                          className="w-full text-left"
                        >
                          {task.shootMeta ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="rounded border border-[#E5E5E3] bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums">
                                  {task.shootMeta.orderNo}
                                </span>
                                <span className="truncate text-sm font-medium text-foreground">
                                  {task.shootMeta.customerName}
                                </span>
                              </div>
                              {task.shootMeta.packageName && (
                                <p className="truncate text-xs text-muted-foreground">
                                  {task.shootMeta.packageName}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div>
                              <p className="truncate text-sm font-medium text-foreground">
                                {task.title}
                              </p>
                              {task.description && (
                                <p className="truncate text-xs text-muted-foreground">
                                  {task.description}
                                </p>
                              )}
                            </div>
                          )}
                        </button>
                      </TableCell>

                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn(
                            "rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                            task.task_type === "shoot"
                              ? "border-brand-border bg-brand-subtle text-brand"
                              : "border-[#E5E5E3] bg-background text-muted-foreground"
                          )}
                        >
                          {task.task_type}
                        </Badge>
                      </TableCell>

                      <TableCell>
                        {owner && swatch ? (
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold"
                              style={{
                                backgroundColor: swatch.bg,
                                borderColor: swatch.border,
                                color: swatch.text,
                              }}
                            >
                              {getStaffInitials(owner.full_name)}
                            </span>
                            <span className="truncate text-xs font-medium text-foreground">
                              {owner.full_name}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>

                      <TableCell className="text-xs text-foreground tabular-nums">
                        {task.completed_at
                          ? formatStudioDateTime(task.completed_at)
                          : "—"}
                      </TableCell>

                      <TableCell>
                        {sla && sla.state === "met" ? (
                          <Badge
                            variant="outline"
                            className="rounded-md border-status-success-border bg-status-success-subtle px-1.5 py-0.5 text-[10px] font-semibold text-status-success"
                          >
                            {sla.label}
                          </Badge>
                        ) : sla && sla.state === "late" ? (
                          <Badge
                            variant="outline"
                            className="rounded-md border-status-danger-border bg-status-danger-subtle px-1.5 py-0.5 text-[10px] font-semibold text-status-danger"
                          >
                            {sla.label}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>

                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setSelectedTask(task);
                              setDetailOpen(true);
                            }}
                            className="h-8 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
                          >
                            <Eye className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                            View
                          </Button>

                          {isAdmin && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={!isOnline}
                              onClick={() => setReopenTarget(task)}
                              className="h-8 rounded-md border-[#E5E5E3] px-2 text-xs"
                            >
                              <RotateCcw className="size-3" strokeWidth={1.75} aria-hidden="true" />
                              Reopen
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>

          {/* Mobile Stacked Cards */}
          <div className="space-y-2.5 md:hidden">
            {enrichedRows.map((task) => {
              const ownerId = task.completed_by ?? task.assignee_id;
              const owner = ownerId ? (staffById.get(ownerId) ?? null) : null;
              const swatch = owner
                ? resolveStaffScheduleColor(owner.id, owner.schedule_color)
                : null;
              const sla =
                task.task_type === "shoot"
                  ? computeSlaInfo(task.due_at, nowMs, task.completed_at)
                  : null;

              return (
                <Card
                  key={task.id}
                  className={cn(
                    "gap-2.5 rounded-md border border-[#E5E5E3] bg-card p-3.5 shadow-none",
                    task.task_type === "shoot" && "border-l-[3px] border-l-primary"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {task.shootMeta ? (
                        <span className="rounded border border-[#E5E5E3] bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums">
                          {task.shootMeta.orderNo}
                        </span>
                      ) : null}
                      <Badge
                        variant="outline"
                        className="rounded-md border-[#E5E5E3] bg-background px-1.5 py-0 text-[10px] font-semibold uppercase"
                      >
                        {task.task_type}
                      </Badge>
                    </div>

                    {sla && sla.state === "met" && (
                      <Badge
                        variant="outline"
                        className="rounded-md border-status-success-border bg-status-success-subtle px-1.5 py-0 text-[10px] font-semibold text-status-success"
                      >
                        {sla.label}
                      </Badge>
                    )}
                    {sla && sla.state === "late" && (
                      <Badge
                        variant="outline"
                        className="rounded-md border-status-danger-border bg-status-danger-subtle px-1.5 py-0 text-[10px] font-semibold text-status-danger"
                      >
                        {sla.label}
                      </Badge>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-foreground">
                    {task.shootMeta ? task.shootMeta.customerName : task.title}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    {owner && swatch ? (
                      <span className="inline-flex items-center gap-1.5 text-foreground">
                        <span
                          className="size-2 rounded-full"
                          style={{ backgroundColor: swatch.accent }}
                        />
                        {owner.full_name}
                      </span>
                    ) : (
                      <span>—</span>
                    )}
                    <span className="tabular-nums">
                      {task.completed_at
                        ? formatStudioDateTime(task.completed_at)
                        : "—"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 border-t border-[#E5E5E3] pt-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setSelectedTask(task);
                        setDetailOpen(true);
                      }}
                      className="min-h-11 flex-1 rounded-md border-[#E5E5E3] bg-background text-xs font-semibold"
                    >
                      View Details
                    </Button>
                    {isAdmin && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!isOnline}
                        onClick={() => setReopenTarget(task)}
                        className="min-h-11 flex-1 rounded-md border-[#E5E5E3] bg-card text-xs font-semibold"
                      >
                        <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                        Reopen
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col items-center justify-between gap-2 rounded-md border border-[#E5E5E3] bg-card px-4 py-2.5 text-xs text-muted-foreground sm:flex-row">
            <span className="tabular-nums">
              Showing {rangeStart}–{rangeEnd} of {totalCount}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="min-h-9 rounded-md border-[#E5E5E3] px-2.5 text-xs"
              >
                <ChevronLeft className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                Previous
              </Button>
              <span className="px-1 font-medium text-foreground tabular-nums">
                Page {page + 1} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-9 rounded-md border-[#E5E5E3] px-2.5 text-xs"
              >
                Next
                <ChevronRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Reopen Confirmation Dialog */}
      <Dialog
        open={reopenTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReopenTarget(null);
        }}
      >
        <DialogContent className="rounded-md border border-[#E5E5E3] bg-card shadow-xs sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-semibold text-foreground">
              Reopen Completed Task?
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {reopenTarget
                ? `"${reopenTarget.title}" will move back to Ready / Review on the active Kanban board.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={reopening}
              onClick={() => setReopenTarget(null)}
              className="min-h-10 rounded-md border-[#E5E5E3] bg-card text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={reopening || !isOnline}
              onClick={() => void handleReopenConfirm()}
              className="min-h-10 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-[#75171A]"
            >
              {reopening && (
                <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              )}
              Reopen Task
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TaskDialog
        open={detailOpen}
        onOpenChange={setDetailOpen}
        task={selectedTask}
        staffDirectory={staffDirectory}
        isAdmin={isAdmin}
        isOnline={isOnline}
        nowMs={nowMs}
        onSaved={loadData}
      />
    </div>
  );
}
