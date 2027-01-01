import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  GanttChart,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HorizontalTimeline } from "@/features/attendance/HorizontalTimeline";
import { PersonalScheduleView } from "@/features/attendance/PersonalScheduleView";
import {
  ShiftFormDialog,
  type ShiftStaffOption,
} from "@/features/attendance/ShiftFormDialog";
import { StaffColorPicker } from "@/features/attendance/StaffColorPicker";
import {
  exportWeeklySchedulePdf,
  exportWeeklySchedulePng,
  type ScheduleExportOptions,
} from "@/features/attendance/exportSchedule";
import {
  resolveStaffScheduleColor,
  type ScheduleColorKey,
} from "@/features/attendance/scheduleColors";
import {
  formatAttendanceRpcError,
  type ShiftRow,
} from "@/features/attendance/types";
import { useAuth } from "@/hooks/useAuth";
import {
  addDaysYmd,
  computeShiftDurationHours,
  formatHours,
  formatSqlTime,
  formatStudioDate,
  formatStudioShortDay,
  getStudioToday,
  getStudioWeekRange,
} from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

type ScheduleViewMode = "matrix" | "timeline";

function shiftCellKey(userId: string, shiftDate: string): string {
  return `${userId}::${shiftDate}`;
}

export function ShiftsPage() {
  const { user, profile, isAdmin, refreshProfile } = useAuth();
  const studioToday = getStudioToday();

  const [anchorDate, setAnchorDate] = useState<string>(studioToday);
  const [activeTab, setActiveTab] = useState<string>("team");
  const [viewMode, setViewMode] = useState<ScheduleViewMode>("matrix");
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [staffOptions, setStaffOptions] = useState<ShiftStaffOption[]>([]);
  const [teamShifts, setTeamShifts] = useState<ShiftRow[]>([]);
  const [personalShifts, setPersonalShifts] = useState<ShiftRow[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(true);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<"png" | "pdf" | null>(
    null
  );

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftRow | null>(null);
  const [defaultUserId, setDefaultUserId] = useState<string>("");
  const [defaultDate, setDefaultDate] = useState<string>(studioToday);
  const [defaultStartTime, setDefaultStartTime] = useState<string>("09:00");
  const [defaultEndTime, setDefaultEndTime] = useState<string>("18:00");

  const week = useMemo(() => getStudioWeekRange(anchorDate), [anchorDate]);
  const userId = user?.id ?? "";
  const currentUserName =
    profile?.full_name?.trim() || user?.email?.split("@")[0] || "My Schedule";
  const currentUserColorKey = profile?.schedule_color ?? null;

  const loadTeamSchedule = useCallback(async (start: string, end: string) => {
    const [dirRes, shiftsRes] = await Promise.all([
      supabase.rpc("get_staff_directory"),
      supabase
        .from("shifts")
        .select("*")
        .eq("is_active", true)
        .gte("shift_date", start)
        .lte("shift_date", end)
        .order("shift_date", { ascending: true })
        .order("start_time", { ascending: true }),
    ]);

    if (dirRes.error || shiftsRes.error) {
      const msg = formatAttendanceRpcError(dirRes.error ?? shiftsRes.error);
      setTeamError(msg);
      toast.error(msg);
      setLoadingTeam(false);
      return;
    }

    setTeamError(null);
    setStaffOptions(
      (dirRes.data ?? []).map((row) => ({
        id: row.id,
        fullName: row.full_name,
        scheduleColor: row.schedule_color ?? null,
      }))
    );
    setTeamShifts(shiftsRes.data ?? []);
    setLoadingTeam(false);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;

    const load = async () => {
      const [dirRes, shiftsRes] = await Promise.all([
        supabase.rpc("get_staff_directory"),
        supabase
          .from("shifts")
          .select("*")
          .eq("is_active", true)
          .gte("shift_date", week.start)
          .lte("shift_date", week.end)
          .order("shift_date", { ascending: true })
          .order("start_time", { ascending: true }),
      ]);

      if (!active) return;

      if (dirRes.error || shiftsRes.error) {
        const msg = formatAttendanceRpcError(dirRes.error ?? shiftsRes.error);
        setTeamError(msg);
        toast.error(msg);
        setLoadingTeam(false);
        return;
      }

      setTeamError(null);
      setStaffOptions(
        (dirRes.data ?? []).map((row) => ({
          id: row.id,
          fullName: row.full_name,
          scheduleColor: row.schedule_color ?? null,
        }))
      );
      setTeamShifts(shiftsRes.data ?? []);
      setLoadingTeam(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [isAdmin, week.start, week.end, reloadNonce]);

  const shiftsByCell = useMemo(() => {
    const map = new Map<string, ShiftRow[]>();
    for (const shift of teamShifts) {
      const key = shiftCellKey(shift.user_id, shift.shift_date);
      const list = map.get(key) ?? [];
      list.push(shift);
      map.set(key, list);
    }
    return map;
  }, [teamShifts]);

  const hoursByStaff = useMemo(() => {
    const map = new Map<string, number>();
    for (const shift of teamShifts) {
      const hrs = computeShiftDurationHours(shift.start_time, shift.end_time);
      map.set(shift.user_id, (map.get(shift.user_id) ?? 0) + hrs);
    }
    return map;
  }, [teamShifts]);

  const staffColorMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveStaffScheduleColor>>();
    for (const staff of staffOptions) {
      map.set(
        staff.id,
        resolveStaffScheduleColor(staff.id, staff.scheduleColor)
      );
    }
    return map;
  }, [staffOptions]);

  const timetableStaffEntries = useMemo(
    () =>
      staffOptions.map((staff) => ({
        id: staff.id,
        fullName: staff.fullName,
        persistedColor: staff.scheduleColor,
        color: resolveStaffScheduleColor(staff.id, staff.scheduleColor),
        totalHours: hoursByStaff.get(staff.id) ?? 0,
      })),
    [staffOptions, hoursByStaff]
  );

  const effectiveSelectedStaffId = useMemo(() => {
    if (!selectedStaffId) return null;
    return staffOptions.some((s) => s.id === selectedStaffId)
      ? selectedStaffId
      : null;
  }, [selectedStaffId, staffOptions]);

  const visibleStaffOptions = useMemo(
    () =>
      effectiveSelectedStaffId
        ? staffOptions.filter((s) => s.id === effectiveSelectedStaffId)
        : staffOptions,
    [staffOptions, effectiveSelectedStaffId]
  );

  const visibleTeamShifts = useMemo(
    () =>
      effectiveSelectedStaffId
        ? teamShifts.filter((shift) => shift.user_id === effectiveSelectedStaffId)
        : teamShifts,
    [teamShifts, effectiveSelectedStaffId]
  );

  const selectedStaffName = effectiveSelectedStaffId
    ? (staffOptions.find((s) => s.id === effectiveSelectedStaffId)?.fullName ??
      null)
    : null;

  const personalTotalHours = useMemo(
    () =>
      personalShifts.reduce(
        (sum, shift) =>
          sum + computeShiftDurationHours(shift.start_time, shift.end_time),
        0
      ),
    [personalShifts]
  );

  const openAddDialog = (
    targetUserId?: string,
    targetDate?: string,
    startTime: string = "09:00",
    endTime: string = "18:00"
  ) => {
    setEditingShift(null);
    setDefaultUserId(targetUserId ?? staffOptions[0]?.id ?? userId);
    setDefaultDate(targetDate ?? studioToday);
    setDefaultStartTime(startTime);
    setDefaultEndTime(endTime);
    setDialogOpen(true);
  };

  const openEditDialog = (shift: ShiftRow) => {
    setEditingShift(shift);
    setDefaultUserId(shift.user_id);
    setDefaultDate(shift.shift_date);
    setDialogOpen(true);
  };

  const handleSaved = async () => {
    setReloadNonce((n) => n + 1);
    if (isAdmin) {
      await loadTeamSchedule(week.start, week.end);
    }
  };

  const handleColorSaved = useCallback(
    async (targetUserId: string, colorKey: ScheduleColorKey | null) => {
      setStaffOptions((prev) =>
        prev.map((staff) =>
          staff.id === targetUserId
            ? { ...staff, scheduleColor: colorKey }
            : staff
        )
      );
      if (targetUserId === userId) {
        await refreshProfile();
      }
    },
    [userId, refreshProfile]
  );

  const handlePersonalShiftsChange = useCallback((rows: ShiftRow[]) => {
    setPersonalShifts(rows);
  }, []);

  const buildExportOptions = (): ScheduleExportOptions => {
    const viewingTeam = isAdmin && activeTab === "team";
    if (viewingTeam) {
      const legendEntries = effectiveSelectedStaffId
        ? timetableStaffEntries.filter((e) => e.id === effectiveSelectedStaffId)
        : timetableStaffEntries;

      return {
        title: "Weekly Shift Schedule",
        viewMode,
        weekStart: week.start,
        weekEnd: week.end,
        weekDates: week.dates,
        studioToday,
        filterLabel: selectedStaffName
          ? `Filtered: ${selectedStaffName}`
          : undefined,
        shifts: visibleTeamShifts,
        staffLegend: legendEntries.map((entry) => ({
          id: entry.id,
          fullName: entry.fullName,
          color: entry.color,
          totalHours: entry.totalHours,
        })),
        filenamePrefix: "24-studios-schedule",
      };
    }

    const personalColor = resolveStaffScheduleColor(
      userId,
      currentUserColorKey
    );
    return {
      title: `${currentUserName} — Weekly Schedule`,
      viewMode,
      weekStart: week.start,
      weekEnd: week.end,
      weekDates: week.dates,
      studioToday,
      shifts: personalShifts,
      staffLegend: [
        {
          id: userId,
          fullName: currentUserName,
          color: personalColor,
          totalHours: personalTotalHours,
        },
      ],
      filenamePrefix: `24-studios-schedule-${currentUserName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    };
  };

  const handleExport = async (format: "png" | "pdf") => {
    if (exportingFormat !== null) return;
    setExportingFormat(format);
    try {
      const options = buildExportOptions();
      if (format === "png") {
        await exportWeeklySchedulePng(options);
        toast.success("Schedule PNG downloaded.");
      } else {
        await exportWeeklySchedulePdf(options);
        toast.success("Schedule PDF downloaded.");
      }
    } catch {
      toast.error(`Failed to export schedule ${format.toUpperCase()}.`);
    } finally {
      setExportingFormat(null);
    }
  };

  const isViewingTeam = isAdmin && activeTab === "team";
  const exportDisabled =
    exportingFormat !== null ||
    (isViewingTeam && (loadingTeam || staffOptions.length === 0));

  const weekNavigator = (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (isAdmin) setLoadingTeam(true);
              setAnchorDate((prev) => addDaysYmd(prev, -7));
            }}
            aria-label="Previous week"
            className="min-h-10 rounded-md border-[#E5E5E3] bg-card px-2.5 text-foreground hover:bg-secondary"
          >
            <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (isAdmin) setLoadingTeam(true);
              setAnchorDate(studioToday);
            }}
            className="min-h-10 rounded-md border-[#E5E5E3] bg-card px-3.5 text-xs font-medium text-foreground hover:bg-secondary"
          >
            This Week
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (isAdmin) setLoadingTeam(true);
              setAnchorDate((prev) => addDaysYmd(prev, 7));
            }}
            aria-label="Next week"
            className="min-h-10 rounded-md border-[#E5E5E3] bg-card px-2.5 text-foreground hover:bg-secondary"
          >
            <ChevronRight className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </div>

        <span className="px-1 text-xs font-medium text-foreground tabular-nums">
          {formatStudioDate(week.start)} – {formatStudioDate(week.end)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Matrix | Timeline Segmented Toggle */}
        <div
          role="group"
          aria-label="Schedule view mode"
          className="inline-flex rounded-md border border-[#E5E5E3] bg-card p-0.5"
        >
          <button
            type="button"
            onClick={() => setViewMode("matrix")}
            aria-pressed={viewMode === "matrix"}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-[4px] px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              viewMode === "matrix"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground"
            )}
          >
            <LayoutGrid className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            Matrix
          </button>
          <button
            type="button"
            onClick={() => setViewMode("timeline")}
            aria-pressed={viewMode === "timeline"}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-[4px] px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              viewMode === "timeline"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground"
            )}
          >
            <GanttChart className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            Timeline
          </button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={exportDisabled}
          onClick={() => void handleExport("png")}
          className="min-h-10 rounded-md border-[#E5E5E3] bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
        >
          {exportingFormat === "png" ? (
            <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Download className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          )}
          Export PNG
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={exportDisabled}
          onClick={() => void handleExport("pdf")}
          className="min-h-10 rounded-md border-[#E5E5E3] bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
        >
          {exportingFormat === "pdf" ? (
            <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <FileText className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          )}
          Export PDF
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (isAdmin) setLoadingTeam(true);
            setReloadNonce((n) => n + 1);
          }}
          className="min-h-10 rounded-md border-[#E5E5E3] bg-card px-3 text-xs text-foreground hover:bg-secondary"
        >
          <RefreshCw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          Refresh
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="SCHEDULING"
        title="Weekly Shifts"
        subtitle={
          isAdmin
            ? "Plan Mon–Sun studio coverage, personal staff colors, and shift windows (Asia/Manila)."
            : "Your scheduled Mon–Sun shifts and role assignments (Asia/Manila)."
        }
        actions={
          isAdmin ? (
            <Button
              type="button"
              onClick={() => openAddDialog()}
              className="min-h-11 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-[#75171A]"
            >
              <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Add Shift
            </Button>
          ) : undefined
        }
      />

      {!isAdmin ? (
        <div className="space-y-4">
          {weekNavigator}
          {userId && (
            <PersonalScheduleView
              userId={userId}
              staffName={currentUserName}
              scheduleColor={currentUserColorKey}
              viewMode={viewMode}
              weekDates={week.dates}
              weekStart={week.start}
              weekEnd={week.end}
              studioToday={studioToday}
              refreshKey={reloadNonce}
              onShiftsChange={handlePersonalShiftsChange}
            />
          )}
        </div>
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-4">
          <div className="border-b border-[#E5E5E3]">
            <TabsList variant="line" className="gap-4">
              <TabsTrigger value="team" className="min-h-10 px-1 pb-2.5 text-sm">
                Team Schedule
              </TabsTrigger>
              <TabsTrigger value="mine" className="min-h-10 px-1 pb-2.5 text-sm">
                My Schedule
              </TabsTrigger>
            </TabsList>
          </div>

          {weekNavigator}

          <TabsContent value="team" className="space-y-4">
            {loadingTeam ? (
              <Card className="flex items-center justify-center gap-2 rounded-md border border-[#E5E5E3] bg-card py-16 text-sm text-muted-foreground shadow-none">
                <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                <span>Loading weekly schedule...</span>
              </Card>
            ) : teamError ? (
              <Card className="rounded-md border border-status-danger-border bg-status-danger-subtle p-4 text-sm text-destructive shadow-none">
                {teamError}
              </Card>
            ) : staffOptions.length === 0 ? (
              <Card className="rounded-md border border-[#E5E5E3] bg-card px-6 py-14 text-center text-sm text-muted-foreground shadow-none">
                No active staff profiles found yet. Activate staff accounts in Staff & Access.
              </Card>
            ) : (
              <>
                {/* Interactive Staff Legend Filter Bar */}
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#E5E5E3] bg-card px-3 py-2.5">
                  <span className="mr-0.5 text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    Legend
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedStaffId(null)}
                    aria-pressed={effectiveSelectedStaffId === null}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-md border px-3.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none",
                      effectiveSelectedStaffId === null
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-[#E5E5E3] bg-background text-foreground hover:bg-secondary"
                    )}
                  >
                    All
                  </button>
                  {timetableStaffEntries.map((entry) => {
                    const isSelected = effectiveSelectedStaffId === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className={cn(
                          "inline-flex min-h-11 items-center rounded-md border pl-1.5 transition-colors",
                          isSelected
                            ? "border-primary bg-brand-subtle/60"
                            : "border-[#E5E5E3] bg-secondary/35 hover:bg-secondary/70"
                        )}
                      >
                        <StaffColorPicker
                          userId={entry.id}
                          fullName={entry.fullName}
                          persistedColor={entry.persistedColor}
                          resolvedColor={entry.color}
                          size="sm"
                          onSaved={(nextKey) =>
                            handleColorSaved(entry.id, nextKey)
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedStaffId((prev) =>
                              prev === entry.id ? null : entry.id
                            )
                          }
                          aria-pressed={isSelected}
                          className="inline-flex min-h-11 items-center gap-1.5 pr-3 pl-1 text-xs focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
                        >
                          <span
                            className={cn(
                              "font-medium",
                              isSelected ? "font-semibold text-brand" : "text-foreground"
                            )}
                          >
                            {entry.fullName}
                          </span>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {formatHours(entry.totalHours)}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>

                {viewMode === "timeline" ? (
                  <HorizontalTimeline
                    weekDates={week.dates}
                    studioToday={studioToday}
                    shifts={visibleTeamShifts}
                    boundsShifts={teamShifts}
                    staffEntries={timetableStaffEntries}
                    interactive
                    onEditShift={openEditDialog}
                    onAddShiftForDate={(date) =>
                      openAddDialog(
                        effectiveSelectedStaffId ?? undefined,
                        date
                      )
                    }
                  />
                ) : (
                  <>
                    {/* Desktop / Tablet Matrix Grid */}
                    <Card className="hidden gap-0 overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-none md:block">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[940px] border-collapse text-left text-sm">
                          <thead>
                            <tr className="border-b border-[#E5E5E3] bg-secondary/70">
                              <th className="sticky left-0 z-10 w-52 border-r border-[#E5E5E3] bg-secondary px-3.5 py-3 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                                Staff
                              </th>
                              {week.dates.map((date) => {
                                const short = formatStudioShortDay(date);
                                const isToday = date === studioToday;
                                return (
                                  <th
                                    key={date}
                                    className={cn(
                                      "min-w-[122px] border-r border-[#E5E5E3] px-2.5 py-2.5 text-left",
                                      isToday && "bg-brand-subtle/40"
                                    )}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span
                                        className={cn(
                                          "text-[11px] font-semibold tracking-[0.08em] uppercase",
                                          isToday ? "text-brand" : "text-muted-foreground"
                                        )}
                                      >
                                        {short.weekday}
                                      </span>
                                      {isToday && (
                                        <span className="text-[9px] font-semibold tracking-wider text-brand uppercase">
                                          Today
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs font-semibold text-foreground">
                                      {short.monthDay}
                                    </div>
                                  </th>
                                );
                              })}
                              <th className="w-24 px-3 py-3 text-right text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                                Hrs
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {visibleStaffOptions.map((staff) => {
                          const weeklyHrs = hoursByStaff.get(staff.id) ?? 0;
                          const color =
                            staffColorMap.get(staff.id) ??
                            resolveStaffScheduleColor(
                              staff.id,
                              staff.scheduleColor
                            );

                          return (
                            <tr
                              key={staff.id}
                              className="border-b border-[#E5E5E3] last:border-b-0"
                            >
                              <td className="sticky left-0 z-10 border-r border-[#E5E5E3] bg-card px-2.5 py-2.5 align-top">
                                <div className="flex items-center gap-1.5">
                                  <StaffColorPicker
                                    userId={staff.id}
                                    fullName={staff.fullName}
                                    persistedColor={staff.scheduleColor}
                                    resolvedColor={color}
                                    onSaved={(nextKey) =>
                                      handleColorSaved(staff.id, nextKey)
                                    }
                                  />
                                  <p className="min-w-0 truncate text-sm font-semibold text-foreground">
                                    {staff.fullName}
                                  </p>
                                </div>
                              </td>

                              {week.dates.map((date) => {
                                const cellShifts =
                                  shiftsByCell.get(shiftCellKey(staff.id, date)) ??
                                  [];
                                const isToday = date === studioToday;

                                return (
                                  <td
                                    key={date}
                                    className={cn(
                                      "group border-r border-[#E5E5E3] p-1.5 align-top",
                                      isToday && "bg-brand-subtle/15"
                                    )}
                                  >
                                    {cellShifts.length === 0 ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openAddDialog(staff.id, date)
                                        }
                                        className="flex min-h-[68px] w-full items-center justify-center rounded-md text-[11px] font-medium text-muted-foreground/80 transition-colors hover:bg-secondary/65 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                      >
                                        <span className="inline-flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-60">
                                          <Plus
                                            className="size-3"
                                            strokeWidth={1.75}
                                            aria-hidden="true"
                                          />
                                          Add
                                        </span>
                                      </button>
                                    ) : (
                                      <div className="flex min-h-[68px] flex-col gap-1.5">
                                        {cellShifts.map((shift) => (
                                          <button
                                            key={shift.id}
                                            type="button"
                                            onClick={() => openEditDialog(shift)}
                                            className="w-full rounded-[5px] border border-l-[3px] px-2.5 py-2 text-left transition-shadow hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                            style={{
                                              backgroundColor: color.bg,
                                              borderColor: color.border,
                                              borderLeftColor: color.accent,
                                            }}
                                          >
                                            <p className="text-[11px] font-semibold text-[#111111] tabular-nums">
                                              {formatSqlTime(shift.start_time)} –{" "}
                                              {formatSqlTime(shift.end_time)}
                                            </p>
                                            <p
                                              className="mt-0.5 truncate text-[10px] font-medium"
                                              style={{ color: color.text }}
                                            >
                                              {shift.role_label}
                                            </p>
                                          </button>
                                        ))}

                                        <button
                                          type="button"
                                          onClick={() =>
                                            openAddDialog(staff.id, date)
                                          }
                                          className="inline-flex min-h-6 w-fit items-center gap-0.5 rounded px-1.5 text-[10px] font-medium text-muted-foreground opacity-0 transition-opacity hover:bg-secondary hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [@media(hover:none)]:opacity-70"
                                        >
                                          <Plus
                                            className="size-2.5"
                                            strokeWidth={2}
                                            aria-hidden="true"
                                          />
                                          Add another
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                );
                              })}

                              <td className="px-3 py-3 text-right align-top font-semibold text-foreground tabular-nums">
                                {formatHours(weeklyHrs)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </Card>

                {/* Mobile Stacked Fallback (< 768px) */}
                <div className="space-y-3 md:hidden">
                  {week.dates.map((date) => {
                    const short = formatStudioShortDay(date);
                    const isToday = date === studioToday;
                    const dayItems = visibleStaffOptions.flatMap((staff) =>
                      (shiftsByCell.get(shiftCellKey(staff.id, date)) ?? []).map(
                        (shift) => ({ staff, shift })
                      )
                    );

                    return (
                      <Card
                        key={date}
                        className={cn(
                          "gap-3 rounded-md border p-4 shadow-none",
                          isToday
                            ? "border-brand-border bg-brand-subtle/25"
                            : "border-[#E5E5E3] bg-card"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-[#E5E5E3] pb-2">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-foreground">
                              {short.shortDate}
                            </p>
                            {isToday && (
                              <Badge
                                variant="outline"
                                className="rounded-md border-brand-border bg-card px-1.5 py-0 text-[10px] font-semibold text-brand uppercase"
                              >
                                Today
                              </Badge>
                            )}
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openAddDialog(undefined, date)}
                            className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-3 text-xs text-foreground hover:bg-secondary"
                          >
                            <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                            Add
                          </Button>
                        </div>

                        {dayItems.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            No shifts assigned
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {dayItems.map(({ staff, shift }) => {
                              const color =
                                staffColorMap.get(staff.id) ??
                                resolveStaffScheduleColor(
                                  staff.id,
                                  staff.scheduleColor
                                );
                              return (
                                <button
                                  key={shift.id}
                                  type="button"
                                  onClick={() => openEditDialog(shift)}
                                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-l-[3px] px-3 py-2 text-left transition-shadow hover:shadow-xs"
                                  style={{
                                    backgroundColor: color.bg,
                                    borderColor: color.border,
                                    borderLeftColor: color.accent,
                                  }}
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-[#111111]">
                                      {staff.fullName}
                                    </p>
                                    <p
                                      className="text-[11px] font-medium"
                                      style={{ color: color.text }}
                                    >
                                      {shift.role_label}
                                    </p>
                                  </div>
                                  <div className="shrink-0 text-right">
                                    <p className="text-xs font-semibold text-[#111111] tabular-nums">
                                      {formatSqlTime(shift.start_time)} –{" "}
                                      {formatSqlTime(shift.end_time)}
                                    </p>
                                    <p className="text-[10px] text-[#111111]/70 tabular-nums">
                                      {formatHours(
                                        computeShiftDurationHours(
                                          shift.start_time,
                                          shift.end_time
                                        )
                                      )}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
                  </>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="mine">
            {userId && (
              <PersonalScheduleView
                userId={userId}
                staffName={currentUserName}
                scheduleColor={currentUserColorKey}
                viewMode={viewMode}
                weekDates={week.dates}
                weekStart={week.start}
                weekEnd={week.end}
                studioToday={studioToday}
                refreshKey={reloadNonce}
                onShiftsChange={handlePersonalShiftsChange}
              />
            )}
          </TabsContent>
        </Tabs>
      )}

      {isAdmin && userId && (
        <ShiftFormDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          adminUserId={userId}
          staffOptions={staffOptions}
          editingShift={editingShift}
          defaultUserId={defaultUserId}
          defaultDate={defaultDate}
          defaultStartTime={defaultStartTime}
          defaultEndTime={defaultEndTime}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
