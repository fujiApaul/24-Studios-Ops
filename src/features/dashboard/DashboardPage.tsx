import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, RefreshCw, WifiOff } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  formatDashboardRpcError,
  getBookingTypeDisplayLabel,
  getPackageCategoryLabel,
  getPaymentMethodDisplayLabel,
  getPromoTypeLabel,
  parseDashboardSummary,
  type DailyTrendPoint,
  type DashboardSummary,
} from "@/features/dashboard/types";
import { getStaffInitials } from "@/features/payroll/types";
import {
  addDaysYmd,
  exportToCsv,
  formatCompactPeso,
  formatCurrency,
  formatDayCredit,
  formatMinutesAsDuration,
  formatStudioDate,
  formatStudioShortDay,
  getStudioMonthRange,
  getStudioToday,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

type DashboardPreset = "today" | "7d" | "30d" | "month" | "custom";

function getPresetRange(preset: Exclude<DashboardPreset, "custom">): {
  start: string;
  end: string;
} {
  const today = getStudioToday();
  if (preset === "today") {
    return { start: today, end: today };
  }
  if (preset === "7d") {
    return { start: addDaysYmd(today, -6), end: today };
  }
  if (preset === "30d") {
    return { start: addDaysYmd(today, -29), end: today };
  }
  return getStudioMonthRange(today);
}

interface TrendTooltipPayloadEntry {
  payload?: DailyTrendPoint;
}

interface TrendTooltipProps {
  active?: boolean;
  payload?: readonly TrendTooltipPayloadEntry[];
}

function TrendChartTooltip({ active, payload }: TrendTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-md border border-[#E5E5E3] bg-card px-3 py-2.5 text-xs shadow-xs">
      <p className="font-semibold text-foreground tabular-nums">
        {formatStudioDate(point.date)}
      </p>
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block size-2 rounded-xs bg-[#111111]" />
            Booked Sales
          </span>
          <span className="font-semibold text-foreground tabular-nums">
            {formatCurrency(point.booked)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block size-2 rounded-xs bg-[#8F1D21]" />
            Total Collected
          </span>
          <span className="font-semibold text-brand tabular-nums">
            {formatCurrency(point.collected)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-[#E5E5E3] pt-1 text-muted-foreground">
          <span>Primary Orders</span>
          <span className="font-medium text-foreground tabular-nums">
            {point.orders}
            {point.addonOrders > 0 ? ` (+${point.addonOrders} add-on)` : ""}
          </span>
        </div>
      </div>
    </div>
  );
}

function BackdropStatusBadge({ status }: { status: string }) {
  if (status === "available") {
    return (
      <Badge
        variant="outline"
        className="rounded-md border-status-success-border bg-status-success-subtle px-1.5 py-0 text-[10px] font-semibold text-status-success uppercase"
      >
        Available
      </Badge>
    );
  }
  if (status === "low") {
    return (
      <Badge
        variant="outline"
        className="rounded-md border-status-warning-border bg-status-warning-subtle px-1.5 py-0 text-[10px] font-semibold text-status-warning uppercase"
      >
        Low
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="rounded-md border-status-danger-border bg-status-danger-subtle px-1.5 py-0 text-[10px] font-semibold text-status-danger uppercase"
    >
      Out
    </Badge>
  );
}

export function DashboardPage() {
  const isOnline = useOnlineStatus();
  const [preset, setPreset] = useState<DashboardPreset>("7d");
  const [rangeStart, setRangeStart] = useState<string>(
    () => getPresetRange("7d").start
  );
  const [rangeEnd, setRangeEnd] = useState<string>(
    () => getPresetRange("7d").end
  );
  const [reloadNonce, setReloadNonce] = useState(0);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!rangeStart || !rangeEnd || rangeStart > rangeEnd) {
        if (!active) return;
        setError("Start date must be on or before end date.");
        setSummary(null);
        setLoading(false);
        return;
      }

      const { data, error: rpcError } = await supabase.rpc(
        "get_dashboard_summary",
        {
          p_start: rangeStart,
          p_end: rangeEnd,
        }
      );

      if (!active) return;

      if (rpcError) {
        const msg = formatDashboardRpcError(rpcError);
        setError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      try {
        const parsed = parseDashboardSummary(data);
        setSummary(parsed);
        setError(null);
      } catch (parseErr) {
        const msg = formatDashboardRpcError(parseErr);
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
  }, [rangeStart, rangeEnd, reloadNonce]);

  const applyPreset = (next: DashboardPreset) => {
    setPreset(next);
    if (next === "custom") return;
    const range = getPresetRange(next);
    if (range.start === rangeStart && range.end === rangeEnd) {
      setLoading(true);
      setReloadNonce((n) => n + 1);
      return;
    }
    setLoading(true);
    setError(null);
    setRangeStart(range.start);
    setRangeEnd(range.end);
  };

  const handleDateChange = (kind: "start" | "end", value: string) => {
    setPreset("custom");
    setLoading(true);
    setError(null);
    if (kind === "start") {
      setRangeStart(value);
    } else {
      setRangeEnd(value);
    }
  };

  const handleRefresh = () => {
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleExportCsv = () => {
    if (!summary) return;
    const { kpis, dailyTrend } = summary;
    const headers = [
      "Section",
      "Date / Metric",
      "Booked Sales (PHP)",
      "Total Collected (PHP)",
      "Primary Orders",
      "Linked Add-on Orders",
      "Notes",
    ];

    const rows: (string | number | null)[][] = [
      [
        "KPI",
        "Booked Sales",
        kpis.totalBookedSales.toFixed(2),
        "",
        kpis.orderCount,
        kpis.linkedAddonOrderCount,
        `${kpis.voidedCount} voided excluded`,
      ],
      [
        "KPI",
        "Total Collected (all methods, by payment date)",
        "",
        kpis.totalCollected.toFixed(2),
        "",
        "",
        "Excludes voided orders",
      ],
      [
        "KPI",
        "Outstanding Balance",
        kpis.outstandingBalance.toFixed(2),
        "",
        "",
        "",
        "",
      ],
      ["KPI", "Average Order Value", kpis.aov.toFixed(2), "", "", "", ""],
      [
        "KPI",
        "Total Discounts",
        kpis.totalDiscounts.toFixed(2),
        "",
        "",
        "",
        "",
      ],
      [
        "KPI",
        "Estimated Labor Cost",
        kpis.estimatedLaborCost.toFixed(2),
        "",
        "",
        "",
        `${kpis.laborPctOfSales.toFixed(2)}% of booked sales`,
      ],
      ...dailyTrend.map((day) => [
        "Daily Trend",
        day.date,
        day.booked.toFixed(2),
        day.collected.toFixed(2),
        day.orders,
        day.addonOrders,
        "",
      ]),
    ];

    exportToCsv(`dashboard-${rangeStart}-to-${rangeEnd}.csv`, headers, rows);
    toast.success("Dashboard report CSV exported.");
  };

  const totalPaymentCollected = useMemo(
    () =>
      (summary?.paymentSplit ?? []).reduce((sum, row) => sum + row.collected, 0),
    [summary]
  );

  const totalBookingRevenue = useMemo(
    () =>
      (summary?.bookingSplit ?? []).reduce((sum, row) => sum + row.revenue, 0),
    [summary]
  );

  const maxPkgRevenue = useMemo(
    () =>
      Math.max(1, ...(summary?.topPackages ?? []).map((row) => row.revenue)),
    [summary]
  );

  const maxAddonRevenue = useMemo(
    () => Math.max(1, ...(summary?.topAddons ?? []).map((row) => row.revenue)),
    [summary]
  );

  const maxBackdropCount = useMemo(
    () => Math.max(1, ...(summary?.backdropStats ?? []).map((row) => row.count)),
    [summary]
  );

  const presetOptions: { key: DashboardPreset; label: string }[] = [
    { key: "today", label: "Today" },
    { key: "7d", label: "7 Days" },
    { key: "30d", label: "30 Days" },
    { key: "month", label: "This Month" },
    { key: "custom", label: "Custom" },
  ];

  const kpis = summary?.kpis;

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="OVERVIEW"
        title="Studio Dashboard"
        subtitle={
          rangeStart && rangeEnd
            ? `${formatStudioDate(rangeStart)}${rangeStart !== rangeEnd ? ` – ${formatStudioDate(rangeEnd)}` : ""} · Asia/Manila`
            : "Revenue, payment collections, shoot output, and labor insights."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#E5E5E3] bg-card p-1">
              {presetOptions.map((opt) => {
                const active = preset === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => applyPreset(opt.key)}
                    className={cn(
                      "min-h-9 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none sm:px-3.5",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-secondary"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleRefresh}
              disabled={loading}
              aria-label="Refresh dashboard"
              className="min-h-11 rounded-md border-[#E5E5E3] px-3"
            >
              <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleExportCsv}
              disabled={loading || !summary}
              className="min-h-11 rounded-md border-[#E5E5E3] px-3.5"
            >
              <Download className="size-4" />
              Export
            </Button>
          </div>
        }
      />

      {preset === "custom" && (
        <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
          <div className="grid max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label
                htmlFor="dash-start"
                className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
              >
                Start Date (Manila)
              </Label>
              <Input
                id="dash-start"
                type="date"
                value={rangeStart}
                onChange={(e) => handleDateChange("start", e.target.value)}
                className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label
                htmlFor="dash-end"
                className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
              >
                End Date (Manila)
              </Label>
              <Input
                id="dash-end"
                type="date"
                value={rangeEnd}
                onChange={(e) => handleDateChange("end", e.target.value)}
                className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
              />
            </div>
          </div>
        </Card>
      )}

      {!isOnline && (
        <div className="flex items-center gap-2.5 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" />
          <span>
            You are offline. Reconnect to refresh live revenue and collection
            figures.
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
          {error}
        </div>
      )}

      {loading ? (
        <Card className="flex min-h-64 items-center justify-center rounded-md border border-[#E5E5E3] bg-card p-6 ring-0">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading studio metrics...
          </div>
        </Card>
      ) : (
        summary &&
        kpis && (
          <div className="space-y-5">
            {/* Row 1 KPIs */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
                <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Booked Sales
                </p>
                <p className="mt-1.5 text-2xl font-semibold text-foreground tabular-nums">
                  {formatCurrency(kpis.totalBookedSales)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Orders placed in range (excl. voided)
                </p>
              </Card>

              <Card className="rounded-md border border-primary/30 bg-card p-4 ring-0">
                <p className="text-[11px] font-semibold tracking-wider text-brand uppercase">
                  Total Collected
                </p>
                <p className="mt-1.5 text-2xl font-semibold text-foreground tabular-nums">
                  {formatCurrency(kpis.totalCollected)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  All methods · cash basis by Manila payment date
                </p>
              </Card>

              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
                <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Outstanding Balance
                </p>
                <p
                  className={cn(
                    "mt-1.5 text-2xl font-semibold tabular-nums",
                    kpis.outstandingBalance > 0
                      ? "text-status-warning"
                      : "text-foreground"
                  )}
                >
                  {formatCurrency(kpis.outstandingBalance)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Unpaid balance on open deposits
                </p>
              </Card>

              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
                <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Primary Orders
                </p>
                <p className="mt-1.5 text-2xl font-semibold text-foreground tabular-nums">
                  {kpis.orderCount}
                </p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  {kpis.linkedAddonOrderCount > 0
                    ? `+${kpis.linkedAddonOrderCount} linked add-on`
                    : "No linked add-ons"}
                  {kpis.voidedCount > 0 ? (
                    <span className="text-status-danger">
                      {" "}
                      · {kpis.voidedCount} voided
                    </span>
                  ) : null}
                </p>
              </Card>
            </div>

            {/* Row 2 KPIs */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
                <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Average Order Value
                </p>
                <p className="mt-1.5 text-xl font-semibold text-foreground tabular-nums">
                  {formatCurrency(kpis.aov)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Booked sales ÷ primary orders
                </p>
              </Card>

              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
                <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Total Discounts
                </p>
                <p className="mt-1.5 text-xl font-semibold text-foreground tabular-nums">
                  {formatCurrency(kpis.totalDiscounts)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Promos &amp; manual discounts applied
                </p>
              </Card>

              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Estimated Labor Cost
                  </p>
                  <Badge
                    variant="outline"
                    className={cn(
                      "rounded-md px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                      kpis.laborPctOfSales > 40
                        ? "border-status-warning-border bg-status-warning-subtle text-status-warning"
                        : "border-[#E5E5E3] bg-secondary text-foreground"
                    )}
                  >
                    {kpis.laborPctOfSales.toFixed(1)}% of sales
                  </Badge>
                </div>
                <p className="mt-1.5 text-xl font-semibold text-foreground tabular-nums">
                  {formatCurrency(kpis.estimatedLaborCost)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Active attendance credits &amp; adjustments
                </p>
              </Card>
            </div>

            {/* Daily Trend Chart */}
            <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0 sm:p-5">
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Daily Revenue Trend
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Booked sales by order date vs. total collected across all
                    methods by Manila payment date.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span className="flex items-center gap-1.5 text-foreground">
                    <span className="inline-block size-2.5 rounded-xs bg-[#111111]" />
                    Booked
                  </span>
                  <span className="flex items-center gap-1.5 text-foreground">
                    <span className="inline-block size-2.5 rounded-xs bg-[#8F1D21]" />
                    Total Collected
                  </span>
                </div>
              </div>

              {summary.dailyTrend.length === 0 ? (
                <div className="flex h-60 items-center justify-center text-sm text-muted-foreground">
                  No daily data available for this date range.
                </div>
              ) : (
                <div className="h-64 w-full min-w-0 sm:h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={summary.dailyTrend}
                      margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                      barGap={2}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#E5E5E3"
                      />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={{ stroke: "#E5E5E3" }}
                        tick={{ fill: "#6B7280", fontSize: 11 }}
                        tickFormatter={(val: string) =>
                          formatStudioShortDay(val).monthDay
                        }
                        minTickGap={16}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={54}
                        tick={{ fill: "#6B7280", fontSize: 11 }}
                        tickFormatter={(val: number) => formatCompactPeso(val)}
                      />
                      <Tooltip
                        cursor={{ fill: "#F1F1EF" }}
                        content={<TrendChartTooltip />}
                      />
                      <Bar
                        dataKey="booked"
                        name="Booked Sales"
                        fill="#111111"
                        radius={[2, 2, 0, 0]}
                        maxBarSize={32}
                      />
                      <Bar
                        dataKey="collected"
                        name="Total Collected"
                        fill="#8F1D21"
                        radius={[2, 2, 0, 0]}
                        maxBarSize={32}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            {/* Payment Split & Booking Split */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0 sm:p-5">
                <div className="mb-4 flex items-baseline justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Payment Method Split
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      From order payments received in range (excl. voided)
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-foreground tabular-nums">
                    {formatCurrency(totalPaymentCollected)}
                  </span>
                </div>

                {summary.paymentSplit.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No payments collected in this range.
                  </p>
                ) : (
                  <div className="space-y-3.5">
                    {summary.paymentSplit.map((row) => {
                      const pct =
                        totalPaymentCollected > 0
                          ? (row.collected / totalPaymentCollected) * 100
                          : 0;
                      return (
                        <div key={row.method} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="font-semibold text-foreground">
                              {getPaymentMethodDisplayLabel(row.method)}
                              <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
                                ({row.count}{" "}
                                {row.count === 1 ? "payment" : "payments"})
                              </span>
                            </span>
                            <span className="tabular-nums">
                              <span className="font-semibold text-foreground">
                                {formatCurrency(row.collected)}
                              </span>{" "}
                              <span className="text-muted-foreground">
                                {pct.toFixed(0)}%
                              </span>
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-xs bg-secondary">
                            <div
                              className={cn(
                                "h-full rounded-xs transition-all",
                                row.method === "e_wallet"
                                  ? "bg-[#8F1D21]"
                                  : "bg-[#111111]"
                              )}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0 sm:p-5">
                <div className="mb-4 flex items-baseline justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Booking Type Split
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Walk-in vs. confirmed bookings (linked add-ons follow
                      parent)
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-foreground tabular-nums">
                    {formatCurrency(totalBookingRevenue)}
                  </span>
                </div>

                {summary.bookingSplit.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No booked orders in this range.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {summary.bookingSplit.map((row) => {
                      const pct =
                        totalBookingRevenue > 0
                          ? (row.revenue / totalBookingRevenue) * 100
                          : 0;
                      const isBooking = row.bookingType === "booking";
                      return (
                        <div
                          key={row.bookingType}
                          className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                              {getBookingTypeDisplayLabel(row.bookingType)}
                            </span>
                            <span className="text-xs font-semibold text-foreground tabular-nums">
                              {pct.toFixed(0)}%
                            </span>
                          </div>
                          <p className="mt-2 text-lg font-semibold text-foreground tabular-nums">
                            {formatCurrency(row.revenue)}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                            {row.orders}{" "}
                            {row.orders === 1
                              ? "primary order"
                              : "primary orders"}
                          </p>
                          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-xs bg-secondary">
                            <div
                              className={cn(
                                "h-full rounded-xs",
                                isBooking ? "bg-[#8F1D21]" : "bg-[#111111]"
                              )}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>

            {/* Top Packages & Top Add-ons */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0 sm:p-5">
                <h2 className="mb-3 text-sm font-semibold text-foreground">
                  Top Packages
                </h2>
                {summary.topPackages.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No packages sold in this range.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {summary.topPackages.slice(0, 8).map((row) => {
                      const widthPct = (row.revenue / maxPkgRevenue) * 100;
                      return (
                        <div
                          key={`${row.name}-${row.category}`}
                          className="space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate font-medium text-foreground">
                                {row.name}
                              </span>
                              <Badge
                                variant="outline"
                                className="shrink-0 rounded-md border-[#E5E5E3] bg-secondary px-1.5 py-0 text-[10px] font-medium text-muted-foreground"
                              >
                                {getPackageCategoryLabel(row.category)}
                              </Badge>
                              <span className="shrink-0 text-muted-foreground tabular-nums">
                                × {row.qty}
                              </span>
                            </div>
                            <span className="shrink-0 font-semibold text-foreground tabular-nums">
                              {formatCurrency(row.revenue)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-xs bg-secondary">
                            <div
                              className="h-full rounded-xs bg-[#111111]"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0 sm:p-5">
                <h2 className="mb-3 text-sm font-semibold text-foreground">
                  Top Add-ons
                </h2>
                {summary.topAddons.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No add-ons sold in this range.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {summary.topAddons.slice(0, 8).map((row) => {
                      const widthPct = (row.revenue / maxAddonRevenue) * 100;
                      return (
                        <div key={row.name} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate font-medium text-foreground">
                                {row.name}
                              </span>
                              <span className="shrink-0 text-muted-foreground tabular-nums">
                                × {row.qty}
                              </span>
                            </div>
                            <span className="shrink-0 font-semibold text-foreground tabular-nums">
                              {formatCurrency(row.revenue)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-xs bg-secondary">
                            <div
                              className="h-full rounded-xs bg-[#8F1D21]"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>

            {/* Backdrop Usage & Promo Redemptions */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0 sm:p-5">
                <h2 className="mb-3 text-sm font-semibold text-foreground">
                  Backdrop Usage
                </h2>
                {summary.backdropStats.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No backdrops logged on orders in this range.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {summary.backdropStats.map((row) => {
                      const widthPct = (row.count / maxBackdropCount) * 100;
                      return (
                        <div
                          key={`${row.name}-${row.hexColor}`}
                          className="space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className="inline-block size-5 shrink-0 rounded-md ring-1 ring-black/15"
                                style={{ backgroundColor: row.hexColor }}
                                title={row.hexColor}
                              />
                              <span className="truncate font-medium text-foreground">
                                {row.name}
                              </span>
                              <span className="shrink-0 text-[10px] font-medium text-muted-foreground uppercase">
                                {row.backdropType}
                              </span>
                              <BackdropStatusBadge status={row.status} />
                            </div>
                            <span className="shrink-0 font-semibold text-foreground tabular-nums">
                              {row.count}
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-xs bg-secondary">
                            <div
                              className="h-full rounded-xs bg-[#111111]/70"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className="overflow-hidden rounded-md border border-[#E5E5E3] bg-card py-0 ring-0">
                <div className="border-b border-[#E5E5E3] px-4 py-3.5 sm:px-5">
                  <h2 className="text-sm font-semibold text-foreground">
                    Promo Redemptions
                  </h2>
                </div>
                {summary.promoStats.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-muted-foreground">
                    No promotions or freebies redeemed in this range.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-secondary/60">
                        <TableRow className="border-[#E5E5E3] hover:bg-transparent">
                          <TableHead className="px-4 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Promotion
                          </TableHead>
                          <TableHead className="px-3 text-right text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            In Range
                          </TableHead>
                          <TableHead className="px-4 text-right text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Discount
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {summary.promoStats.map((row) => (
                          <TableRow
                            key={`${row.name}-${row.promoType}`}
                            className="border-[#E5E5E3]"
                          >
                            <TableCell className="px-4">
                              <p className="text-xs font-medium text-foreground">
                                {row.name}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] text-muted-foreground">
                                  {getPromoTypeLabel(row.promoType)}
                                </span>
                                {row.maxRedemptions !== null && (
                                  <Badge
                                    variant="outline"
                                    className="rounded-md border-[#E5E5E3] bg-secondary px-1.5 py-0 text-[10px] font-medium text-foreground tabular-nums"
                                  >
                                    {row.lifetimeRedemptions}/
                                    {row.maxRedemptions} used all-time
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="px-3 text-right text-xs font-semibold tabular-nums">
                              {row.redemptions}
                            </TableCell>
                            <TableCell className="px-4 text-right text-xs font-semibold text-foreground tabular-nums">
                              {formatCurrency(row.totalDiscount)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </Card>
            </div>

            {/* Staff Performance Table */}
            <Card className="overflow-hidden rounded-md border border-[#E5E5E3] bg-card py-0 ring-0">
              <div className="border-b border-[#E5E5E3] px-4 py-3.5 sm:px-5">
                <h2 className="text-sm font-semibold text-foreground">
                  Staff Performance
                </h2>
                <p className="text-xs text-muted-foreground">
                  Attendance credits, completed tasks, and average turnaround
                  for non-voided order shoots.
                </p>
              </div>
              {summary.staffStats.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-muted-foreground">
                  No staff activity recorded in this range.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-secondary/60">
                      <TableRow className="border-[#E5E5E3] hover:bg-transparent">
                        <TableHead className="px-4 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Staff
                        </TableHead>
                        <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Paid Days
                        </TableHead>
                        <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Daily &amp; Ops Done
                        </TableHead>
                        <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Shoots Done
                        </TableHead>
                        <TableHead className="px-4 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Avg Shoot Turnaround
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.staffStats.map((staff) => {
                        const swatch = resolveStaffScheduleColor(
                          staff.userId,
                          staff.scheduleColor
                        );
                        return (
                          <TableRow
                            key={staff.userId}
                            className="border-[#E5E5E3]"
                          >
                            <TableCell className="px-4">
                              <div className="flex items-center gap-2.5">
                                <span
                                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border text-[11px] font-semibold"
                                  style={{
                                    backgroundColor: swatch.bg,
                                    borderColor: swatch.border,
                                    color: swatch.text,
                                  }}
                                >
                                  {getStaffInitials(staff.fullName)}
                                </span>
                                <span className="font-medium text-foreground">
                                  {staff.fullName}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="px-3 text-right font-medium tabular-nums">
                              {formatDayCredit(staff.paidDays)}
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              {staff.completedDailyOpsTasks}
                            </TableCell>
                            <TableCell className="px-3 text-right tabular-nums">
                              {staff.completedShootTasks}
                            </TableCell>
                            <TableCell className="px-4 text-right text-muted-foreground tabular-nums">
                              {formatMinutesAsDuration(staff.avgTurnaroundMins)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </div>
        )
      )}
    </div>
  );
}
