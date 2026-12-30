import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  computeEffectiveCredit,
  formatAttendanceRpcError,
  getAttendanceStatusMeta,
  type DailyAttendanceSummaryRow,
  type TimeLogRow,
} from "@/features/attendance/types";
import { useAuth } from "@/hooks/useAuth";
import {
  addDaysYmd,
  exportToCsv,
  formatDayCredit,
  formatHours,
  formatStudioDate,
  formatStudioShortDay,
  formatStudioTime,
  getStudioMonthRange,
  getStudioPayPeriodRange,
  getStudioToday,
  getStudioWeekRange,
} from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

type HistoryPeriodKey =
  | "this_week"
  | "prev_week"
  | "pay_period"
  | "this_month";

interface HistoryRowView {
  summary: DailyAttendanceSummaryRow;
  logs: TimeLogRow[];
  effectiveCredit: number;
}

interface AttendanceHistoryProps {
  refreshKey?: number;
}

const PERIOD_OPTIONS: readonly { key: HistoryPeriodKey; label: string }[] = [
  { key: "this_week", label: "This Week" },
  { key: "prev_week", label: "Previous Week" },
  { key: "pay_period", label: "Pay Period" },
  { key: "this_month", label: "This Month" },
];

function getPeriodRange(period: HistoryPeriodKey): {
  start: string;
  end: string;
  label: string;
} {
  const today = getStudioToday();
  if (period === "this_week") {
    const week = getStudioWeekRange(today);
    return { start: week.start, end: week.end, label: "Current Week (Mon–Sun)" };
  }
  if (period === "prev_week") {
    const week = getStudioWeekRange(addDaysYmd(today, -7));
    return { start: week.start, end: week.end, label: "Previous Week (Mon–Sun)" };
  }
  if (period === "pay_period") {
    return getStudioPayPeriodRange(today);
  }
  const month = getStudioMonthRange(today);
  return { start: month.start, end: month.end, label: "Current Month" };
}

export function AttendanceHistory({ refreshKey = 0 }: AttendanceHistoryProps) {
  const { user, profile } = useAuth();
  const [period, setPeriod] = useState<HistoryPeriodKey>("pay_period");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [summaries, setSummaries] = useState<DailyAttendanceSummaryRow[]>([]);
  const [logs, setLogs] = useState<TimeLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => getPeriodRange(period), [period]);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) return;
    let active = true;

    const load = async () => {
      const [summaryRes, logsRes] = await Promise.all([
        supabase.rpc("get_daily_attendance_summary", {
          p_start: range.start,
          p_end: range.end,
          p_user_id: userId,
        }),
        supabase
          .from("time_logs")
          .select("*")
          .eq("user_id", userId)
          .gte("work_date", range.start)
          .lte("work_date", range.end)
          .order("clock_in", { ascending: true }),
      ]);

      if (!active) return;

      if (summaryRes.error || logsRes.error) {
        const msg = formatAttendanceRpcError(summaryRes.error ?? logsRes.error);
        setError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      setError(null);
      setSummaries(summaryRes.data ?? []);
      setLogs(logsRes.data ?? []);
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [userId, range.start, range.end, refreshKey, reloadNonce]);

  const rows = useMemo<HistoryRowView[]>(() => {
    const logsByDate = new Map<string, TimeLogRow[]>();
    for (const log of logs) {
      const existing = logsByDate.get(log.work_date) ?? [];
      existing.push(log);
      logsByDate.set(log.work_date, existing);
    }

    return summaries.map((summary) => ({
      summary,
      logs: logsByDate.get(summary.work_date) ?? [],
      effectiveCredit: computeEffectiveCredit(
        Number(summary.day_credit),
        Number(summary.multiplier)
      ),
    }));
  }, [summaries, logs]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, row) => ({
        credits: acc.credits + row.effectiveCredit,
        hours: acc.hours + Number(row.summary.worked_hours),
        days: acc.days + 1,
        openCount: acc.openCount + (row.summary.has_open_log ? 1 : 0),
      }),
      { credits: 0, hours: 0, days: 0, openCount: 0 }
    );
  }, [rows]);

  const handleExportCsv = () => {
    if (rows.length === 0) {
      toast.error("No attendance records to export for this period.");
      return;
    }

    const filename = `attendance-${(profile?.full_name ?? "me").toLowerCase().replace(/\s+/g, "-")}-${range.start}-to-${range.end}.csv`;
    exportToCsv(
      filename,
      [
        "Work Date",
        "Status",
        "Punches",
        "Worked Hours",
        "Day Credit",
        "Multiplier",
        "Effective Credit",
        "Override",
        "Note",
      ],
      rows.map((row) => [
        row.summary.work_date,
        row.summary.derived_status,
        row.logs.length,
        Number(row.summary.worked_hours).toFixed(2),
        Number(row.summary.day_credit).toFixed(2),
        Number(row.summary.multiplier).toFixed(2),
        row.effectiveCredit.toFixed(2),
        row.summary.is_override ? "Yes" : "No",
        row.summary.override_note ?? "",
      ])
    );
    toast.success("Attendance CSV downloaded.");
  };

  return (
    <div className="space-y-4">
      {/* Period Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setLoading(true);
                  setPeriod(opt.key);
                }}
                className={cn(
                  "min-h-10 rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-[#E5E5E3] bg-card text-foreground hover:bg-secondary"
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatStudioDate(range.start)} – {formatStudioDate(range.end)}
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
            disabled={rows.length === 0}
            className="min-h-9 rounded-md border-[#E5E5E3] bg-card text-xs text-foreground hover:bg-secondary"
          >
            <Download className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            CSV
          </Button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="gap-1 rounded-md border border-[#E5E5E3] bg-card p-4 shadow-none">
          <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Paid Day Credits
          </span>
          <p className="text-2xl font-semibold text-foreground tabular-nums">
            {formatDayCredit(totals.credits)}
          </p>
        </Card>
        <Card className="gap-1 rounded-md border border-[#E5E5E3] bg-card p-4 shadow-none">
          <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Worked Hours
          </span>
          <p className="text-2xl font-semibold text-foreground tabular-nums">
            {formatHours(totals.hours)}
          </p>
        </Card>
        <Card className="gap-1 rounded-md border border-[#E5E5E3] bg-card p-4 shadow-none">
          <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Days Recorded
          </span>
          <p className="text-2xl font-semibold text-foreground tabular-nums">
            {totals.days}
          </p>
        </Card>
        <Card
          className={cn(
            "gap-1 rounded-md border p-4 shadow-none",
            totals.openCount > 0
              ? "border-status-warning-border bg-status-warning-subtle"
              : "border-[#E5E5E3] bg-card"
          )}
        >
          <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Open Shifts
          </span>
          <p
            className={cn(
              "text-2xl font-semibold tabular-nums",
              totals.openCount > 0 ? "text-status-warning" : "text-foreground"
            )}
          >
            {totals.openCount}
          </p>
        </Card>
      </div>

      {/* Records List */}
      <Card className="gap-0 overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-none">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            <span>Loading your attendance history...</span>
          </div>
        ) : error ? (
          <div className="p-6 text-sm text-destructive">{error}</div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-foreground">
              No attendance records for this period
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Clock in above or switch to a different date range to view past shifts and overrides.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[#E5E5E3] bg-secondary/70 hover:bg-secondary/70">
                    <TableHead className="px-4 py-3 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                      Date
                    </TableHead>
                    <TableHead className="px-4 py-3 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                      Punches (Manila Time)
                    </TableHead>
                    <TableHead className="px-4 py-3 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                      Status
                    </TableHead>
                    <TableHead className="px-4 py-3 text-right text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                      Hours
                    </TableHead>
                    <TableHead className="px-4 py-3 text-right text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                      Day Credit
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(({ summary, logs: dayLogs, effectiveCredit }) => {
                    const short = formatStudioShortDay(summary.work_date);
                    const meta = getAttendanceStatusMeta(
                      summary.derived_status,
                      summary.is_override
                    );
                    const mult = Number(summary.multiplier);
                    return (
                      <TableRow
                        key={summary.work_date}
                        className="border-b border-[#E5E5E3] align-top last:border-b-0 hover:bg-secondary/30"
                      >
                        <TableCell className="px-4 py-3 whitespace-nowrap">
                          <div className="font-medium text-foreground">
                            {short.monthDay}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {short.weekday}
                          </div>
                        </TableCell>

                        <TableCell className="px-4 py-3">
                          {dayLogs.length === 0 ? (
                            <div className="space-y-0.5 text-xs text-muted-foreground">
                              <p className="font-medium text-foreground/80">
                                No clock-ins · Admin override
                              </p>
                              {summary.override_note && (
                                <p className="max-w-md whitespace-pre-line">
                                  {summary.override_note}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              {dayLogs.map((log) => (
                                <div
                                  key={log.id}
                                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
                                >
                                  <span className="font-medium text-foreground tabular-nums">
                                    {formatStudioTime(log.clock_in)} –{" "}
                                    {log.clock_out
                                      ? formatStudioTime(log.clock_out)
                                      : "Open"}
                                  </span>
                                  {log.break_mins > 0 && (
                                    <span className="text-muted-foreground tabular-nums">
                                      ({log.break_mins}m break)
                                    </span>
                                  )}
                                  {log.edited_at && (
                                    <span className="text-muted-foreground">
                                      · Admin edited
                                    </span>
                                  )}
                                </div>
                              ))}
                              {dayLogs.length > 1 && (
                                <p className="text-[11px] text-muted-foreground tabular-nums">
                                  {dayLogs.length} punches combined →{" "}
                                  {formatDayCredit(effectiveCredit)} day credit
                                </p>
                              )}
                              {summary.is_override && summary.override_note && (
                                <p className="max-w-md text-[11px] text-muted-foreground whitespace-pre-line">
                                  Note: {summary.override_note}
                                </p>
                              )}
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="px-4 py-3 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={cn(
                                "rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase",
                                meta.badgeClass
                              )}
                            >
                              {meta.label}
                            </Badge>
                            {summary.has_open_log && (
                              <Badge
                                variant="outline"
                                className="rounded-md border-status-warning-border bg-status-warning-subtle px-2 py-0.5 text-[10px] font-semibold text-status-warning uppercase"
                              >
                                Open
                              </Badge>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="px-4 py-3 text-right font-medium text-foreground tabular-nums whitespace-nowrap">
                          {formatHours(Number(summary.worked_hours))}
                        </TableCell>

                        <TableCell className="px-4 py-3 text-right whitespace-nowrap">
                          <span className="font-semibold text-foreground tabular-nums">
                            {formatDayCredit(effectiveCredit)}
                          </span>
                          {Math.abs(mult - 1) > 0.001 && (
                            <span className="ml-1 text-[11px] text-muted-foreground tabular-nums">
                              ({formatDayCredit(Number(summary.day_credit))}×{mult.toFixed(2)})
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Card Stack */}
            <div className="divide-y divide-[#E5E5E3] md:hidden">
              {rows.map(({ summary, logs: dayLogs, effectiveCredit }) => {
                const short = formatStudioShortDay(summary.work_date);
                const meta = getAttendanceStatusMeta(
                  summary.derived_status,
                  summary.is_override
                );
                const mult = Number(summary.multiplier);
                return (
                  <div key={summary.work_date} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {short.shortDate}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {formatHours(Number(summary.worked_hours))} worked ·{" "}
                          <span className="font-medium text-foreground">
                            {formatDayCredit(effectiveCredit)} credit
                          </span>
                          {Math.abs(mult - 1) > 0.001 && ` (×${mult.toFixed(2)})`}
                        </p>
                      </div>
                      <div className="flex flex-wrap justify-end gap-1">
                        <Badge
                          variant="outline"
                          className={cn(
                            "rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase",
                            meta.badgeClass
                          )}
                        >
                          {meta.label}
                        </Badge>
                        {summary.has_open_log && (
                          <Badge
                            variant="outline"
                            className="rounded-md border-status-warning-border bg-status-warning-subtle px-2 py-0.5 text-[10px] font-semibold text-status-warning uppercase"
                          >
                            Open
                          </Badge>
                        )}
                      </div>
                    </div>

                    {dayLogs.length === 0 ? (
                      <div className="rounded-md border border-[#E5E5E3] bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                        <p className="font-medium text-foreground/80">
                          No clock-ins · Admin override
                        </p>
                        {summary.override_note && (
                          <p className="mt-0.5 whitespace-pre-line">
                            {summary.override_note}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1 rounded-md border border-[#E5E5E3] bg-secondary/40 px-3 py-2 text-xs">
                        {dayLogs.map((log) => (
                          <div key={log.id} className="flex flex-wrap items-center gap-x-2">
                            <span className="font-medium text-foreground tabular-nums">
                              {formatStudioTime(log.clock_in)} –{" "}
                              {log.clock_out ? formatStudioTime(log.clock_out) : "Open"}
                            </span>
                            {log.break_mins > 0 && (
                              <span className="text-muted-foreground tabular-nums">
                                ({log.break_mins}m break)
                              </span>
                            )}
                            {log.edited_at && (
                              <span className="text-muted-foreground">· Edited</span>
                            )}
                          </div>
                        ))}
                        {dayLogs.length > 1 && (
                          <p className="pt-0.5 text-[11px] text-muted-foreground tabular-nums">
                            {dayLogs.length} punches combined into{" "}
                            {formatDayCredit(effectiveCredit)} day credit
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
