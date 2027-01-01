import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileText, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  formatPayrollRpcError,
  getAdjustmentTypeMeta,
  isAdditionType,
  type PayrollAdjustmentRow,
  type PayrollRunItemRow,
  type PayrollRunRow,
} from "@/features/payroll/types";
import { useAuth } from "@/hooks/useAuth";
import {
  formatCurrency,
  formatDayCredit,
  formatHours,
  formatStudioDate,
  formatStudioDateTime,
} from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface PayslipEntry {
  item: PayrollRunItemRow;
  run: PayrollRunRow;
  adjustments: PayrollAdjustmentRow[];
}

export function MyPayslipsPage() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [entries, setEntries] = useState<PayslipEntry[]>([]);
  const [expandedRunIds, setExpandedRunIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    const load = async () => {
      const [itemsRes, runsRes, adjRes] = await Promise.all([
        supabase
          .from("payroll_run_items")
          .select("*")
          .eq("user_id", userId),
        supabase
          .from("payroll_runs")
          .select("*")
          .eq("status", "finalized")
          .order("period_start", { ascending: false }),
        supabase
          .from("payroll_adjustments")
          .select("*")
          .eq("user_id", userId)
          .eq("is_active", true)
          .order("effective_date", { ascending: true }),
      ]);

      if (!active) return;

      if (itemsRes.error || runsRes.error || adjRes.error) {
        const msg = formatPayrollRpcError(
          itemsRes.error ?? runsRes.error ?? adjRes.error
        );
        setError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      const runById = new Map<string, PayrollRunRow>();
      for (const r of runsRes.data ?? []) {
        runById.set(r.id, r);
      }

      const allAdjustments = adjRes.data ?? [];
      const merged: PayslipEntry[] = [];

      for (const item of itemsRes.data ?? []) {
        const run = runById.get(item.run_id);
        if (!run) continue;
        const matchingAdj = allAdjustments.filter(
          (adj) =>
            adj.effective_date >= run.period_start &&
            adj.effective_date <= run.period_end
        );
        merged.push({ item, run, adjustments: matchingAdj });
      }

      merged.sort((a, b) =>
        b.run.period_start.localeCompare(a.run.period_start)
      );

      setError(null);
      setEntries(merged);
      if (merged.length > 0) {
        setExpandedRunIds(new Set([merged[0].run.id]));
      }
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [userId]);

  const summary = useMemo(() => {
    const count = entries.length;
    const latestNet =
      entries.length > 0 ? Number(entries[0].item.net_estimated_pay) : 0;
    const totalNet = entries.reduce(
      (sum, entry) => sum + Number(entry.item.net_estimated_pay),
      0
    );
    return { count, latestNet, totalNet };
  }, [entries]);

  const toggleExpand = (runId: string) => {
    setExpandedRunIds((prev) => {
      const next = new Set(prev);
      if (next.has(runId)) {
        next.delete(runId);
      } else {
        next.add(runId);
      }
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="COMPENSATION"
        title="My Payslips"
        subtitle="Read-only summary of your finalized daily-rate payroll cutoffs."
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Finalized Cutoffs
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-foreground tabular-nums">
            {summary.count}
          </p>
        </Card>
        <Card className="rounded-md border border-primary/30 bg-card p-4 ring-0">
          <p className="text-[11px] font-semibold tracking-wider text-brand uppercase">
            Latest Net Pay
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-foreground tabular-nums">
            {formatCurrency(summary.latestNet)}
          </p>
        </Card>
        <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Cumulative Net Pay
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-foreground tabular-nums">
            {formatCurrency(summary.totalNet)}
          </p>
        </Card>
      </div>

      {loading ? (
        <Card className="flex min-h-48 items-center justify-center rounded-md border border-[#E5E5E3] bg-card p-6 ring-0">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading your payslips...
          </div>
        </Card>
      ) : error ? (
        <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
          {error}
        </div>
      ) : entries.length === 0 ? (
        <Card className="rounded-md border border-[#E5E5E3] bg-card px-6 py-12 text-center ring-0">
          <FileText className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-semibold text-foreground">
            No finalized payslips yet
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Once an admin finalizes a payroll cutoff, your snapshotted payslip
            will appear here automatically.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {entries.map(({ item, run, adjustments }) => {
            const isExpanded = expandedRunIds.has(run.id);
            return (
              <Card
                key={item.id}
                className="overflow-hidden rounded-md border border-[#E5E5E3] bg-card py-0 ring-0"
              >
                <button
                  type="button"
                  onClick={() => toggleExpand(run.id)}
                  className="flex min-h-14 w-full flex-col gap-2 px-4 py-3.5 text-left transition-colors hover:bg-[#F8F8F7] focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    {isExpanded ? (
                      <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground tabular-nums">
                          {formatStudioDate(run.period_start)} –{" "}
                          {formatStudioDate(run.period_end)}
                        </span>
                        <Badge
                          variant="outline"
                          className="rounded-md border-status-success-border bg-status-success-subtle px-1.5 py-0 text-[10px] font-semibold text-status-success uppercase"
                        >
                          <Lock className="size-2.5" />
                          Finalized
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                        {run.finalized_at
                          ? `Finalized ${formatStudioDateTime(run.finalized_at)}`
                          : "Finalized"}{" "}
                        · {formatDayCredit(Number(item.paid_days_total))} paid
                        days · {formatHours(Number(item.total_worked_hours))}
                      </p>
                    </div>
                  </div>

                  <div className="pl-6 text-left sm:pl-0 sm:text-right">
                    <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Net Estimated Pay
                    </p>
                    <p className="text-lg font-semibold text-foreground tabular-nums">
                      {formatCurrency(Number(item.net_estimated_pay))}
                    </p>
                  </div>
                </button>

                {isExpanded && (
                  <div className="space-y-4 border-t border-[#E5E5E3] bg-[#F8F8F7] px-4 py-4">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                      <div className="rounded-md border border-[#E5E5E3] bg-card p-3">
                        <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Frozen Daily Rate
                        </p>
                        <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
                          {formatCurrency(Number(item.daily_rate_snapshot))}
                        </p>
                      </div>
                      <div className="rounded-md border border-[#E5E5E3] bg-card p-3">
                        <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Paid Days
                        </p>
                        <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
                          {formatDayCredit(Number(item.paid_days_total))}
                        </p>
                        <p className="text-[10px] text-muted-foreground tabular-nums">
                          F:{item.full_days_count} · H:{item.half_days_count} ·
                          Ov:{item.override_days_count}
                        </p>
                      </div>
                      <div className="rounded-md border border-[#E5E5E3] bg-card p-3">
                        <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Base Pay
                        </p>
                        <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
                          {formatCurrency(Number(item.base_pay))}
                        </p>
                      </div>
                      <div className="rounded-md border border-[#E5E5E3] bg-card p-3">
                        <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Additions
                        </p>
                        <p className="mt-1 text-sm font-semibold text-status-success tabular-nums">
                          +{formatCurrency(Number(item.additions_total))}
                        </p>
                      </div>
                      <div className="rounded-md border border-[#E5E5E3] bg-card p-3">
                        <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Deductions
                        </p>
                        <p className="mt-1 text-sm font-semibold text-status-danger tabular-nums">
                          −{formatCurrency(Number(item.deductions_total))}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Itemized Adjustments
                      </p>
                      {adjustments.length === 0 ? (
                        <p className="rounded-md border border-dashed border-[#E5E5E3] bg-card px-3 py-3 text-xs text-muted-foreground">
                          No adjustments recorded for this cutoff.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {adjustments.map((adj) => {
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
                    </div>

                    {run.notes && (
                      <p className="text-xs text-muted-foreground">
                        Note: {run.notes}
                      </p>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
