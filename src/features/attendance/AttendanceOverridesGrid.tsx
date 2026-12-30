import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  AttendanceCellSheet,
  type SelectedAttendanceCell,
} from "@/features/attendance/AttendanceCellSheet";
import {
  computeEffectiveCredit,
  formatAttendanceRpcError,
  getAttendanceStatusMeta,
  type AttendanceOverrideRow,
  type DailyAttendanceSummaryRow,
  type TimeLogRow,
} from "@/features/attendance/types";
import {
  addDaysYmd,
  enumerateDatesYmd,
  exportToCsv,
  formatDayCredit,
  formatHours,
  formatStudioDate,
  formatStudioShortDay,
  formatStudioTime,
  getStudioPayPeriodRange,
  getStudioToday,
  getStudioWeekRange,
} from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

type GridPeriodKey = "this_week" | "prev_week" | "pay_period" | "custom";

interface StaffColumn {
  id: string;
  fullName: string;
}

interface AttendanceOverridesGridProps {
  refreshKey?: number;
  focusDate?: string | null;
  focusUserId?: string | null;
  onClearFocus?: () => void;
  onDataMutated?: () => void;
}

function getDefaultRange(key: Exclude<GridPeriodKey, "custom">): {
  start: string;
  end: string;
} {
  const today = getStudioToday();
  if (key === "this_week") {
    const w = getStudioWeekRange(today);
    return { start: w.start, end: w.end };
  }
  if (key === "prev_week") {
    const w = getStudioWeekRange(addDaysYmd(today, -7));
    return { start: w.start, end: w.end };
  }
  const p = getStudioPayPeriodRange(today);
  return { start: p.start, end: p.end };
}

function cellKey(userId: string, workDate: string): string {
  return `${userId}::${workDate}`;
}

export function AttendanceOverridesGrid({
  refreshKey = 0,
  focusDate = null,
  focusUserId = null,
  onClearFocus,
  onDataMutated,
}: AttendanceOverridesGridProps) {
  const [periodKey, setPeriodKey] = useState<GridPeriodKey>("this_week");
  const [rangeStart, setRangeStart] = useState<string>(
    () => getDefaultRange("this_week").start
  );
  const [rangeEnd, setRangeEnd] = useState<string>(
    () => getDefaultRange("this_week").end
  );
  const [reloadNonce, setReloadNonce] = useState(0);

  const [staffDir, setStaffDir] = useState<StaffColumn[]>([]);
  const [summaries, setSummaries] = useState<DailyAttendanceSummaryRow[]>([]);
  const [rangeLogs, setRangeLogs] = useState<TimeLogRow[]>([]);
  const [globalOpenLogs, setGlobalOpenLogs] = useState<TimeLogRow[]>([]);
  const [overrides, setOverrides] = useState<AttendanceOverrideRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCell, setSelectedCell] =
    useState<SelectedAttendanceCell | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const studioToday = getStudioToday();

  const effectiveDates = useMemo(
    () => enumerateDatesYmd(rangeStart, rangeEnd, 31),
    [rangeStart, rangeEnd]
  );

  const loadGrid = useCallback(async (start: string, end: string) => {
    if (!start || !end || start > end) {
      setError("Start date must be on or before end date.");
      setLoading(false);
      return;
    }

    const [dirRes, sumRes, logsRes, openRes, ovRes] = await Promise.all([
      supabase.rpc("get_staff_directory"),
      supabase.rpc("get_daily_attendance_summary", {
        p_start: start,
        p_end: end,
      }),
      supabase
        .from("time_logs")
        .select("*")
        .gte("work_date", start)
        .lte("work_date", end)
        .order("clock_in", { ascending: true }),
      supabase
        .from("time_logs")
        .select("*")
        .is("clock_out", null)
        .order("clock_in", { ascending: true }),
      supabase
        .from("attendance_overrides")
        .select("*")
        .eq("is_active", true)
        .gte("work_date", start)
        .lte("work_date", end),
    ]);

    if (
      dirRes.error ||
      sumRes.error ||
      logsRes.error ||
      openRes.error ||
      ovRes.error
    ) {
      const msg = formatAttendanceRpcError(
        dirRes.error ??
          sumRes.error ??
          logsRes.error ??
          openRes.error ??
          ovRes.error
      );
      setError(msg);
      toast.error(msg);
      setLoading(false);
      return;
    }

    setError(null);
    setStaffDir(
      (dirRes.data ?? []).map((row) => ({
        id: row.id,
        fullName: row.full_name,
      }))
    );
    setSummaries(sumRes.data ?? []);
    setRangeLogs(logsRes.data ?? []);
    setGlobalOpenLogs(openRes.data ?? []);
    setOverrides(ovRes.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!rangeStart || !rangeEnd || rangeStart > rangeEnd) {
        if (!active) return;
        setError("Start date must be on or before end date.");
        setLoading(false);
        return;
      }

      const [dirRes, sumRes, logsRes, openRes, ovRes] = await Promise.all([
        supabase.rpc("get_staff_directory"),
        supabase.rpc("get_daily_attendance_summary", {
          p_start: rangeStart,
          p_end: rangeEnd,
        }),
        supabase
          .from("time_logs")
          .select("*")
          .gte("work_date", rangeStart)
          .lte("work_date", rangeEnd)
          .order("clock_in", { ascending: true }),
        supabase
          .from("time_logs")
          .select("*")
          .is("clock_out", null)
          .order("clock_in", { ascending: true }),
        supabase
          .from("attendance_overrides")
          .select("*")
          .eq("is_active", true)
          .gte("work_date", rangeStart)
          .lte("work_date", rangeEnd),
      ]);

      if (!active) return;

      if (
        dirRes.error ||
        sumRes.error ||
        logsRes.error ||
        openRes.error ||
        ovRes.error
      ) {
        const msg = formatAttendanceRpcError(
          dirRes.error ??
            sumRes.error ??
            logsRes.error ??
            openRes.error ??
            ovRes.error
        );
        setError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      setError(null);
      setStaffDir(
        (dirRes.data ?? []).map((row) => ({
          id: row.id,
          fullName: row.full_name,
        }))
      );
      setSummaries(sumRes.data ?? []);
      setRangeLogs(logsRes.data ?? []);
      setGlobalOpenLogs(openRes.data ?? []);
      setOverrides(ovRes.data ?? []);
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [rangeStart, rangeEnd, refreshKey, reloadNonce]);

  const staffColumns = useMemo<StaffColumn[]>(() => {
    const map = new Map<string, StaffColumn>();
    for (const s of staffDir) {
      map.set(s.id, s);
    }
    for (const row of summaries) {
      if (!map.has(row.user_id)) {
        map.set(row.user_id, { id: row.user_id, fullName: row.full_name });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.fullName.localeCompare(b.fullName)
    );
  }, [staffDir, summaries]);

  const staffNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staffColumns) map.set(s.id, s.fullName);
    return map;
  }, [staffColumns]);

  const summaryMap = useMemo(() => {
    const map = new Map<string, DailyAttendanceSummaryRow>();
    for (const row of summaries) {
      map.set(cellKey(row.user_id, row.work_date), row);
    }
    return map;
  }, [summaries]);

  const overrideMap = useMemo(() => {
    const map = new Map<string, AttendanceOverrideRow>();
    for (const row of overrides) {
      map.set(cellKey(row.user_id, row.work_date), row);
    }
    return map;
  }, [overrides]);

  const logsMap = useMemo(() => {
    const map = new Map<string, TimeLogRow[]>();
    const seen = new Set<string>();
    for (const log of [...rangeLogs, ...globalOpenLogs]) {
      if (seen.has(log.id)) continue;
      seen.add(log.id);
      const key = cellKey(log.user_id, log.work_date);
      const list = map.get(key) ?? [];
      list.push(log);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime()
      );
    }
    return map;
  }, [rangeLogs, globalOpenLogs]);

  // Honor deep-link focus requests (e.g., from ClockCard prior-date alert)
  useEffect(() => {
    if (!focusDate || !focusUserId) return;
    const name = staffNameById.get(focusUserId) ?? "Staff Member";
    const timer = window.setTimeout(() => {
      setSelectedCell({ userId: focusUserId, fullName: name, workDate: focusDate });
      setSheetOpen(true);
      onClearFocus?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusDate, focusUserId, staffNameById, onClearFocus]);

  const totalsByStaff = useMemo(() => {
    const map = new Map<string, { credits: number; hours: number }>();
    for (const s of staffColumns) {
      map.set(s.id, { credits: 0, hours: 0 });
    }
    for (const row of summaries) {
      const current = map.get(row.user_id) ?? { credits: 0, hours: 0 };
      current.credits += computeEffectiveCredit(
        Number(row.day_credit),
        Number(row.multiplier)
      );
      current.hours += Number(row.worked_hours);
      map.set(row.user_id, current);
    }
    return map;
  }, [staffColumns, summaries]);

  const selectPreset = (preset: Exclude<GridPeriodKey, "custom">) => {
    const next = getDefaultRange(preset);
    setLoading(true);
    setPeriodKey(preset);
    setRangeStart(next.start);
    setRangeEnd(next.end);
  };

  const openCell = (userId: string, fullName: string, workDate: string) => {
    setSelectedCell({ userId, fullName, workDate });
    setSheetOpen(true);
  };

  const handleSaved = async () => {
    await loadGrid(rangeStart, rangeEnd);
    onDataMutated?.();
  };

  const handleExportCsv = () => {
    if (summaries.length === 0) {
      toast.error("No attendance records to export for this range.");
      return;
    }

    exportToCsv(
      `team-attendance-${rangeStart}-to-${rangeEnd}.csv`,
      [
        "Work Date",
        "Employee",
        "Status",
        "Punches",
        "Worked Hours",
        "Day Credit",
        "Multiplier",
        "Effective Credit",
        "Override",
        "Open Shift",
        "Note",
      ],
      summaries.map((row) => {
        const logsCount =
          logsMap.get(cellKey(row.user_id, row.work_date))?.length ?? 0;
        const effective = computeEffectiveCredit(
          Number(row.day_credit),
          Number(row.multiplier)
        );
        return [
          row.work_date,
          row.full_name,
          row.derived_status,
          logsCount,
          Number(row.worked_hours).toFixed(2),
          Number(row.day_credit).toFixed(2),
          Number(row.multiplier).toFixed(2),
          effective.toFixed(2),
          row.is_override ? "Yes" : "No",
          row.has_open_log ? "Yes" : "No",
          row.override_note ?? "",
        ];
      })
    );
    toast.success("Team attendance CSV downloaded.");
  };

  const selectedKey = selectedCell
    ? cellKey(selectedCell.userId, selectedCell.workDate)
    : null;

  return (
    <div className="space-y-4">
      {/* Global Unclosed Shifts Alert */}
      {globalOpenLogs.length > 0 && (
        <Card className="gap-2.5 rounded-md border border-status-warning-border bg-status-warning-subtle p-4 shadow-none">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-status-warning"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <p className="text-sm font-semibold text-status-warning">
                  {globalOpenLogs.length} unclosed{" "}
                  {globalOpenLogs.length === 1 ? "shift" : "shifts"} currently open
                </p>
                <p className="text-xs text-foreground/80">
                  Review prior-date open logs and enter accurate Manila clock-out times before
                  finalizing payroll.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {globalOpenLogs.map((log) => {
                  const name = staffNameById.get(log.user_id) ?? "Staff Member";
                  const isPast = log.work_date < studioToday;
                  return (
                    <button
                      key={log.id}
                      type="button"
                      onClick={() => openCell(log.user_id, name, log.work_date)}
                      className="flex min-h-10 items-center gap-2 rounded-md border border-status-warning-border bg-card px-3 py-1.5 text-left text-xs transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      <span className="font-semibold text-foreground">{name}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {formatStudioDate(log.work_date)} · {formatStudioTime(log.clock_in)}
                      </span>
                      <span
                        className={cn(
                          "font-semibold",
                          isPast ? "text-destructive" : "text-brand"
                        )}
                      >
                        Review & Close
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "this_week", label: "This Week" },
              { key: "prev_week", label: "Previous Week" },
              { key: "pay_period", label: "Pay Period" },
              { key: "custom", label: "Custom" },
            ] as const
          ).map((item) => {
            const active = periodKey === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  if (item.key === "custom") {
                    setPeriodKey("custom");
                  } else {
                    selectPreset(item.key);
                  }
                }}
                className={cn(
                  "min-h-10 rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-[#E5E5E3] bg-card text-foreground hover:bg-secondary"
                )}
              >
                {item.label}
              </button>
            );
          })}

          {periodKey === "custom" && (
            <div className="flex flex-wrap items-center gap-1.5 pl-1">
              <Input
                type="date"
                value={rangeStart}
                aria-label="Start date"
                onChange={(e) => {
                  setLoading(true);
                  setRangeStart(e.target.value);
                }}
                className="h-10 w-36 rounded-md border-[#E5E5E3] bg-card text-xs tabular-nums"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <Input
                type="date"
                value={rangeEnd}
                aria-label="End date"
                onChange={(e) => {
                  setLoading(true);
                  setRangeEnd(e.target.value);
                }}
                className="h-10 w-36 rounded-md border-[#E5E5E3] bg-card text-xs tabular-nums"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatStudioDate(rangeStart)} – {formatStudioDate(rangeEnd)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setLoading(true);
              setReloadNonce((n) => n + 1);
            }}
            className="min-h-9 rounded-md border-[#E5E5E3] bg-card text-xs text-foreground hover:bg-secondary"
          >
            <RefreshCw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            Refresh
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={summaries.length === 0}
            className="min-h-9 rounded-md border-[#E5E5E3] bg-card text-xs text-foreground hover:bg-secondary"
          >
            <Download className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            CSV
          </Button>
        </div>
      </div>

      {/* Date × Staff Matrix */}
      <Card className="gap-0 overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-none">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            <span>Loading attendance matrix...</span>
          </div>
        ) : error ? (
          <div className="p-6 text-sm text-destructive">{error}</div>
        ) : staffColumns.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-muted-foreground">
            No active staff profiles found yet. Activate staff accounts in Staff & Access.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E5E3] bg-secondary/70">
                  <th className="sticky left-0 z-10 w-36 border-r border-[#E5E5E3] bg-secondary px-3.5 py-3 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                    Date
                  </th>
                  {staffColumns.map((staff) => (
                    <th
                      key={staff.id}
                      className="min-w-[155px] border-r border-[#E5E5E3] px-3 py-3 text-[11px] font-semibold tracking-[0.06em] text-foreground uppercase last:border-r-0"
                    >
                      <div className="truncate">{staff.fullName}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {effectiveDates.map((date) => {
                  const short = formatStudioShortDay(date);
                  const isToday = date === studioToday;
                  return (
                    <tr
                      key={date}
                      className={cn(
                        "border-b border-[#E5E5E3] last:border-b-0",
                        isToday && "bg-brand-subtle/25"
                      )}
                    >
                      <td
                        className={cn(
                          "sticky left-0 z-10 border-r border-[#E5E5E3] px-3.5 py-2.5 align-top",
                          isToday ? "bg-[#FBF3F3]" : "bg-card"
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-foreground">
                            {short.monthDay}
                          </span>
                          {isToday && (
                            <span className="text-[10px] font-semibold tracking-wider text-brand uppercase">
                              Today
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {short.weekday}
                        </div>
                      </td>

                      {staffColumns.map((staff) => {
                        const key = cellKey(staff.id, date);
                        const summary = summaryMap.get(key) ?? null;
                        const dayLogs = logsMap.get(key) ?? [];
                        const effectiveCredit = summary
                          ? computeEffectiveCredit(
                              Number(summary.day_credit),
                              Number(summary.multiplier)
                            )
                          : 0;
                        const meta = summary
                          ? getAttendanceStatusMeta(
                              summary.derived_status,
                              summary.is_override
                            )
                          : null;

                        return (
                          <td
                            key={staff.id}
                            className="border-r border-[#E5E5E3] p-0 align-top last:border-r-0"
                          >
                            <button
                              type="button"
                              onClick={() => openCell(staff.id, staff.fullName, date)}
                              className="flex min-h-[68px] w-full flex-col justify-between gap-1.5 p-2.5 text-left transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
                            >
                              {!summary ? (
                                <div className="flex flex-1 items-center justify-between text-xs text-muted-foreground/70">
                                  <span>—</span>
                                  <span className="text-[10px] opacity-0 transition-opacity hover:opacity-100 sm:opacity-60">
                                    + Override
                                  </span>
                                </div>
                              ) : (
                                <>
                                  <div className="flex w-full items-baseline justify-between gap-2">
                                    <span className="text-sm font-semibold text-foreground tabular-nums">
                                      {formatDayCredit(effectiveCredit)}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground tabular-nums">
                                      {formatHours(Number(summary.worked_hours))}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1">
                                    {meta && (
                                      <Badge
                                        variant="outline"
                                        className={cn(
                                          "rounded-md px-1.5 py-0 text-[10px] font-semibold uppercase",
                                          meta.badgeClass
                                        )}
                                      >
                                        {meta.label}
                                      </Badge>
                                    )}
                                    {summary.has_open_log && (
                                      <Badge
                                        variant="outline"
                                        className="rounded-md border-status-warning-border bg-status-warning-subtle px-1.5 py-0 text-[10px] font-semibold text-status-warning uppercase"
                                      >
                                        Open
                                      </Badge>
                                    )}
                                  </div>

                                  {dayLogs.length > 1 && (
                                    <span className="text-[10px] text-muted-foreground tabular-nums">
                                      {dayLogs.length} punches
                                    </span>
                                  )}
                                  {dayLogs.length === 0 && summary.is_override && (
                                    <span className="text-[10px] text-muted-foreground">
                                      0 punches · Override
                                    </span>
                                  )}
                                </>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#E5E5E3] bg-secondary/70">
                  <td className="sticky left-0 z-10 border-r border-[#E5E5E3] bg-secondary px-3.5 py-3 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                    Period Total
                  </td>
                  {staffColumns.map((staff) => {
                    const tot = totalsByStaff.get(staff.id) ?? {
                      credits: 0,
                      hours: 0,
                    };
                    return (
                      <td
                        key={staff.id}
                        className="border-r border-[#E5E5E3] px-3 py-3 last:border-r-0"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-foreground tabular-nums">
                            {formatDayCredit(tot.credits)} d
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {formatHours(tot.hours)}
                          </span>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      <p className="text-[11px] text-muted-foreground">
        Click any cell — including empty dates with zero clock-ins — to add an attendance override
        (such as Paid Leave or Holiday) or perform audited time-log edits. Multiple punches on the
        same date automatically combine into a single daily credit.
      </p>

      <AttendanceCellSheet
        cell={selectedCell}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        summary={selectedKey ? (summaryMap.get(selectedKey) ?? null) : null}
        overrideRow={selectedKey ? (overrideMap.get(selectedKey) ?? null) : null}
        logs={selectedKey ? (logsMap.get(selectedKey) ?? []) : []}
        onSaved={handleSaved}
      />
    </div>
  );
}
