import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { WeeklyTimetableView } from "@/features/attendance/WeeklyTimetableView";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  formatAttendanceRpcError,
  type ShiftRow,
} from "@/features/attendance/types";
import {
  computeShiftDurationHours,
  formatHours,
  formatSqlTime,
  formatStudioShortDay,
} from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface PersonalScheduleViewProps {
  userId: string;
  staffName: string;
  scheduleColor: string | null;
  viewMode: "matrix" | "timetable";
  weekDates: string[];
  weekStart: string;
  weekEnd: string;
  studioToday: string;
  refreshKey?: number;
  onShiftsChange?: (shifts: ShiftRow[]) => void;
}

export function PersonalScheduleView({
  userId,
  staffName,
  scheduleColor,
  viewMode,
  weekDates,
  weekStart,
  weekEnd,
  studioToday,
  refreshKey = 0,
  onShiftsChange,
}: PersonalScheduleViewProps) {
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const personalColor = useMemo(
    () => resolveStaffScheduleColor(userId, scheduleColor),
    [userId, scheduleColor]
  );

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data, error: fetchError } = await supabase
        .from("shifts")
        .select("*")
        .eq("user_id", userId)
        .eq("is_active", true)
        .gte("shift_date", weekStart)
        .lte("shift_date", weekEnd)
        .order("shift_date", { ascending: true })
        .order("start_time", { ascending: true });

      if (!active) return;

      if (fetchError) {
        const msg = formatAttendanceRpcError(fetchError);
        setError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      const loaded = data ?? [];
      setError(null);
      setShifts(loaded);
      onShiftsChange?.(loaded);
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [userId, weekStart, weekEnd, refreshKey, onShiftsChange]);

  const shiftsByDate = useMemo(() => {
    const map = new Map<string, ShiftRow[]>();
    for (const shift of shifts) {
      const list = map.get(shift.shift_date) ?? [];
      list.push(shift);
      map.set(shift.shift_date, list);
    }
    return map;
  }, [shifts]);

  const totalHours = useMemo(() => {
    return shifts.reduce(
      (sum, shift) =>
        sum + computeShiftDurationHours(shift.start_time, shift.end_time),
      0
    );
  }, [shifts]);

  const staffEntries = useMemo(
    () => [
      {
        id: userId,
        fullName: staffName,
        persistedColor: scheduleColor,
        color: personalColor,
        totalHours,
      },
    ],
    [userId, staffName, scheduleColor, personalColor, totalHours]
  );

  return (
    <div className="space-y-4">
      {/* Weekly Summary */}
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <Card className="gap-1 rounded-md border border-[#E5E5E3] bg-card p-4 shadow-none">
          <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Scheduled Shifts
          </span>
          <p className="text-2xl font-semibold text-foreground tabular-nums">
            {shifts.length}
          </p>
        </Card>
        <Card className="gap-1 rounded-md border border-[#E5E5E3] bg-card p-4 shadow-none">
          <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Planned Hours
          </span>
          <p className="text-2xl font-semibold text-foreground tabular-nums">
            {formatHours(totalHours)}
          </p>
        </Card>
      </div>

      {/* Mon–Sun Schedule */}
      {loading ? (
        <Card className="flex items-center justify-center gap-2 rounded-md border border-[#E5E5E3] bg-card py-14 text-sm text-muted-foreground shadow-none">
          <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          <span>Loading your schedule...</span>
        </Card>
      ) : error ? (
        <Card className="rounded-md border border-status-danger-border bg-status-danger-subtle p-4 text-sm text-destructive shadow-none">
          {error}
        </Card>
      ) : viewMode === "timetable" ? (
        <WeeklyTimetableView
          weekDates={weekDates}
          studioToday={studioToday}
          shifts={shifts}
          staffEntries={staffEntries}
          interactive={false}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {weekDates.map((date) => {
            const short = formatStudioShortDay(date);
            const dayShifts = shiftsByDate.get(date) ?? [];
            const isToday = date === studioToday;

            return (
              <Card
                key={date}
                className={cn(
                  "flex min-h-[128px] flex-col gap-2.5 rounded-md border p-3.5 shadow-none",
                  isToday
                    ? "border-brand-border bg-brand-subtle/30"
                    : "border-[#E5E5E3] bg-card"
                )}
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#E5E5E3]/80 pb-2">
                  <div>
                    <p
                      className={cn(
                        "text-[11px] font-semibold tracking-[0.08em] uppercase",
                        isToday ? "text-brand" : "text-muted-foreground"
                      )}
                    >
                      {short.weekday}
                    </p>
                    <p className="text-sm font-semibold text-foreground">
                      {short.monthDay}
                    </p>
                  </div>
                  {isToday && (
                    <Badge
                      variant="outline"
                      className="rounded-md border-brand-border bg-card px-1.5 py-0 text-[10px] font-semibold text-brand uppercase"
                    >
                      Today
                    </Badge>
                  )}
                </div>

                {dayShifts.length === 0 ? (
                  <p className="my-auto text-xs text-muted-foreground">
                    No shift scheduled
                  </p>
                ) : (
                  <div className="space-y-2">
                    {dayShifts.map((shift) => {
                      const hrs = computeShiftDurationHours(
                        shift.start_time,
                        shift.end_time
                      );
                      return (
                        <div
                          key={shift.id}
                          className="space-y-1 rounded-md border border-l-[3px] p-2.5"
                          style={{
                            backgroundColor: personalColor.bg,
                            borderColor: personalColor.border,
                            borderLeftColor: personalColor.accent,
                          }}
                        >
                          <p className="text-xs font-semibold text-[#111111] tabular-nums">
                            {formatSqlTime(shift.start_time)} –{" "}
                            {formatSqlTime(shift.end_time)}
                          </p>
                          <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span
                              className="truncate font-medium"
                              style={{ color: personalColor.text }}
                            >
                              {shift.role_label}
                            </span>
                            <span className="shrink-0 text-[#111111]/70 tabular-nums">
                              {formatHours(hrs)}
                            </span>
                          </div>
                          {shift.notes && (
                            <p
                              className="border-t pt-1 text-[11px] text-[#111111]/75"
                              style={{ borderColor: personalColor.border }}
                            >
                              {shift.notes}
                            </p>
                          )}
                        </div>
                      );
                    })}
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
