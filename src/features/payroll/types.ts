import type { Json } from "@/lib/database.types";
import type { Tables } from "@/lib/supabase";

export type PayrollAdjustmentRow = Tables<"payroll_adjustments">;
export type PayrollRunRow = Tables<"payroll_runs">;
export type PayrollRunItemRow = Tables<"payroll_run_items">;

export type PayrollAdjustmentType =
  | "bonus"
  | "overtime"
  | "commission"
  | "holiday_premium"
  | "reimbursement"
  | "late_deduction"
  | "cash_advance"
  | "other_deduction";

export interface AdjustmentTypeMeta {
  value: PayrollAdjustmentType;
  label: string;
  shortLabel: string;
  direction: "addition" | "deduction";
}

export const ADJUSTMENT_TYPE_OPTIONS: readonly AdjustmentTypeMeta[] = [
  {
    value: "bonus",
    label: "Bonus",
    shortLabel: "Bonus",
    direction: "addition",
  },
  {
    value: "overtime",
    label: "Overtime",
    shortLabel: "OT",
    direction: "addition",
  },
  {
    value: "commission",
    label: "Commission",
    shortLabel: "Comm.",
    direction: "addition",
  },
  {
    value: "holiday_premium",
    label: "Holiday Premium",
    shortLabel: "Holiday",
    direction: "addition",
  },
  {
    value: "reimbursement",
    label: "Reimbursement",
    shortLabel: "Reimb.",
    direction: "addition",
  },
  {
    value: "late_deduction",
    label: "Late Deduction",
    shortLabel: "Late",
    direction: "deduction",
  },
  {
    value: "cash_advance",
    label: "Cash Advance",
    shortLabel: "Advance",
    direction: "deduction",
  },
  {
    value: "other_deduction",
    label: "Other Deduction",
    shortLabel: "Other",
    direction: "deduction",
  },
] as const;

export function getAdjustmentTypeMeta(type: string): AdjustmentTypeMeta {
  return (
    ADJUSTMENT_TYPE_OPTIONS.find((opt) => opt.value === type) ?? {
      value: "other_deduction",
      label: type.replace(/_/g, " "),
      shortLabel: type.replace(/_/g, " "),
      direction: "deduction",
    }
  );
}

export function isAdditionType(type: string): boolean {
  return getAdjustmentTypeMeta(type).direction === "addition";
}

export interface PayrollDailyBreakdownRow {
  workDate: string;
  workedHours: number;
  derivedStatus: string;
  dayCredit: number;
  multiplier: number;
  isOverride: boolean;
  overrideNote: string | null;
  hasOpenLog: boolean;
}

export interface PayrollOpenLog {
  id: string;
  userId: string;
  fullName: string;
  scheduleColor: string | null;
  workDate: string;
  clockIn: string;
}

export interface PayrollOverlappingRun {
  id: string;
  periodStart: string;
  periodEnd: string;
  finalizedAt: string | null;
}

export interface PayrollPreviewItem {
  userId: string;
  fullName: string;
  role: string;
  scheduleColor: string | null;
  dailyRate: number;
  fullDaysCount: number;
  halfDaysCount: number;
  overrideDaysCount: number;
  paidDaysTotal: number;
  totalWorkedHours: number;
  basePay: number;
  additionsTotal: number;
  deductionsTotal: number;
  adjustmentsCount: number;
  netEstimatedPay: number;
  hasOpenLog: boolean;
  dailyBreakdown: PayrollDailyBreakdownRow[];
}

export interface PayrollPreviewData {
  periodStart: string;
  periodEnd: string;
  openLogsCount: number;
  openLogs: PayrollOpenLog[];
  overlappingRuns: PayrollOverlappingRun[];
  items: PayrollPreviewItem[];
}

function isRecord(value: Json | undefined): value is Record<string, Json | undefined> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNumber(value: Json | undefined, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toString(value: Json | undefined, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function toNullableString(value: Json | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function toBoolean(value: Json | undefined): boolean {
  return value === true;
}

export function parsePayrollPreview(raw: Json): PayrollPreviewData {
  if (!isRecord(raw)) {
    throw new Error("Invalid payroll preview payload returned from server.");
  }

  const openLogsRaw = Array.isArray(raw.open_logs) ? raw.open_logs : [];
  const openLogs: PayrollOpenLog[] = openLogsRaw
    .filter(isRecord)
    .map((entry) => ({
      id: toString(entry.id),
      userId: toString(entry.user_id),
      fullName: toString(entry.full_name, "Unknown Staff"),
      scheduleColor: toNullableString(entry.schedule_color),
      workDate: toString(entry.work_date),
      clockIn: toString(entry.clock_in),
    }));

  const overlappingRaw = Array.isArray(raw.overlapping_runs)
    ? raw.overlapping_runs
    : [];
  const overlappingRuns: PayrollOverlappingRun[] = overlappingRaw
    .filter(isRecord)
    .map((entry) => ({
      id: toString(entry.id),
      periodStart: toString(entry.period_start),
      periodEnd: toString(entry.period_end),
      finalizedAt: toNullableString(entry.finalized_at),
    }));

  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const items: PayrollPreviewItem[] = itemsRaw
    .filter(isRecord)
    .map((entry) => {
      const breakdownRaw = Array.isArray(entry.daily_breakdown)
        ? entry.daily_breakdown
        : [];
      const dailyBreakdown: PayrollDailyBreakdownRow[] = breakdownRaw
        .filter(isRecord)
        .map((day) => ({
          workDate: toString(day.work_date),
          workedHours: toNumber(day.worked_hours),
          derivedStatus: toString(day.derived_status, "below_threshold"),
          dayCredit: toNumber(day.day_credit),
          multiplier: toNumber(day.multiplier, 1),
          isOverride: toBoolean(day.is_override),
          overrideNote: toNullableString(day.override_note),
          hasOpenLog: toBoolean(day.has_open_log),
        }));

      return {
        userId: toString(entry.user_id),
        fullName: toString(entry.full_name, "Unknown Staff"),
        role: toString(entry.role, "staff"),
        scheduleColor: toNullableString(entry.schedule_color),
        dailyRate: toNumber(entry.daily_rate),
        fullDaysCount: Math.trunc(toNumber(entry.full_days_count)),
        halfDaysCount: Math.trunc(toNumber(entry.half_days_count)),
        overrideDaysCount: Math.trunc(toNumber(entry.override_days_count)),
        paidDaysTotal: toNumber(entry.paid_days_total),
        totalWorkedHours: toNumber(entry.total_worked_hours),
        basePay: toNumber(entry.base_pay),
        additionsTotal: toNumber(entry.additions_total),
        deductionsTotal: toNumber(entry.deductions_total),
        adjustmentsCount: Math.trunc(toNumber(entry.adjustments_count)),
        netEstimatedPay: toNumber(entry.net_estimated_pay),
        hasOpenLog: toBoolean(entry.has_open_log),
        dailyBreakdown,
      };
    });

  return {
    periodStart: toString(raw.period_start),
    periodEnd: toString(raw.period_end),
    openLogsCount: Math.trunc(toNumber(raw.open_logs_count, openLogs.length)),
    openLogs,
    overlappingRuns,
    items,
  };
}

export function formatPayrollRpcError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.trim().length > 0
  ) {
    return error.message;
  }
  return "Something went wrong while processing payroll. Please try again.";
}

export function getStaffInitials(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
