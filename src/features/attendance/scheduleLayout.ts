import type { ScheduleColorSwatch } from "@/features/attendance/scheduleColors";
import type { ShiftRow } from "@/features/attendance/types";
import { computeShiftDurationHours, formatHours, formatSqlTime } from "@/lib/format";

export const DEFAULT_TIMETABLE_START_HOUR = 9;
export const DEFAULT_TIMETABLE_END_HOUR = 21;

export interface TimelineStaffEntry {
  id: string;
  fullName: string;
  persistedColor: string | null;
  color: ScheduleColorSwatch;
  totalHours: number;
}

export interface PositionedShift {
  shift: ShiftRow;
  startMins: number;
  endMins: number;
  colIndex: number;
  totalCols: number;
}

/**
 * Returns the current minutes since midnight in the studio timezone (Asia/Manila).
 */
export function getStudioCurrentMinutes(tz: string = "Asia/Manila"): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());

  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  const minStr = parts.find((p) => p.type === "minute")?.value ?? "0";
  const hour = hourStr === "24" ? 0 : Number(hourStr);
  const minute = Number(minStr);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 0;
  return hour * 60 + minute;
}

/**
 * Compact 12-hour formatter for short shift bars (e.g. "9a", "11:30a", "6p").
 */
export function formatCompactSqlTime(timeStr: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!match) return timeStr;
  const hour24 = Number(match[1]);
  const mins = Number(match[2]);
  if (!Number.isFinite(hour24) || !Number.isFinite(mins)) return timeStr;
  const suffix = hour24 >= 12 ? "p" : "a";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return mins === 0
    ? `${hour12}${suffix}`
    : `${hour12}:${String(mins).padStart(2, "0")}${suffix}`;
}

/**
 * Builds the horizontal shift bar text without repeating the staff name.
 * Compacts gracefully for short shifts (< 3h) or narrow bars.
 */
export function formatShiftBarLabel(
  shift: ShiftRow,
  forceCompact: boolean = false
): string {
  const durationHours = computeShiftDurationHours(
    shift.start_time,
    shift.end_time
  );
  if (forceCompact || durationHours < 3) {
    return `${formatCompactSqlTime(shift.start_time)}–${formatCompactSqlTime(shift.end_time)} · ${durationHours.toFixed(1)}h`;
  }
  return `${formatSqlTime(shift.start_time)} – ${formatSqlTime(shift.end_time)} · ${shift.role_label} · ${formatHours(durationHours)}`;
}

/**
 * Parses a Postgres TIME string ("HH:MM" or "HH:MM:SS") into minutes from midnight.
 */
export function parseTimeToMinutes(timeStr: string): number {
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!match) return 0;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(mins)) return 0;
  return Math.max(0, Math.min(24 * 60, hours * 60 + mins));
}

/**
 * Formats an integer 24-hour clock tick cleanly (e.g. 8 -> "8 AM", 12 -> "12 PM", 21 -> "9 PM").
 */
export function formatHourTick(hour24: number): string {
  const normalized = ((hour24 % 24) + 24) % 24;
  if (hour24 === 24) return "12 AM";
  const suffix = normalized >= 12 ? "PM" : "AM";
  const hour12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${hour12} ${suffix}`;
}

/**
 * Computes snapped whole-hour vertical bounds for the timetable.
 * Defaults to 8:00 AM – 9:00 PM and expands if any shift falls outside.
 */
export function computeTimetableBounds(shifts: readonly ShiftRow[]): {
  startHour: number;
  endHour: number;
} {
  let startHour = DEFAULT_TIMETABLE_START_HOUR;
  let endHour = DEFAULT_TIMETABLE_END_HOUR;

  for (const shift of shifts) {
    const startMins = parseTimeToMinutes(shift.start_time);
    const endMins = parseTimeToMinutes(shift.end_time);
    if (endMins <= startMins) continue;

    const shiftStartHour = Math.floor(startMins / 60);
    const shiftEndHour = Math.ceil(endMins / 60);

    if (shiftStartHour < startHour) startHour = shiftStartHour;
    if (shiftEndHour > endHour) endHour = shiftEndHour;
  }

  startHour = Math.max(0, Math.min(23, startHour));
  endHour = Math.max(startHour + 1, Math.min(24, endHour));

  return { startHour, endHour };
}

/**
 * Computes non-overlapping side-by-side column lanes for all shifts on a single day.
 * Connected overlap clusters share totalCols so isolated shifts stay full-width.
 */
export function layoutDayShifts(shifts: readonly ShiftRow[]): PositionedShift[] {
  const items = shifts
    .map((shift) => {
      const startMins = parseTimeToMinutes(shift.start_time);
      const endMins = parseTimeToMinutes(shift.end_time);
      return { shift, startMins, endMins };
    })
    .filter((item) => item.endMins > item.startMins)
    .sort((a, b) => {
      if (a.startMins !== b.startMins) return a.startMins - b.startMins;
      const durDiff = b.endMins - b.startMins - (a.endMins - a.startMins);
      if (durDiff !== 0) return durDiff;
      return a.shift.id.localeCompare(b.shift.id);
    });

  if (items.length === 0) return [];

  const result: PositionedShift[] = [];
  let clusterStart = 0;

  while (clusterStart < items.length) {
    let clusterEnd = clusterStart;
    let maxEndMins = items[clusterStart].endMins;

    while (
      clusterEnd + 1 < items.length &&
      items[clusterEnd + 1].startMins < maxEndMins
    ) {
      clusterEnd += 1;
      if (items[clusterEnd].endMins > maxEndMins) {
        maxEndMins = items[clusterEnd].endMins;
      }
    }

    const cluster = items.slice(clusterStart, clusterEnd + 1);
    const laneEndMins: number[] = [];
    const assignedCols: number[] = [];

    for (const item of cluster) {
      let placedCol = laneEndMins.findIndex(
        (laneEnd) => laneEnd <= item.startMins
      );
      if (placedCol === -1) {
        placedCol = laneEndMins.length;
        laneEndMins.push(item.endMins);
      } else {
        laneEndMins[placedCol] = item.endMins;
      }
      assignedCols.push(placedCol);
    }

    const totalCols = Math.max(1, laneEndMins.length);
    for (let i = 0; i < cluster.length; i++) {
      result.push({
        shift: cluster[i].shift,
        startMins: cluster[i].startMins,
        endMins: cluster[i].endMins,
        colIndex: assignedCols[i],
        totalCols,
      });
    }

    clusterStart = clusterEnd + 1;
  }

  return result;
}

/**
 * Computes sensible prefilled start/end HH:MM values when clicking an empty hour cell.
 */
export function computeDefaultEndTimeForHour(hour24: number): {
  startTime: string;
  endTime: string;
} {
  const safeStart = Math.max(0, Math.min(22, hour24));
  const duration = safeStart <= 14 ? 8 : Math.max(1, 22 - safeStart);
  const safeEnd = Math.max(safeStart + 1, Math.min(23, safeStart + duration));

  return {
    startTime: `${String(safeStart).padStart(2, "0")}:00`,
    endTime: `${String(safeEnd).padStart(2, "0")}:00`,
  };
}
