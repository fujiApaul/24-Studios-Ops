import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { StaffColorPicker } from "@/features/attendance/StaffColorPicker";
import {
  resolveStaffScheduleColor,
  type ScheduleColorKey,
  type ScheduleColorSwatch,
} from "@/features/attendance/scheduleColors";
import {
  computeDefaultEndTimeForHour,
  computeTimetableBounds,
  formatHourTick,
  layoutDayShifts,
} from "@/features/attendance/scheduleLayout";
import type { ShiftRow } from "@/features/attendance/types";
import {
  formatHours,
  formatSqlTime,
  formatStudioShortDay,
} from "@/lib/format";
import { cn } from "@/lib/utils";

const HOUR_ROW_HEIGHT = 56;

export interface TimetableStaffEntry {
  id: string;
  fullName: string;
  persistedColor: string | null;
  color: ScheduleColorSwatch;
  totalHours: number;
}

interface WeeklyTimetableViewProps {
  weekDates: string[];
  studioToday: string;
  shifts: ShiftRow[];
  staffEntries: TimetableStaffEntry[];
  interactive: boolean;
  canEditColors?: boolean;
  onEditShift?: (shift: ShiftRow) => void;
  onAddShiftAt?: (date: string, startTime: string, endTime: string) => void;
  onColorSaved?: (
    userId: string,
    colorKey: ScheduleColorKey | null
  ) => Promise<void> | void;
}

export function WeeklyTimetableView({
  weekDates,
  studioToday,
  shifts,
  staffEntries,
  interactive,
  canEditColors = false,
  onEditShift,
  onAddShiftAt,
  onColorSaved,
}: WeeklyTimetableViewProps) {
  const staffMap = useMemo(() => {
    const map = new Map<string, TimetableStaffEntry>();
    for (const entry of staffEntries) map.set(entry.id, entry);
    return map;
  }, [staffEntries]);

  const { startHour, endHour } = useMemo(
    () => computeTimetableBounds(shifts),
    [shifts]
  );

  const hourTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let h = startHour; h < endHour; h++) {
      ticks.push(h);
    }
    return ticks;
  }, [startHour, endHour]);

  const shiftsByDate = useMemo(() => {
    const map = new Map<string, ShiftRow[]>();
    for (const shift of shifts) {
      const list = map.get(shift.shift_date) ?? [];
      list.push(shift);
      map.set(shift.shift_date, list);
    }
    return map;
  }, [shifts]);

  const totalHeight = hourTicks.length * HOUR_ROW_HEIGHT;
  const startMinutes = startHour * 60;

  return (
    <div className="space-y-3">
      {/* Staff Legend Bar */}
      {staffEntries.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#E5E5E3] bg-card px-3.5 py-2.5">
          <span className="mr-1 text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
            Legend
          </span>
          {staffEntries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center gap-1.5 rounded-md border border-[#E5E5E3] bg-secondary/40 py-1 pr-2.5 pl-1.5 text-xs"
            >
              {canEditColors && onColorSaved ? (
                <StaffColorPicker
                  userId={entry.id}
                  fullName={entry.fullName}
                  persistedColor={entry.persistedColor}
                  resolvedColor={entry.color}
                  size="sm"
                  onSaved={(nextKey) => onColorSaved(entry.id, nextKey)}
                />
              ) : (
                <span
                  className="ml-1 size-3 shrink-0 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: entry.color.accent }}
                />
              )}
              <span className="font-medium text-foreground">{entry.fullName}</span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {formatHours(entry.totalHours)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Hourly Timetable Grid */}
      <Card className="gap-0 overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-none">
        <div className="overflow-x-auto">
          <div className="min-w-[820px]">
            {/* Sticky Day Header Row */}
            <div className="grid grid-cols-[68px_repeat(7,minmax(0,1fr))] border-b border-[#E5E5E3] bg-secondary/70">
              <div className="flex items-center justify-end border-r border-[#E5E5E3] px-2.5 py-2.5 text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                PHT
              </div>
              {weekDates.map((date) => {
                const short = formatStudioShortDay(date);
                const isToday = date === studioToday;
                return (
                  <div
                    key={date}
                    className={cn(
                      "flex items-center justify-between gap-1 border-r border-[#E5E5E3] px-2.5 py-2.5 last:border-r-0",
                      isToday && "bg-brand-subtle/45"
                    )}
                  >
                    <div className="min-w-0 truncate">
                      <span
                        className={cn(
                          "text-[11px] font-semibold tracking-[0.08em] uppercase",
                          isToday ? "text-brand" : "text-muted-foreground"
                        )}
                      >
                        {short.weekday}
                      </span>
                      <span className="mx-1 text-[11px] text-muted-foreground">·</span>
                      <span className="text-xs font-semibold text-foreground">
                        {short.monthDay}
                      </span>
                    </div>
                    {isToday && (
                      <span className="shrink-0 text-[9px] font-semibold tracking-wider text-brand uppercase">
                        Today
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Time Gutter + 7 Day Columns */}
            <div className="grid grid-cols-[68px_repeat(7,minmax(0,1fr))]">
              {/* Left Time Gutter */}
              <div
                className="relative border-r border-[#E5E5E3] bg-[#F8F8F7]"
                style={{ height: `${totalHeight}px` }}
              >
                {hourTicks.map((hour, idx) => (
                  <div
                    key={hour}
                    className="absolute inset-x-0 border-b border-[#E5E5E3] pr-2 text-right"
                    style={{
                      top: `${idx * HOUR_ROW_HEIGHT}px`,
                      height: `${HOUR_ROW_HEIGHT}px`,
                    }}
                  >
                    <span className="inline-block pt-1 text-[10px] font-medium text-muted-foreground tabular-nums">
                      {formatHourTick(hour)}
                    </span>
                  </div>
                ))}
              </div>

              {/* 7 Day Columns */}
              {weekDates.map((date) => {
                const isToday = date === studioToday;
                const positioned = layoutDayShifts(shiftsByDate.get(date) ?? []);

                return (
                  <div
                    key={date}
                    className={cn(
                      "relative border-r border-[#E5E5E3] last:border-r-0",
                      isToday && "bg-brand-subtle/15"
                    )}
                    style={{ height: `${totalHeight}px` }}
                  >
                    {/* Hourly slots + faint half-hour hairlines */}
                    {hourTicks.map((hour, idx) => {
                      const defaults = computeDefaultEndTimeForHour(hour);
                      const slotStyle = {
                        top: `${idx * HOUR_ROW_HEIGHT}px`,
                        height: `${HOUR_ROW_HEIGHT}px`,
                      };

                      return (
                        <div
                          key={hour}
                          className="absolute inset-x-0 border-b border-[#E5E5E3]"
                          style={slotStyle}
                        >
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-[#F1F1EF]"
                          />
                          {interactive && onAddShiftAt && (
                            <button
                              type="button"
                              aria-label={`Add shift on ${date} at ${formatHourTick(hour)}`}
                              onClick={() =>
                                onAddShiftAt(date, defaults.startTime, defaults.endTime)
                              }
                              className="group relative flex size-full items-start justify-end p-1 text-left transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
                            >
                              <span className="rounded px-1 text-[10px] font-medium text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                                + Add
                              </span>
                            </button>
                          )}
                        </div>
                      );
                    })}

                    {/* Positioned Shift Blocks */}
                    {positioned.map((item) => {
                      const staff = staffMap.get(item.shift.user_id);
                      const color =
                        staff?.color ??
                        resolveStaffScheduleColor(item.shift.user_id, null);
                      const staffName = staff?.fullName ?? "Staff Member";

                      const topPx =
                        ((item.startMins - startMinutes) / 60) * HOUR_ROW_HEIGHT;
                      const heightPx = Math.max(
                        28,
                        ((item.endMins - item.startMins) / 60) * HOUR_ROW_HEIGHT - 2
                      );
                      const widthPct = 100 / item.totalCols;
                      const leftPct = item.colIndex * widthPct;
                      const isCompact = heightPx < 48;
                      const isNarrow = item.totalCols >= 3;

                      const blockStyle = {
                        top: `${topPx + 1}px`,
                        height: `${heightPx}px`,
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                        backgroundColor: color.bg,
                        borderColor: color.border,
                        borderLeftColor: color.accent,
                      };

                      const innerContent = (
                        <>
                          <p
                            className={cn(
                              "truncate font-semibold leading-tight text-[#111111]",
                              isNarrow ? "text-[10px]" : "text-[11px]"
                            )}
                          >
                            {staffName}
                          </p>
                          <p
                            className={cn(
                              "truncate leading-tight text-[#111111]/85 tabular-nums",
                              isNarrow ? "text-[9px]" : "text-[10px]"
                            )}
                          >
                            {formatSqlTime(item.shift.start_time)}–
                            {formatSqlTime(item.shift.end_time)}
                          </p>
                          {!isCompact && (
                            <p
                              className={cn(
                                "truncate leading-tight font-medium",
                                isNarrow ? "text-[9px]" : "text-[10px]"
                              )}
                              style={{ color: color.text }}
                            >
                              {item.shift.role_label}
                            </p>
                          )}
                        </>
                      );

                      if (interactive && onEditShift) {
                        return (
                          <button
                            key={item.shift.id}
                            type="button"
                            onClick={() => onEditShift(item.shift)}
                            title={`${staffName} · ${formatSqlTime(item.shift.start_time)} – ${formatSqlTime(item.shift.end_time)} · ${item.shift.role_label}`}
                            className="absolute z-10 flex flex-col justify-start gap-0.5 overflow-hidden rounded-[4px] border border-l-[3px] px-1.5 py-1 text-left transition-shadow hover:z-20 hover:shadow-xs focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                            style={blockStyle}
                          >
                            {innerContent}
                          </button>
                        );
                      }

                      return (
                        <div
                          key={item.shift.id}
                          title={`${staffName} · ${formatSqlTime(item.shift.start_time)} – ${formatSqlTime(item.shift.end_time)} · ${item.shift.role_label}`}
                          className="absolute z-10 flex flex-col justify-start gap-0.5 overflow-hidden rounded-[4px] border border-l-[3px] px-1.5 py-1 text-left"
                          style={blockStyle}
                        >
                          {innerContent}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
