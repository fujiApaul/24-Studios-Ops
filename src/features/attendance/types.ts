import type { Database, Tables } from "@/lib/supabase";

export type TimeLogRow = Tables<"time_logs">;
export type ShiftRow = Tables<"shifts">;
export type AttendanceOverrideRow = Tables<"attendance_overrides">;
export type StudioSettingsRow = Tables<"studio_settings">;
export type DailyAttendanceSummaryRow =
  Database["public"]["Functions"]["get_daily_attendance_summary"]["Returns"][number];

export type AttendanceOverrideStatus =
  | "present"
  | "half_day"
  | "absent"
  | "paid_leave"
  | "unpaid_leave"
  | "rest_day"
  | "holiday";

export interface OverrideStatusOption {
  value: AttendanceOverrideStatus;
  label: string;
  shortLabel: string;
  defaultCredit: number;
  defaultMultiplier: number;
  description: string;
}

export const OVERRIDE_STATUS_OPTIONS: readonly OverrideStatusOption[] = [
  {
    value: "present",
    label: "Present (Full Day)",
    shortLabel: "Present",
    defaultCredit: 1.0,
    defaultMultiplier: 1.0,
    description: "Counts as a full paid studio day regardless of raw punch hours.",
  },
  {
    value: "half_day",
    label: "Half Day",
    shortLabel: "Half Day",
    defaultCredit: 0.5,
    defaultMultiplier: 1.0,
    description: "Counts as half a paid studio day (0.50 credit).",
  },
  {
    value: "paid_leave",
    label: "Paid Leave",
    shortLabel: "Paid Leave",
    defaultCredit: 1.0,
    defaultMultiplier: 1.0,
    description: "Approved paid leave day with zero clock-ins required.",
  },
  {
    value: "holiday",
    label: "Holiday",
    shortLabel: "Holiday",
    defaultCredit: 1.0,
    defaultMultiplier: 1.3,
    description: "Holiday credit with configurable multiplier (e.g. 1.30x special, 2.00x regular).",
  },
  {
    value: "absent",
    label: "Absent",
    shortLabel: "Absent",
    defaultCredit: 0.0,
    defaultMultiplier: 1.0,
    description: "Unexcused or excused absence (0.00 paid credit).",
  },
  {
    value: "unpaid_leave",
    label: "Unpaid Leave",
    shortLabel: "Unpaid Leave",
    defaultCredit: 0.0,
    defaultMultiplier: 1.0,
    description: "Approved leave without pay (0.00 paid credit).",
  },
  {
    value: "rest_day",
    label: "Rest Day",
    shortLabel: "Rest Day",
    defaultCredit: 0.0,
    defaultMultiplier: 1.0,
    description: "Scheduled studio day off (0.00 paid credit).",
  },
] as const;

export const HOLIDAY_MULTIPLIER_PRESETS: readonly {
  label: string;
  value: number;
}[] = [
  { label: "1.00×", value: 1.0 },
  { label: "1.30× Special", value: 1.3 },
  { label: "2.00× Regular", value: 2.0 },
] as const;

export const ROLE_LABEL_PRESETS = [
  "Studio Staff",
  "Front Desk",
  "Photographer",
  "Editor / Printing",
  "Opening & Closing",
] as const;

export function isAttendanceOverrideStatus(
  value: string
): value is AttendanceOverrideStatus {
  return OVERRIDE_STATUS_OPTIONS.some((opt) => opt.value === value);
}

export function getOverrideOption(
  status: AttendanceOverrideStatus
): OverrideStatusOption {
  return (
    OVERRIDE_STATUS_OPTIONS.find((opt) => opt.value === status) ??
    OVERRIDE_STATUS_OPTIONS[0]
  );
}

export function computeEffectiveCredit(
  dayCredit: number,
  multiplier: number
): number {
  const safeCredit = Number.isFinite(dayCredit) ? dayCredit : 0;
  const safeMult = Number.isFinite(multiplier) ? multiplier : 1;
  return Math.round(safeCredit * safeMult * 100) / 100;
}

export function getAttendanceStatusMeta(
  status: string,
  isOverride: boolean
): { label: string; badgeClass: string } {
  switch (status) {
    case "present":
      return {
        label: isOverride ? "Present (Ov.)" : "Present",
        badgeClass:
          "border-status-success-border bg-status-success-subtle text-status-success",
      };
    case "half_day":
      return {
        label: isOverride ? "Half Day (Ov.)" : "Half Day",
        badgeClass:
          "border-status-warning-border bg-status-warning-subtle text-status-warning",
      };
    case "paid_leave":
      return {
        label: "Paid Leave",
        badgeClass:
          "border-brand-border bg-brand-subtle text-brand",
      };
    case "holiday":
      return {
        label: "Holiday",
        badgeClass:
          "border-brand-border bg-brand-subtle text-brand",
      };
    case "absent":
      return {
        label: "Absent",
        badgeClass:
          "border-status-danger-border bg-status-danger-subtle text-status-danger",
      };
    case "unpaid_leave":
      return {
        label: "Unpaid Leave",
        badgeClass: "border-[#E5E5E3] bg-secondary text-muted-foreground",
      };
    case "rest_day":
      return {
        label: "Rest Day",
        badgeClass: "border-[#E5E5E3] bg-secondary text-muted-foreground",
      };
    case "below_threshold":
    default:
      return {
        label: "Under Min",
        badgeClass: "border-[#E5E5E3] bg-secondary text-muted-foreground",
      };
  }
}

export function formatAttendanceRpcError(
  error: { message?: string; code?: string } | null | undefined
): string {
  if (!error) return "Something went wrong. Please try again.";
  const raw = (error.message ?? "").trim();
  const code = (error.code ?? "").trim();
  const lower = raw.toLowerCase();

  if (
    code === "23505" ||
    lower.includes("uniq_open_time_log") ||
    lower.includes("already have an open shift")
  ) {
    return raw.toLowerCase().includes("already have an open shift")
      ? raw
      : "You are already clocked in. Please clock out of your active shift before starting a new one.";
  }

  if (lower.includes("no active clock-in")) {
    return "No active shift found to clock out. Refreshing your clock status.";
  }

  if (lower.includes("break duration")) {
    return "Break duration must be shorter than the shift duration.";
  }

  if (lower.includes("another open shift")) {
    return "This employee already has another open shift. Close it before reopening this log.";
  }

  if (lower.includes("clock_out must be later than clock_in") || lower.includes("time_logs_check")) {
    return "Clock-out time must be later than clock-in time.";
  }

  if (lower.includes("end_time > start_time") || lower.includes("shifts_check")) {
    return "Shift end time must be later than start time.";
  }

  if (lower.includes("audit note is required")) {
    return "Please enter an audit note explaining this override.";
  }

  if (lower.includes("audit reason is required")) {
    return "Please enter an audit reason explaining this time-log edit.";
  }

  if (lower.includes("unauthorized")) {
    return "You do not have permission to perform this action.";
  }

  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "Network connection lost. Please check your internet and try again.";
  }

  if (lower.includes("schema cache") || lower.includes("does not exist")) {
    return "A required Phase 3 migration (0003 or 0004) has not been applied yet. Ask your admin to run npx supabase db push --linked.";
  }

  return raw || "Request failed. Please try again.";
}

export function detectClockSource(): "web" | "mobile" {
  if (typeof window === "undefined") return "web";
  return window.innerWidth < 768 ? "mobile" : "web";
}
