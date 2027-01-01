import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, StickyNote } from "lucide-react";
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
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  computeTimetableBounds,
  formatHourTick,
  formatShiftBarLabel,
  getStudioCurrentMinutes,
  parseTimeToMinutes,
  type TimelineStaffEntry,
} from "@/features/attendance/scheduleLayout";
import type { ShiftRow } from "@/features/attendance/types";
import { getStaffInitials } from "@/features/payroll/types";
import {
  computeShiftDurationHours,
  formatHours,
  formatSqlTime,
  formatStudioDate,
  formatStudioShortDay,
} from "@/lib/format";
import { cn } from "@/lib/utils";

interface HorizontalTimelineProps {
  weekDates: string[];
  studioToday: string;
  shifts: ShiftRow[];
  boundsShifts?: ShiftRow[];
  staffEntries: TimelineStaffEntry[];
  interactive: boolean;
  onEditShift?: (shift: ShiftRow) => void;
  onAddShiftForDate?: (date: string) => void;
}

interface HoverTooltipState {
  shift: ShiftRow;
  staffName: string;
  colorAccent: string;
  colorBg: string;
  colorBorder: string;
  colorText: string;
  anchorRect: {
    left: number;
    top: number;
    width: number;
    bottom: number;
  };
}

export function HorizontalTimeline({
  weekDates,
  studioToday,
  shifts,
  boundsShifts,
  staffEntries,
  interactive,
  onEditShift,
  onAddShiftForDate,
}: HorizontalTimelineProps) {
  const [currentMins, setCurrentMins] = useState<number>(() =>
    getStudioCurrentMinutes()
  );
  const [tooltip, setTooltip] = useState<HoverTooltipState | null>(null);
  const [readonlyShift, setReadonlyShift] = useState<ShiftRow | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentMins(getStudioCurrentMinutes());
    }, 60_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const staffMap = useMemo(() => {
    const map = new Map<string, TimelineStaffEntry>();
    for (const entry of staffEntries) map.set(entry.id, entry);
    return map;
  }, [staffEntries]);

  const { startHour, endHour } = useMemo(
    () => computeTimetableBounds(boundsShifts ?? shifts),
    [boundsShifts, shifts]
  );

  const hourTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let h = startHour; h < endHour; h++) {
      ticks.push(h);
    }
    return ticks;
  }, [startHour, endHour]);

  const totalHours = Math.max(1, endHour - startHour);
  const startMinutes = startHour * 60;
  const endMinutes = endHour * 60;
  const totalMinutes = totalHours * 60;

  const showNowLine = currentMins >= startMinutes && currentMins <= endMinutes;
  const nowLeftPct = showNowLine
    ? ((currentMins - startMinutes) / totalMinutes) * 100
    : 0;

  const shiftsByDate = useMemo(() => {
    const map = new Map<string, ShiftRow[]>();
    for (const shift of shifts) {
      const list = map.get(shift.shift_date) ?? [];
      list.push(shift);
      map.set(shift.shift_date, list);
    }

    for (const [, list] of map) {
      list.sort((a, b) => {
        const startDiff =
          parseTimeToMinutes(a.start_time) - parseTimeToMinutes(b.start_time);
        if (startDiff !== 0) return startDiff;
        const nameA = staffMap.get(a.user_id)?.fullName ?? "";
        const nameB = staffMap.get(b.user_id)?.fullName ?? "";
        const nameDiff = nameA.localeCompare(nameB);
        if (nameDiff !== 0) return nameDiff;
        return parseTimeToMinutes(a.end_time) - parseTimeToMinutes(b.end_time);
      });
    }

    return map;
  }, [shifts, staffMap]);

  const handleBarEnter = (
    event: React.MouseEvent<HTMLButtonElement>,
    shift: ShiftRow,
    staffName: string,
    color: { accent: string; bg: string; border: string; text: string }
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setTooltip({
      shift,
      staffName,
      colorAccent: color.accent,
      colorBg: color.bg,
      colorBorder: color.border,
      colorText: color.text,
      anchorRect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        bottom: rect.bottom,
      },
    });
  };

  const handleBarClick = (shift: ShiftRow) => {
    setTooltip(null);
    if (interactive && onEditShift) {
      onEditShift(shift);
    } else {
      setReadonlyShift(shift);
    }
  };

  const readonlyStaff = readonlyShift
    ? staffMap.get(readonlyShift.user_id)
    : undefined;
  const readonlyColor = readonlyShift
    ? (readonlyStaff?.color ??
      resolveStaffScheduleColor(readonlyShift.user_id, null))
    : null;

  return (
    <>
      <Card className="gap-0 overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-none ring-0">
        <div
          className="overflow-x-auto"
          onScroll={() => {
            if (tooltip) setTooltip(null);
          }}
        >
          <div className="min-w-[960px]">
            {/* Sticky Horizontal Time Axis Header */}
            <div className="flex border-b border-[#E5E5E3] bg-secondary/70">
              <div className="sticky left-0 z-20 flex w-[156px] shrink-0 items-center justify-between border-r border-[#E5E5E3] bg-secondary px-3 py-2.5 sm:w-[220px] sm:px-3.5">
                <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                  Day / Staff
                </span>
                <span className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                  PHT
                </span>
              </div>

              <div className="relative flex flex-1">
                {hourTicks.map((hour) => (
                  <div
                    key={hour}
                    className="relative flex-1 border-r border-[#EAEAE7] py-2.5 pl-1.5 text-[10px] font-semibold text-muted-foreground tabular-nums last:border-r-0"
                  >
                    {formatHourTick(hour)}
                  </div>
                ))}
                <span className="pointer-events-none absolute top-2.5 right-1.5 text-[10px] font-semibold text-muted-foreground tabular-nums">
                  {formatHourTick(endHour)}
                </span>
              </div>
            </div>

            {/* 7 Day Bands (MON through SUN) */}
            <div>
              {weekDates.map((date) => {
                const short = formatStudioShortDay(date);
                const isToday = date === studioToday;
                const dayShifts = shiftsByDate.get(date) ?? [];

                return (
                  <div
                    key={date}
                    className={cn(
                      "border-b border-[#E5E5E3] last:border-b-0",
                      isToday ? "bg-[#FAF9F7]" : "bg-card"
                    )}
                  >
                    {/* Day Band Header */}
                    <div
                      className={cn(
                        "flex min-h-9 border-b border-[#EAEAE7]",
                        isToday ? "bg-[#F6F1F1]/70" : "bg-[#F8F8F7]/80"
                      )}
                    >
                      <div
                        className={cn(
                          "sticky left-0 z-10 flex w-[156px] shrink-0 items-center justify-between gap-2 border-r border-[#E5E5E3] px-3 py-1.5 sm:w-[220px] sm:px-3.5",
                          isToday ? "bg-[#F6F1F1]" : "bg-[#F8F8F7]"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={cn(
                              "text-[11px] font-semibold tracking-[0.08em] uppercase",
                              isToday ? "text-brand" : "text-muted-foreground"
                            )}
                          >
                            {short.weekday}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            ·
                          </span>
                          <span className="truncate text-xs font-semibold text-foreground tabular-nums">
                            {short.monthDay}
                          </span>
                          {isToday && (
                            <span className="shrink-0 rounded-md border border-brand-border bg-brand-subtle px-1.5 py-0 text-[9px] font-semibold tracking-wider text-brand uppercase">
                              Today
                            </span>
                          )}
                        </div>

                        {interactive && onAddShiftForDate && (
                          <button
                            type="button"
                            onClick={() => onAddShiftForDate(date)}
                            aria-label={`Add shift on ${short.shortDate}`}
                            title={`Add shift on ${short.shortDate}`}
                            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
                          >
                            <Plus className="size-3.5" strokeWidth={2} />
                          </button>
                        )}
                      </div>

                      <div className="relative flex flex-1 items-center">
                        {hourTicks.map((hour) => (
                          <div
                            key={hour}
                            className="h-full flex-1 border-r border-[#EAEAE7]/70 last:border-r-0"
                          />
                        ))}
                        {isToday && showNowLine && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] bg-[#8F1D21]"
                            style={{ left: `${nowLeftPct}%` }}
                          >
                            <span className="absolute -top-0.5 -left-[3.25px] size-2 rounded-full bg-[#8F1D21]" />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Day Shift Rows */}
                    {dayShifts.length === 0 ? (
                      <div className="flex min-h-[44px]">
                        <div
                          className={cn(
                            "sticky left-0 z-10 flex w-[156px] shrink-0 items-center border-r border-[#E5E5E3] px-3 py-2 text-xs text-muted-foreground sm:w-[220px] sm:px-3.5",
                            isToday ? "bg-[#FAF9F7]" : "bg-card"
                          )}
                        >
                          No shifts scheduled
                        </div>
                        <div className="relative flex flex-1 items-center px-3">
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 flex"
                          >
                            {hourTicks.map((hour) => (
                              <div
                                key={hour}
                                className="h-full flex-1 border-r border-[#EAEAE7] last:border-r-0"
                              />
                            ))}
                          </div>
                          {isToday && showNowLine && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] bg-[#8F1D21]"
                              style={{ left: `${nowLeftPct}%` }}
                            />
                          )}
                          {interactive && onAddShiftForDate && (
                            <button
                              type="button"
                              onClick={() => onAddShiftForDate(date)}
                              className="relative z-10 inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
                            >
                              <Plus className="size-3" strokeWidth={2} />
                              Add shift
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div>
                        {dayShifts.map((shift, rowIdx) => {
                          const staff = staffMap.get(shift.user_id);
                          const staffName = staff?.fullName ?? "Staff Member";
                          const color =
                            staff?.color ??
                            resolveStaffScheduleColor(shift.user_id, null);

                          const rawStart = parseTimeToMinutes(shift.start_time);
                          const rawEnd = parseTimeToMinutes(shift.end_time);
                          const clampedStart = Math.max(
                            startMinutes,
                            Math.min(endMinutes, rawStart)
                          );
                          const clampedEnd = Math.max(
                            clampedStart + 15,
                            Math.min(endMinutes, rawEnd)
                          );
                          const leftPct =
                            ((clampedStart - startMinutes) / totalMinutes) * 100;
                          const widthPct = Math.max(
                            2.5,
                            ((clampedEnd - clampedStart) / totalMinutes) * 100
                          );
                          const durationHrs = computeShiftDurationHours(
                            shift.start_time,
                            shift.end_time
                          );
                          const barLabel = formatShiftBarLabel(
                            shift,
                            durationHrs < 3
                          );
                          const hasNotes = Boolean(
                            shift.notes && shift.notes.trim().length > 0
                          );

                          return (
                            <div
                              key={shift.id}
                              className={cn(
                                "flex min-h-[44px]",
                                rowIdx > 0 && "border-t border-[#EAEAE7]/70"
                              )}
                            >
                              {/* Sticky Staff Cell */}
                              <div
                                className={cn(
                                  "sticky left-0 z-10 flex w-[156px] shrink-0 items-center gap-2 border-r border-[#E5E5E3] px-3 py-1.5 sm:w-[220px] sm:px-3.5",
                                  isToday ? "bg-[#FAF9F7]" : "bg-card"
                                )}
                              >
                                <span
                                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: color.bg,
                                    borderColor: color.border,
                                    color: color.text,
                                  }}
                                >
                                  {getStaffInitials(staffName)}
                                </span>
                                <span className="min-w-0 truncate text-xs font-medium text-foreground">
                                  {staffName}
                                </span>
                              </div>

                              {/* Horizontal Hour Track + Proportional Bar */}
                              <div className="relative flex-1 py-1.5">
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0 flex"
                                >
                                  {hourTicks.map((hour) => (
                                    <div
                                      key={hour}
                                      className="h-full flex-1 border-r border-[#EAEAE7] last:border-r-0"
                                    />
                                  ))}
                                </div>

                                {isToday && showNowLine && (
                                  <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] bg-[#8F1D21]"
                                    style={{ left: `${nowLeftPct}%` }}
                                  />
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleBarClick(shift)}
                                  onMouseEnter={(e) =>
                                    handleBarEnter(e, shift, staffName, color)
                                  }
                                  onMouseLeave={() => setTooltip(null)}
                                  onFocus={() => setTooltip(null)}
                                  aria-label={`${staffName}, ${formatSqlTime(shift.start_time)} to ${formatSqlTime(shift.end_time)}, ${shift.role_label}, ${formatHours(durationHrs)}`}
                                  className="absolute top-1/2 z-20 flex h-8 -translate-y-1/2 items-center justify-between gap-1.5 overflow-hidden rounded-[6px] border border-l-[3px] px-2.5 text-left transition-shadow hover:z-30 hover:shadow-xs focus-visible:z-30 focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:outline-none"
                                  style={{
                                    left: `${leftPct}%`,
                                    width: `${widthPct}%`,
                                    backgroundColor: color.bg,
                                    borderColor: color.border,
                                    borderLeftColor: color.accent,
                                    color: "#111111",
                                  }}
                                >
                                  <span className="min-w-0 truncate text-[11px] font-medium tabular-nums">
                                    {barLabel}
                                  </span>
                                  {hasNotes && (
                                    <StickyNote
                                      className="size-3 shrink-0 opacity-70"
                                      style={{ color: color.text }}
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Card>

      {/* Desktop Hover Tooltip (portaled so overflow-x-auto never clips it) */}
      {tooltip &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-50 w-64 rounded-md border border-[#E5E5E3] bg-card p-3 text-xs shadow-xs"
            style={{
              left: `${Math.max(
                12,
                Math.min(
                  window.innerWidth - 268,
                  tooltip.anchorRect.left + tooltip.anchorRect.width / 2 - 128
                )
              )}px`,
              top: `${
                tooltip.anchorRect.top > 132
                  ? tooltip.anchorRect.top - 8
                  : tooltip.anchorRect.bottom + 8
              }px`,
              transform:
                tooltip.anchorRect.top > 132 ? "translateY(-100%)" : undefined,
            }}
          >
            <div className="flex items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-full ring-1 ring-black/15"
                style={{ backgroundColor: tooltip.colorAccent }}
              />
              <p className="truncate font-semibold text-foreground">
                {tooltip.staffName}
              </p>
            </div>
            <p className="mt-1.5 font-medium text-foreground tabular-nums">
              {formatSqlTime(tooltip.shift.start_time)} –{" "}
              {formatSqlTime(tooltip.shift.end_time)} ·{" "}
              {formatHours(
                computeShiftDurationHours(
                  tooltip.shift.start_time,
                  tooltip.shift.end_time
                )
              )}
            </p>
            <p
              className="mt-0.5 font-medium"
              style={{ color: tooltip.colorText }}
            >
              {tooltip.shift.role_label}
            </p>
            {tooltip.shift.notes && (
              <p className="mt-1.5 border-t border-[#E5E5E3] pt-1.5 text-[11px] leading-snug text-muted-foreground">
                {tooltip.shift.notes}
              </p>
            )}
          </div>,
          document.body
        )}

      {/* Staff Read-Only Shift Details Dialog */}
      <Dialog
        open={readonlyShift !== null}
        onOpenChange={(open) => {
          if (!open) setReadonlyShift(null);
        }}
      >
        <DialogContent className="rounded-md border border-[#E5E5E3] bg-card p-5 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-foreground">
              Shift Details
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Scheduled studio shift (Asia/Manila).
            </DialogDescription>
          </DialogHeader>

          {readonlyShift && readonlyColor && (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-3 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2.5">
                <span
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border text-xs font-semibold"
                  style={{
                    backgroundColor: readonlyColor.bg,
                    borderColor: readonlyColor.border,
                    color: readonlyColor.text,
                  }}
                >
                  {getStaffInitials(readonlyStaff?.fullName ?? "Staff")}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    {readonlyStaff?.fullName ?? "Staff Member"}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {formatStudioDate(readonlyShift.shift_date)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-md border border-[#E5E5E3] p-3">
                <div>
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Time Window
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-foreground tabular-nums">
                    {formatSqlTime(readonlyShift.start_time)} –{" "}
                    {formatSqlTime(readonlyShift.end_time)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Duration
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-foreground tabular-nums">
                    {formatHours(
                      computeShiftDurationHours(
                        readonlyShift.start_time,
                        readonlyShift.end_time
                      )
                    )}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Role
                  </p>
                  <Badge
                    variant="outline"
                    className="mt-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: readonlyColor.bg,
                      borderColor: readonlyColor.border,
                      color: readonlyColor.text,
                    }}
                  >
                    {readonlyShift.role_label}
                  </Badge>
                </div>
              </div>

              {readonlyShift.notes && (
                <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2.5">
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Notes
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-foreground">
                    {readonlyShift.notes}
                  </p>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="mt-2 rounded-b-md border-[#E5E5E3] bg-secondary/40">
            <Button
              type="button"
              variant="outline"
              onClick={() => setReadonlyShift(null)}
              className="min-h-11 rounded-md border-[#E5E5E3]"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
