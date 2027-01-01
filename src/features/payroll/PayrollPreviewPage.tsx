import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  SlidersHorizontal,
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
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import { getAttendanceStatusMeta } from "@/features/attendance/types";
import { AdjustmentsDialog } from "@/features/payroll/AdjustmentsDialog";
import { FinalizedRunsTab } from "@/features/payroll/FinalizedRunsTab";
import {
  formatPayrollRpcError,
  getStaffInitials,
  parsePayrollPreview,
  type PayrollPreviewData,
  type PayrollPreviewItem,
} from "@/features/payroll/types";
import {
  addDaysYmd,
  exportToCsv,
  formatCurrency,
  formatDayCredit,
  formatHours,
  formatStudioDate,
  formatStudioTime,
  getStudioMonthCutoffRange,
  getStudioToday,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

type CutoffPreset = "first_half" | "second_half" | "last_7" | "custom";

function getPresetDates(preset: Exclude<CutoffPreset, "custom">): {
  start: string;
  end: string;
} {
  const today = getStudioToday();
  if (preset === "first_half") {
    const range = getStudioMonthCutoffRange(today, "first");
    return { start: range.start, end: range.end };
  }
  if (preset === "second_half") {
    const range = getStudioMonthCutoffRange(today, "second");
    return { start: range.start, end: range.end };
  }
  return {
    start: addDaysYmd(today, -6),
    end: today,
  };
}

function getInitialPreset(): Exclude<CutoffPreset, "custom"> {
  const today = getStudioToday();
  const day = Number(today.slice(8, 10));
  return day <= 15 ? "first_half" : "second_half";
}

export function PayrollPreviewPage() {
  const isOnline = useOnlineStatus();
  const initialPreset = getInitialPreset();

  const [activeTab, setActiveTab] = useState<string>("preview");
  const [preset, setPreset] = useState<CutoffPreset>(initialPreset);
  const [periodStart, setPeriodStart] = useState<string>(
    () => getPresetDates(initialPreset).start
  );
  const [periodEnd, setPeriodEnd] = useState<string>(
    () => getPresetDates(initialPreset).end
  );
  const [reloadNonce, setReloadNonce] = useState(0);

  const [preview, setPreview] = useState<PayrollPreviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [expandedUserIds, setExpandedUserIds] = useState<Set<string>>(
    new Set()
  );
  const [adjTarget, setAdjTarget] = useState<PayrollPreviewItem | null>(null);
  const [adjOpen, setAdjOpen] = useState(false);

  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [finalizeNotes, setFinalizeNotes] = useState("");
  const [finalizing, setFinalizing] = useState(false);
  const finalizeLockRef = useRef(false);

  const [runsRefreshKey, setRunsRefreshKey] = useState(0);
  const [highlightRunId, setHighlightRunId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!periodStart || !periodEnd || periodStart > periodEnd) {
        if (!active) return;
        setError("Start date must be on or before end date.");
        setPreview(null);
        setLoading(false);
        return;
      }

      const { data, error: rpcError } = await supabase.rpc(
        "compute_payroll_preview",
        {
          p_start: periodStart,
          p_end: periodEnd,
        }
      );

      if (!active) return;

      if (rpcError) {
        const msg = formatPayrollRpcError(rpcError);
        setError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      try {
        const parsed = parsePayrollPreview(data);
        setPreview(parsed);
        setError(null);
      } catch (parseErr) {
        const msg = formatPayrollRpcError(parseErr);
        setError(msg);
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [periodStart, periodEnd, reloadNonce]);

  const applyPreset = (next: CutoffPreset) => {
    setPreset(next);
    if (next === "custom") return;
    const range = getPresetDates(next);
    if (range.start === periodStart && range.end === periodEnd) {
      setLoading(true);
      setReloadNonce((n) => n + 1);
      return;
    }
    setLoading(true);
    setError(null);
    setExpandedUserIds(new Set());
    setPeriodStart(range.start);
    setPeriodEnd(range.end);
  };

  const handleDateChange = (kind: "start" | "end", value: string) => {
    setPreset("custom");
    setLoading(true);
    setError(null);
    if (kind === "start") {
      setPeriodStart(value);
    } else {
      setPeriodEnd(value);
    }
  };

  const handleRefresh = () => {
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const totals = useMemo(() => {
    const items = preview?.items ?? [];
    return items.reduce(
      (acc, item) => ({
        basePay: acc.basePay + item.basePay,
        additions: acc.additions + item.additionsTotal,
        deductions: acc.deductions + item.deductionsTotal,
        netAdjustments:
          acc.netAdjustments + item.additionsTotal - item.deductionsTotal,
        netPay: acc.netPay + item.netEstimatedPay,
        paidDays: acc.paidDays + item.paidDaysTotal,
        staffCount: acc.staffCount + 1,
      }),
      {
        basePay: 0,
        additions: 0,
        deductions: 0,
        netAdjustments: 0,
        netPay: 0,
        paidDays: 0,
        staffCount: 0,
      }
    );
  }, [preview]);

  const hasOpenLogs = (preview?.openLogsCount ?? 0) > 0;
  const hasOverlappingRuns = (preview?.overlappingRuns.length ?? 0) > 0;
  const canFinalize =
    isOnline &&
    !loading &&
    !error &&
    preview !== null &&
    preview.items.length > 0 &&
    !hasOpenLogs &&
    !hasOverlappingRuns;

  const toggleExpand = (userId: string) => {
    setExpandedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  };

  const handleExportPreviewCsv = () => {
    if (!preview) return;
    const headers = [
      "Period Start",
      "Period End",
      "Employee",
      "Role",
      "Daily Rate (PHP)",
      "Full Days",
      "Half Days",
      "Override Days",
      "Paid Days Total",
      "Worked Hours",
      "Base Pay (PHP)",
      "Additions (PHP)",
      "Deductions (PHP)",
      "Net Estimated Pay (PHP)",
      "Has Open Log",
    ];
    const rows = preview.items.map((item) => [
      preview.periodStart,
      preview.periodEnd,
      item.fullName,
      item.role,
      item.dailyRate.toFixed(2),
      item.fullDaysCount,
      item.halfDaysCount,
      item.overrideDaysCount,
      item.paidDaysTotal.toFixed(2),
      item.totalWorkedHours.toFixed(2),
      item.basePay.toFixed(2),
      item.additionsTotal.toFixed(2),
      item.deductionsTotal.toFixed(2),
      item.netEstimatedPay.toFixed(2),
      item.hasOpenLog ? "YES" : "NO",
    ]);
    exportToCsv(
      `payroll-preview-${preview.periodStart}-to-${preview.periodEnd}.csv`,
      headers,
      rows
    );
    toast.success("Payroll preview CSV exported.");
  };

  const handleFinalizeConfirm = async () => {
    if (finalizeLockRef.current || !canFinalize) return;

    finalizeLockRef.current = true;
    setFinalizing(true);

    try {
      const { data: runId, error: rpcError } = await supabase.rpc(
        "finalize_payroll_run",
        {
          p_start: periodStart,
          p_end: periodEnd,
          p_notes: finalizeNotes.trim() || undefined,
        }
      );

      if (rpcError) {
        toast.error(formatPayrollRpcError(rpcError));
        return;
      }

      toast.success("Payroll cutoff finalized and locked.");
      setFinalizeOpen(false);
      setFinalizeNotes("");
      setHighlightRunId(runId ?? null);
      setRunsRefreshKey((k) => k + 1);
      setLoading(true);
      setReloadNonce((n) => n + 1);
      setActiveTab("finalized");
    } finally {
      finalizeLockRef.current = false;
      setFinalizing(false);
    }
  };

  const presets: { key: CutoffPreset; label: string }[] = [
    { key: "first_half", label: "1st–15th" },
    { key: "second_half", label: "16th–End" },
    { key: "last_7", label: "Last 7 Days" },
    { key: "custom", label: "Custom Range" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="COMPENSATION"
        title="Daily-Rate Payroll"
        subtitle="Preview daily-rate credits, manage effective-date adjustments, and lock immutable cutoff snapshots."
      />

      {!isOnline && (
        <div className="flex items-center gap-2.5 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" />
          <span>
            You are offline. Payroll adjustments and cutoff finalization are
            disabled until connection is restored.
          </span>
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-5">
        <div className="border-b border-[#E5E5E3]">
          <TabsList variant="line" className="gap-6">
            <TabsTrigger
              value="preview"
              className="min-h-11 px-1 pb-2.5 text-sm focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              Preview &amp; Finalize
            </TabsTrigger>
            <TabsTrigger
              value="finalized"
              className="min-h-11 px-1 pb-2.5 text-sm focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              Finalized Runs
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="preview" className="space-y-5">
          {/* Controls bar */}
          <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {presets.map((item) => {
                  const active = preset === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => applyPreset(item.key)}
                      className={cn(
                        "min-h-11 rounded-md border px-3.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-[#E5E5E3] bg-background text-foreground hover:bg-secondary"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleRefresh}
                  disabled={loading}
                  className="min-h-11 rounded-md border-[#E5E5E3] px-3.5"
                >
                  <RefreshCw
                    className={cn("size-4", loading && "animate-spin")}
                  />
                  Refresh
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleExportPreviewCsv}
                  disabled={loading || !preview || preview.items.length === 0}
                  className="min-h-11 rounded-md border-[#E5E5E3] px-3.5"
                >
                  <Download className="size-4" />
                  Export CSV
                </Button>
                <Button
                  type="button"
                  disabled={!canFinalize}
                  onClick={() => setFinalizeOpen(true)}
                  className="min-h-11 rounded-md bg-primary px-4 text-primary-foreground hover:bg-[#75171A]"
                >
                  <Lock className="size-4" />
                  Finalize Cutoff
                </Button>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 border-t border-[#E5E5E3] pt-4 sm:flex-row sm:items-end">
              <div className="grid flex-1 grid-cols-1 gap-3 sm:max-w-md sm:grid-cols-2">
                <div className="space-y-1">
                  <Label
                    htmlFor="payroll-start"
                    className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                  >
                    Start Date (Manila)
                  </Label>
                  <Input
                    id="payroll-start"
                    type="date"
                    value={periodStart}
                    onChange={(e) => handleDateChange("start", e.target.value)}
                    className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label
                    htmlFor="payroll-end"
                    className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                  >
                    End Date (Manila)
                  </Label>
                  <Input
                    id="payroll-end"
                    type="date"
                    value={periodEnd}
                    onChange={(e) => handleDateChange("end", e.target.value)}
                    className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                Cutoff window:{" "}
                <span className="font-medium text-foreground">
                  {periodStart && periodEnd
                    ? `${formatStudioDate(periodStart)} – ${formatStudioDate(periodEnd)}`
                    : "Select dates"}
                </span>
              </p>
            </div>
          </Card>

          {/* Unclosed Clock-In Blocker Banner (#DC2626) */}
          {hasOpenLogs && preview && (
            <div className="rounded-md border border-[#DC2626]/40 bg-[#FEF2F2] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#DC2626]">
                    <AlertTriangle className="size-4 shrink-0" />
                    <span>
                      Finalize Blocked: {preview.openLogsCount} Unclosed{" "}
                      {preview.openLogsCount === 1 ? "Shift" : "Shifts"} in
                      Cutoff
                    </span>
                  </div>
                  <p className="text-xs text-[#991B1B]">
                    Close every open time log inside this date range before
                    finalizing payroll.
                  </p>
                  <ul className="space-y-1.5 pt-1">
                    {preview.openLogs.map((log) => {
                      const swatch = resolveStaffScheduleColor(
                        log.userId,
                        log.scheduleColor
                      );
                      return (
                        <li
                          key={log.id}
                          className="flex flex-wrap items-center gap-2 text-xs text-foreground"
                        >
                          <span
                            className="inline-block size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: swatch.accent }}
                          />
                          <span className="font-semibold">{log.fullName}</span>
                          <span className="text-muted-foreground tabular-nums">
                            {formatStudioDate(log.workDate)} · Clocked in{" "}
                            {formatStudioTime(log.clockIn)}
                          </span>
                        </li>
                      );
                    })}
                    {preview.openLogs.length === 0 && (
                      <li className="text-xs text-[#991B1B]">
                        Open time log(s) detected. Review Attendance to close
                        them.
                      </li>
                    )}
                  </ul>
                </div>

                <Button
                  asChild
                  variant="destructive"
                  className="min-h-11 shrink-0 rounded-md bg-[#DC2626] px-4 text-white hover:bg-[#B91C1C]"
                >
                  <Link to="/attendance">Open Attendance</Link>
                </Button>
              </div>
            </div>
          )}

          {/* Overlapping Finalized Cutoff Warning */}
          {hasOverlappingRuns && preview && (
            <div className="flex flex-col gap-3 rounded-md border border-status-warning-border bg-status-warning-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-status-warning">
                  <Lock className="size-4 shrink-0" />
                  <span>Overlaps Already Finalized Payroll</span>
                </div>
                <p className="text-xs text-status-warning tabular-nums">
                  Locked run(s):{" "}
                  {preview.overlappingRuns
                    .map(
                      (r) =>
                        `${formatStudioDate(r.periodStart)} – ${formatStudioDate(r.periodEnd)}`
                    )
                    .join(", ")}
                  . Finalizing and adjustment edits are locked for this range.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const firstId = preview.overlappingRuns[0]?.id ?? null;
                  if (firstId) setHighlightRunId(firstId);
                  setActiveTab("finalized");
                }}
                className="min-h-11 shrink-0 rounded-md border-status-warning-border bg-card px-4 text-foreground hover:bg-secondary"
              >
                View Finalized Run
              </Button>
            </div>
          )}

          {error && (
            <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
              {error}
            </div>
          )}

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
              <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Total Base Pay
              </p>
              <p className="mt-1.5 text-xl font-semibold text-foreground tabular-nums">
                {formatCurrency(totals.basePay)}
              </p>
            </Card>
            <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
              <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Total Adjustments
              </p>
              <p
                className={cn(
                  "mt-1.5 text-xl font-semibold tabular-nums",
                  totals.netAdjustments > 0
                    ? "text-status-success"
                    : totals.netAdjustments < 0
                      ? "text-status-danger"
                      : "text-foreground"
                )}
              >
                {totals.netAdjustments > 0 ? "+" : ""}
                {formatCurrency(totals.netAdjustments)}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                +{formatCurrency(totals.additions)} / −
                {formatCurrency(totals.deductions)}
              </p>
            </Card>
            <Card className="rounded-md border border-primary/30 bg-card p-4 ring-0">
              <p className="text-[11px] font-semibold tracking-wider text-brand uppercase">
                Total Net Payout
              </p>
              <p className="mt-1.5 text-xl font-semibold text-foreground tabular-nums">
                {formatCurrency(totals.netPay)}
              </p>
            </Card>
            <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
              <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Total Payable Days
              </p>
              <p className="mt-1.5 text-xl font-semibold text-foreground tabular-nums">
                {formatDayCredit(totals.paidDays)}
              </p>
            </Card>
            <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
              <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Staff Count
              </p>
              <p className="mt-1.5 text-xl font-semibold text-foreground tabular-nums">
                {totals.staffCount}
              </p>
            </Card>
          </div>

          {/* Staff Payroll Table */}
          <Card className="overflow-hidden rounded-md border border-[#E5E5E3] bg-card py-0 ring-0">
            {loading ? (
              <div className="flex min-h-48 items-center justify-center p-6">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Computing cutoff preview...
                </div>
              </div>
            ) : !preview || preview.items.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-muted-foreground">
                No active staff or attendance records found for this cutoff.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-secondary/60">
                    <TableRow className="border-[#E5E5E3] hover:bg-transparent">
                      <TableHead className="w-10 px-3" />
                      <TableHead className="px-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Staff
                      </TableHead>
                      <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Daily Rate
                      </TableHead>
                      <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Payable Days
                      </TableHead>
                      <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Base Pay
                      </TableHead>
                      <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Adjustments
                      </TableHead>
                      <TableHead className="px-4 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Net Pay
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.items.map((item) => {
                      const swatch = resolveStaffScheduleColor(
                        item.userId,
                        item.scheduleColor
                      );
                      const isExpanded = expandedUserIds.has(item.userId);
                      const netAdj = item.additionsTotal - item.deductionsTotal;

                      return (
                        <Fragment key={item.userId}>
                          <TableRow className="border-[#E5E5E3]">
                            <TableCell className="px-2">
                              <button
                                type="button"
                                onClick={() => toggleExpand(item.userId)}
                                aria-label={
                                  isExpanded
                                    ? `Hide breakdown for ${item.fullName}`
                                    : `Show breakdown for ${item.fullName}`
                                }
                                className="inline-flex size-10 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="size-4" />
                                ) : (
                                  <ChevronRight className="size-4" />
                                )}
                              </button>
                            </TableCell>
                            <TableCell className="px-3">
                              <div className="flex items-center gap-2.5">
                                <span
                                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border text-xs font-semibold"
                                  style={{
                                    backgroundColor: swatch.bg,
                                    borderColor: swatch.border,
                                    color: swatch.text,
                                  }}
                                >
                                  {getStaffInitials(item.fullName)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <p className="font-medium text-foreground">
                                      {item.fullName}
                                    </p>
                                    {item.hasOpenLog && (
                                      <Badge
                                        variant="outline"
                                        className="rounded-md border-[#DC2626]/40 bg-[#FEF2F2] px-1.5 py-0 text-[10px] font-semibold text-[#DC2626] uppercase"
                                      >
                                        Open Log
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-muted-foreground capitalize">
                                    {item.role} ·{" "}
                                    <span className="tabular-nums">
                                      {formatHours(item.totalWorkedHours)}
                                    </span>
                                  </p>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              {formatCurrency(item.dailyRate)}
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              <div className="font-semibold text-foreground">
                                {formatDayCredit(item.paidDaysTotal)}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                F:{item.fullDaysCount} · H:{item.halfDaysCount}{" "}
                                · Ov:{item.overrideDaysCount}
                              </div>
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              {formatCurrency(item.basePay)}
                            </TableCell>
                            <TableCell className="px-3 text-right">
                              <div className="flex items-center justify-end gap-2.5">
                                <div className="text-right tabular-nums">
                                  <div
                                    className={cn(
                                      "font-medium",
                                      netAdj > 0
                                        ? "text-status-success"
                                        : netAdj < 0
                                          ? "text-status-danger"
                                          : "text-muted-foreground"
                                    )}
                                  >
                                    {netAdj > 0 ? "+" : ""}
                                    {formatCurrency(netAdj)}
                                  </div>
                                  {item.adjustmentsCount > 0 && (
                                    <div className="text-[10px] text-muted-foreground">
                                      {item.adjustmentsCount}{" "}
                                      {item.adjustmentsCount === 1
                                        ? "entry"
                                        : "entries"}
                                    </div>
                                  )}
                                </div>
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => {
                                    setAdjTarget(item);
                                    setAdjOpen(true);
                                  }}
                                  className="min-h-11 rounded-md border-[#E5E5E3] px-3 text-xs"
                                >
                                  <SlidersHorizontal className="size-3.5" />
                                  Manage
                                </Button>
                              </div>
                            </TableCell>
                            <TableCell className="px-4 text-right font-semibold text-foreground tabular-nums">
                              {formatCurrency(item.netEstimatedPay)}
                            </TableCell>
                          </TableRow>

                          {isExpanded && (
                            <TableRow className="border-[#E5E5E3] bg-[#F8F8F7] hover:bg-[#F8F8F7]">
                              <TableCell colSpan={7} className="px-6 py-3">
                                <p className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                                  Daily Attendance Credit Breakdown
                                </p>
                                {item.dailyBreakdown.length === 0 ? (
                                  <p className="text-xs text-muted-foreground">
                                    No time logs or active overrides recorded in
                                    this cutoff.
                                  </p>
                                ) : (
                                  <div className="overflow-x-auto rounded-md border border-[#E5E5E3] bg-card">
                                    <Table>
                                      <TableHeader className="bg-secondary/50">
                                        <TableRow className="border-[#E5E5E3] hover:bg-transparent">
                                          <TableHead className="px-3 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                            Date
                                          </TableHead>
                                          <TableHead className="px-3 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                            Status
                                          </TableHead>
                                          <TableHead className="px-3 text-right text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                            Hours
                                          </TableHead>
                                          <TableHead className="px-3 text-right text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                            Credit × Mult
                                          </TableHead>
                                          <TableHead className="px-3 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                            Notes
                                          </TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {item.dailyBreakdown.map((day) => {
                                          const meta = getAttendanceStatusMeta(
                                            day.derivedStatus,
                                            day.isOverride
                                          );
                                          const effective =
                                            day.dayCredit * day.multiplier;
                                          return (
                                            <TableRow
                                              key={day.workDate}
                                              className="border-[#E5E5E3]"
                                            >
                                              <TableCell className="px-3 text-xs tabular-nums">
                                                {formatStudioDate(day.workDate)}
                                              </TableCell>
                                              <TableCell className="px-3">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span
                                                    className={cn(
                                                      "inline-flex rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                                                      meta.badgeClass
                                                    )}
                                                  >
                                                    {meta.label}
                                                  </span>
                                                  {day.isOverride && (
                                                    <span className="text-[10px] font-medium text-muted-foreground">
                                                      Override
                                                    </span>
                                                  )}
                                                  {day.hasOpenLog && (
                                                    <span className="text-[10px] font-semibold text-[#DC2626]">
                                                      Open Shift
                                                    </span>
                                                  )}
                                                </div>
                                              </TableCell>
                                              <TableCell className="px-3 text-right text-xs tabular-nums">
                                                {formatHours(day.workedHours)}
                                              </TableCell>
                                              <TableCell className="px-3 text-right text-xs font-medium tabular-nums">
                                                {formatDayCredit(day.dayCredit)}{" "}
                                                × {formatDayCredit(day.multiplier)}{" "}
                                                = {formatDayCredit(effective)}
                                              </TableCell>
                                              <TableCell className="px-3 text-xs whitespace-normal text-muted-foreground">
                                                {day.overrideNote ?? "—"}
                                              </TableCell>
                                            </TableRow>
                                          );
                                        })}
                                      </TableBody>
                                    </Table>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="finalized">
          <FinalizedRunsTab
            refreshKey={runsRefreshKey}
            highlightRunId={highlightRunId}
          />
        </TabsContent>
      </Tabs>

      <AdjustmentsDialog
        open={adjOpen}
        onOpenChange={setAdjOpen}
        userId={adjTarget?.userId ?? null}
        fullName={adjTarget?.fullName ?? ""}
        scheduleColor={adjTarget?.scheduleColor ?? null}
        periodStart={periodStart}
        periodEnd={periodEnd}
        isPeriodFinalized={hasOverlappingRuns}
        onMutated={handleRefresh}
      />

      <Dialog open={finalizeOpen} onOpenChange={setFinalizeOpen}>
        <DialogContent className="rounded-md border border-[#E5E5E3] bg-card p-5 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-foreground">
              Finalize Payroll Cutoff?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Daily rates, attendance credits, and adjustments inside this date
              range will be frozen as an immutable snapshot and locked against
              future edits.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] p-3.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Cutoff Period</span>
              <span className="font-medium text-foreground tabular-nums">
                {formatStudioDate(periodStart)} – {formatStudioDate(periodEnd)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Staff Included</span>
              <span className="font-medium text-foreground tabular-nums">
                {totals.staffCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Base Pay</span>
              <span className="font-medium text-foreground tabular-nums">
                {formatCurrency(totals.basePay)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Net Adjustments</span>
              <span className="font-medium text-foreground tabular-nums">
                {totals.netAdjustments > 0 ? "+" : ""}
                {formatCurrency(totals.netAdjustments)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[#E5E5E3] pt-2.5">
              <span className="font-semibold text-foreground">
                Total Net Payout
              </span>
              <span className="text-base font-semibold text-brand tabular-nums">
                {formatCurrency(totals.netPay)}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="finalize-notes" className="text-xs font-medium">
              Optional Run Notes
            </Label>
            <Textarea
              id="finalize-notes"
              rows={2}
              placeholder="e.g. Paid via GCash/Bank transfer on cutoff date"
              value={finalizeNotes}
              onChange={(e) => setFinalizeNotes(e.target.value)}
              disabled={finalizing}
              className="rounded-md border-[#E5E5E3]"
            />
          </div>

          <DialogFooter className="mt-2 rounded-b-md border-[#E5E5E3] bg-secondary/40">
            <Button
              type="button"
              variant="outline"
              disabled={finalizing}
              onClick={() => setFinalizeOpen(false)}
              className="min-h-11 rounded-md border-[#E5E5E3]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={finalizing || !canFinalize}
              onClick={() => void handleFinalizeConfirm()}
              className="min-h-11 rounded-md bg-primary px-4 text-primary-foreground hover:bg-[#75171A]"
            >
              {finalizing ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Finalizing...
                </>
              ) : (
                <>
                  <Lock className="size-4" />
                  Confirm &amp; Lock
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
