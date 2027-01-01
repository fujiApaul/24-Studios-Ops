import { Fragment, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileCheck2,
  Loader2,
  Lock,
} from "lucide-react";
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
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  formatPayrollRpcError,
  getAdjustmentTypeMeta,
  getStaffInitials,
  isAdditionType,
  type PayrollAdjustmentRow,
  type PayrollRunItemRow,
  type PayrollRunRow,
} from "@/features/payroll/types";
import {
  exportToCsv,
  formatCurrency,
  formatDayCredit,
  formatHours,
  formatStudioDate,
  formatStudioDateTime,
} from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface ProfileMeta {
  id: string;
  fullName: string;
  role: string;
  scheduleColor: string | null;
}

interface FinalizedRunsTabProps {
  refreshKey: number;
  highlightRunId: string | null;
}

export function FinalizedRunsTab({
  refreshKey,
  highlightRunId,
}: FinalizedRunsTabProps) {
  const [runs, setRuns] = useState<PayrollRunRow[]>([]);
  const [itemsByRunId, setItemsByRunId] = useState<
    Map<string, PayrollRunItemRow[]>
  >(new Map());
  const [profilesById, setProfilesById] = useState<Map<string, ProfileMeta>>(
    new Map()
  );
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedAdjustments, setSelectedAdjustments] = useState<
    PayrollAdjustmentRow[]
  >([]);
  const [expandedUserIds, setExpandedUserIds] = useState<Set<string>>(
    new Set()
  );
  const [loading, setLoading] = useState(true);
  const [adjLoading, setAdjLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const [runsRes, itemsRes, profilesRes] = await Promise.all([
        supabase
          .from("payroll_runs")
          .select("*")
          .eq("status", "finalized")
          .order("period_start", { ascending: false }),
        supabase.from("payroll_run_items").select("*"),
        supabase
          .from("profiles")
          .select("id, full_name, role, schedule_color"),
      ]);

      if (!active) return;

      if (runsRes.error || itemsRes.error || profilesRes.error) {
        const msg = formatPayrollRpcError(
          runsRes.error ?? itemsRes.error ?? profilesRes.error
        );
        setError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      const loadedRuns = runsRes.data ?? [];
      const itemMap = new Map<string, PayrollRunItemRow[]>();
      for (const item of itemsRes.data ?? []) {
        const bucket = itemMap.get(item.run_id) ?? [];
        bucket.push(item);
        itemMap.set(item.run_id, bucket);
      }

      const profileMap = new Map<string, ProfileMeta>();
      for (const p of profilesRes.data ?? []) {
        profileMap.set(p.id, {
          id: p.id,
          fullName: p.full_name,
          role: p.role,
          scheduleColor: p.schedule_color,
        });
      }

      setError(null);
      setRuns(loadedRuns);
      setItemsByRunId(itemMap);
      setProfilesById(profileMap);
      setSelectedRunId((prev) => {
        if (highlightRunId && loadedRuns.some((r) => r.id === highlightRunId)) {
          return highlightRunId;
        }
        if (prev && loadedRuns.some((r) => r.id === prev)) {
          return prev;
        }
        return loadedRuns[0]?.id ?? null;
      });
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [refreshKey, highlightRunId]);

  const selectedRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) ?? null,
    [runs, selectedRunId]
  );

  useEffect(() => {
    if (!selectedRun) return;
    let active = true;

    const loadAdj = async () => {
      const { data, error: adjError } = await supabase
        .from("payroll_adjustments")
        .select("*")
        .eq("is_active", true)
        .gte("effective_date", selectedRun.period_start)
        .lte("effective_date", selectedRun.period_end)
        .order("effective_date", { ascending: true });

      if (!active) return;
      if (adjError) {
        toast.error(formatPayrollRpcError(adjError));
        setAdjLoading(false);
        return;
      }
      setSelectedAdjustments(data ?? []);
      setAdjLoading(false);
    };

    void loadAdj();

    return () => {
      active = false;
    };
  }, [selectedRun]);

  const selectedItems = useMemo(() => {
    if (!selectedRun) return [];
    const list = [...(itemsByRunId.get(selectedRun.id) ?? [])];
    list.sort((a, b) => {
      const nameA = profilesById.get(a.user_id)?.fullName ?? "";
      const nameB = profilesById.get(b.user_id)?.fullName ?? "";
      return nameA.localeCompare(nameB);
    });
    return list;
  }, [selectedRun, itemsByRunId, profilesById]);

  const adjustmentsByUser = useMemo(() => {
    const map = new Map<string, PayrollAdjustmentRow[]>();
    for (const adj of selectedAdjustments) {
      const list = map.get(adj.user_id) ?? [];
      list.push(adj);
      map.set(adj.user_id, list);
    }
    return map;
  }, [selectedAdjustments]);

  const runTotals = useMemo(() => {
    return selectedItems.reduce(
      (acc, item) => ({
        basePay: acc.basePay + Number(item.base_pay),
        additions: acc.additions + Number(item.additions_total),
        deductions: acc.deductions + Number(item.deductions_total),
        netPay: acc.netPay + Number(item.net_estimated_pay),
        paidDays: acc.paidDays + Number(item.paid_days_total),
      }),
      { basePay: 0, additions: 0, deductions: 0, netPay: 0, paidDays: 0 }
    );
  }, [selectedItems]);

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

  const handleSelectRun = (runId: string) => {
    if (runId === selectedRunId) return;
    setAdjLoading(true);
    setSelectedAdjustments([]);
    setExpandedUserIds(new Set());
    setSelectedRunId(runId);
  };

  const handleExportCsv = () => {
    if (!selectedRun) return;
    const headers = [
      "Period Start",
      "Period End",
      "Employee",
      "Role",
      "Daily Rate Snapshot (PHP)",
      "Full Days",
      "Half Days",
      "Override Days",
      "Paid Days Total",
      "Worked Hours",
      "Base Pay (PHP)",
      "Additions (PHP)",
      "Deductions (PHP)",
      "Net Estimated Pay (PHP)",
    ];

    const csvRows = selectedItems.map((item) => {
      const profile = profilesById.get(item.user_id);
      return [
        selectedRun.period_start,
        selectedRun.period_end,
        profile?.fullName ?? item.user_id,
        profile?.role ?? "staff",
        Number(item.daily_rate_snapshot).toFixed(2),
        item.full_days_count,
        item.half_days_count,
        item.override_days_count,
        Number(item.paid_days_total).toFixed(2),
        Number(item.total_worked_hours).toFixed(2),
        Number(item.base_pay).toFixed(2),
        Number(item.additions_total).toFixed(2),
        Number(item.deductions_total).toFixed(2),
        Number(item.net_estimated_pay).toFixed(2),
      ];
    });

    exportToCsv(
      `payroll-run-${selectedRun.period_start}-to-${selectedRun.period_end}.csv`,
      headers,
      csvRows
    );
    toast.success("Finalized payroll CSV exported.");
  };

  if (loading) {
    return (
      <Card className="flex min-h-48 items-center justify-center rounded-md border border-[#E5E5E3] bg-card p-6 ring-0">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading finalized payroll runs...
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
        {error}
      </div>
    );
  }

  if (runs.length === 0) {
    return (
      <Card className="rounded-md border border-[#E5E5E3] bg-card px-6 py-12 text-center ring-0">
        <FileCheck2 className="mx-auto size-8 text-muted-foreground" />
        <p className="mt-3 text-sm font-semibold text-foreground">
          No finalized payroll runs yet
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Use Preview &amp; Finalize to review attendance credits, record
          adjustments, and lock your first cutoff snapshot.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {runs.map((run) => {
          const runItems = itemsByRunId.get(run.id) ?? [];
          const runNet = runItems.reduce(
            (sum, i) => sum + Number(i.net_estimated_pay),
            0
          );
          const isSelected = run.id === selectedRunId;
          const finalizedByName = run.finalized_by
            ? (profilesById.get(run.finalized_by)?.fullName ?? "Admin")
            : "Admin";

          return (
            <button
              key={run.id}
              type="button"
              onClick={() => handleSelectRun(run.id)}
              className={cn(
                "min-h-11 rounded-md border bg-card p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none",
                isSelected
                  ? "border-primary bg-brand-subtle/40"
                  : "border-[#E5E5E3] hover:border-[#111111]/40"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground tabular-nums">
                    {formatStudioDate(run.period_start)} –{" "}
                    {formatStudioDate(run.period_end)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {run.finalized_at
                      ? `Finalized ${formatStudioDateTime(run.finalized_at)} by ${finalizedByName}`
                      : "Finalized"}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                    isSelected
                      ? "border-primary/30 bg-primary text-primary-foreground"
                      : "border-status-success-border bg-status-success-subtle text-status-success"
                  )}
                >
                  <Lock className="size-2.5" />
                  Finalized
                </Badge>
              </div>
              <div className="mt-3 flex items-baseline justify-between border-t border-[#E5E5E3] pt-2.5">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {runItems.length} staff
                </span>
                <span className="text-base font-semibold text-foreground tabular-nums">
                  {formatCurrency(runNet)}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {selectedRun && (
        <Card className="overflow-hidden rounded-md border border-[#E5E5E3] bg-card py-0 ring-0">
          <div className="flex flex-col gap-3 border-b border-[#E5E5E3] px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-foreground tabular-nums">
                  {formatStudioDate(selectedRun.period_start)} –{" "}
                  {formatStudioDate(selectedRun.period_end)}
                </h2>
                <Badge
                  variant="outline"
                  className="rounded-md border-[#E5E5E3] bg-secondary px-2 py-0.5 text-[10px] font-semibold text-foreground uppercase"
                >
                  <Lock className="size-2.5" />
                  Immutable Snapshot
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {selectedItems.length} staff ·{" "}
                {formatDayCredit(runTotals.paidDays)} total payable days · Net
                payout {formatCurrency(runTotals.netPay)}
              </p>
              {selectedRun.notes && (
                <p className="text-xs text-muted-foreground">
                  Run note: {selectedRun.notes}
                </p>
              )}
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleExportCsv}
              className="min-h-11 rounded-md border-[#E5E5E3] px-4"
            >
              <Download className="size-4" />
              Export CSV
            </Button>
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-secondary/60">
                <TableRow className="border-[#E5E5E3] hover:bg-transparent">
                  <TableHead className="w-10 px-3" />
                  <TableHead className="px-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Staff
                  </TableHead>
                  <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Rate Snapshot
                  </TableHead>
                  <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    F / H / Ov
                  </TableHead>
                  <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Paid Days
                  </TableHead>
                  <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Hours
                  </TableHead>
                  <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Base Pay
                  </TableHead>
                  <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Additions
                  </TableHead>
                  <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Deductions
                  </TableHead>
                  <TableHead className="px-4 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Net Pay
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {selectedItems.map((item) => {
                  const profile = profilesById.get(item.user_id);
                  const fullName = profile?.fullName ?? "Staff Member";
                  const swatch = resolveStaffScheduleColor(
                    item.user_id,
                    profile?.scheduleColor ?? null
                  );
                  const userAdj = adjustmentsByUser.get(item.user_id) ?? [];
                  const isExpanded = expandedUserIds.has(item.user_id);

                  return (
                    <Fragment key={item.id}>
                      <TableRow className="border-[#E5E5E3]">
                        <TableCell className="px-2">
                          <button
                            type="button"
                            onClick={() => toggleExpand(item.user_id)}
                            aria-label={
                              isExpanded
                                ? `Collapse details for ${fullName}`
                                : `Expand details for ${fullName}`
                            }
                            className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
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
                              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border text-[11px] font-semibold"
                              style={{
                                backgroundColor: swatch.bg,
                                borderColor: swatch.border,
                                color: swatch.text,
                              }}
                            >
                              {getStaffInitials(fullName)}
                            </span>
                            <div className="min-w-0">
                              <p className="font-medium text-foreground">
                                {fullName}
                              </p>
                              <p className="text-[11px] text-muted-foreground capitalize">
                                {profile?.role ?? "staff"}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="px-3 text-right tabular-nums">
                          {formatCurrency(Number(item.daily_rate_snapshot))}
                        </TableCell>
                        <TableCell className="px-3 text-right text-xs text-muted-foreground tabular-nums">
                          {item.full_days_count} / {item.half_days_count} /{" "}
                          {item.override_days_count}
                        </TableCell>
                        <TableCell className="px-3 text-right font-medium tabular-nums">
                          {formatDayCredit(Number(item.paid_days_total))}
                        </TableCell>
                        <TableCell className="px-3 text-right text-muted-foreground tabular-nums">
                          {formatHours(Number(item.total_worked_hours))}
                        </TableCell>
                        <TableCell className="px-3 text-right tabular-nums">
                          {formatCurrency(Number(item.base_pay))}
                        </TableCell>
                        <TableCell className="px-3 text-right text-status-success tabular-nums">
                          {Number(item.additions_total) > 0
                            ? `+${formatCurrency(Number(item.additions_total))}`
                            : formatCurrency(0)}
                        </TableCell>
                        <TableCell className="px-3 text-right text-status-danger tabular-nums">
                          {Number(item.deductions_total) > 0
                            ? `−${formatCurrency(Number(item.deductions_total))}`
                            : formatCurrency(0)}
                        </TableCell>
                        <TableCell className="px-4 text-right font-semibold text-foreground tabular-nums">
                          {formatCurrency(Number(item.net_estimated_pay))}
                        </TableCell>
                      </TableRow>

                      {isExpanded && (
                        <TableRow className="border-[#E5E5E3] bg-[#F8F8F7] hover:bg-[#F8F8F7]">
                          <TableCell colSpan={10} className="px-6 py-3">
                            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                              Frozen Itemized Adjustments
                            </p>
                            {adjLoading ? (
                              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                                <Loader2 className="size-3.5 animate-spin" />
                                Loading adjustments...
                              </div>
                            ) : userAdj.length === 0 ? (
                              <p className="mt-1.5 text-xs text-muted-foreground">
                                No active adjustments recorded for this employee
                                in this cutoff.
                              </p>
                            ) : (
                              <div className="mt-2 space-y-1.5">
                                {userAdj.map((adj) => {
                                  const meta = getAdjustmentTypeMeta(adj.type);
                                  const isAdd = isAdditionType(adj.type);
                                  return (
                                    <div
                                      key={adj.id}
                                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E5E5E3] bg-card px-3 py-2 text-xs"
                                    >
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-muted-foreground tabular-nums">
                                          {formatStudioDate(adj.effective_date)}
                                        </span>
                                        <Badge
                                          variant="outline"
                                          className="rounded-md border-[#E5E5E3] bg-secondary px-1.5 py-0 text-[10px] font-semibold uppercase"
                                        >
                                          {meta.label}
                                        </Badge>
                                        <span className="text-foreground">
                                          {adj.reason}
                                        </span>
                                      </div>
                                      <span
                                        className={cn(
                                          "font-semibold tabular-nums",
                                          isAdd
                                            ? "text-status-success"
                                            : "text-status-danger"
                                        )}
                                      >
                                        {isAdd ? "+" : "−"}
                                        {formatCurrency(Number(adj.amount))}
                                      </span>
                                    </div>
                                  );
                                })}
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
        </Card>
      )}
    </div>
  );
}
