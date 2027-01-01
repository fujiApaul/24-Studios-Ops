import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Clock,
  Loader2,
  LogIn,
  LogOut,
  WifiOff,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  detectClockSource,
  formatAttendanceRpcError,
  type TimeLogRow,
} from "@/features/attendance/types";
import { useAuth } from "@/hooks/useAuth";
import {
  formatElapsedTimer,
  formatHours,
  formatMinutesAsDuration,
  formatStudioDate,
  formatStudioTime,
  getStudioToday,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";

interface ClockCardProps {
  onClockChange?: () => void | Promise<void>;
  onOpenAdminFix?: (workDate: string) => void;
  refreshKey?: number;
}

interface ClockSnapshot {
  openLog: TimeLogRow | null;
  todayLogs: TimeLogRow[];
  halfDayMinHours: number;
  fullDayMinHours: number;
}

export function ClockCard({
  onClockChange,
  onOpenAdminFix,
  refreshKey = 0,
}: ClockCardProps) {
  const { user, isAdmin } = useAuth();
  const isOnline = useOnlineStatus();

  const [snapshot, setSnapshot] = useState<ClockSnapshot>({
    openLog: null,
    todayLogs: [],
    halfDayMinHours: 3,
    fullDayMinHours: 6,
  });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [breakMinsInput, setBreakMinsInput] = useState("0");
  const [priorCloseBreakInput, setPriorCloseBreakInput] = useState("0");
  const [priorCloseOpen, setPriorCloseOpen] = useState(false);
  const [clockConfirmMode, setClockConfirmMode] = useState<"in" | "out" | null>(
    null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [loadError, setLoadError] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const userId = user?.id ?? null;

  const fetchClockState = useCallback(async (uid: string) => {
    const today = getStudioToday();
    const [openRes, todayRes, settingsRes] = await Promise.all([
      supabase
        .from("time_logs")
        .select("*")
        .eq("user_id", uid)
        .is("clock_out", null)
        .order("clock_in", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("time_logs")
        .select("*")
        .eq("user_id", uid)
        .eq("work_date", today)
        .order("clock_in", { ascending: true }),
      supabase
        .from("studio_settings")
        .select("half_day_min_hours, full_day_min_hours")
        .eq("id", 1)
        .maybeSingle(),
    ]);

    if (openRes.error || todayRes.error) {
      const msg = formatAttendanceRpcError(openRes.error ?? todayRes.error);
      setLoadError(msg);
      setLoading(false);
      return;
    }

    setLoadError(null);
    setSnapshot({
      openLog: openRes.data ?? null,
      todayLogs: todayRes.data ?? [],
      halfDayMinHours: Number(settingsRes.data?.half_day_min_hours ?? 3),
      fullDayMinHours: Number(settingsRes.data?.full_day_min_hours ?? 6),
    });
    setNowMs(Date.now());
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const today = getStudioToday();

    const load = async () => {
      const [openRes, todayRes, settingsRes] = await Promise.all([
        supabase
          .from("time_logs")
          .select("*")
          .eq("user_id", userId)
          .is("clock_out", null)
          .order("clock_in", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("time_logs")
          .select("*")
          .eq("user_id", userId)
          .eq("work_date", today)
          .order("clock_in", { ascending: true }),
        supabase
          .from("studio_settings")
          .select("half_day_min_hours, full_day_min_hours")
          .eq("id", 1)
          .maybeSingle(),
      ]);

      if (!active) return;

      if (openRes.error || todayRes.error) {
        setLoadError(formatAttendanceRpcError(openRes.error ?? todayRes.error));
        setLoading(false);
        return;
      }

      setLoadError(null);
      setSnapshot({
        openLog: openRes.data ?? null,
        todayLogs: todayRes.data ?? [],
        halfDayMinHours: Number(settingsRes.data?.half_day_min_hours ?? 3),
        fullDayMinHours: Number(settingsRes.data?.full_day_min_hours ?? 6),
      });
      setNowMs(Date.now());
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [userId, refreshKey]);

  const openLog = snapshot.openLog;

  useEffect(() => {
    if (!openLog && clockConfirmMode === null) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [openLog, clockConfirmMode]);

  const studioToday = getStudioToday();
  const isPriorDateOpen = Boolean(openLog && openLog.work_date < studioToday);

  const elapsedSeconds = useMemo(() => {
    if (!openLog) return 0;
    const startMs = new Date(openLog.clock_in).getTime();
    if (Number.isNaN(startMs)) return 0;
    return Math.max(0, Math.floor((nowMs - startMs) / 1000));
  }, [openLog, nowMs]);

  const todayClosedMinutes = useMemo(() => {
    return snapshot.todayLogs.reduce((acc, log) => {
      if (!log.clock_out) return acc;
      const inMs = new Date(log.clock_in).getTime();
      const outMs = new Date(log.clock_out).getTime();
      if (Number.isNaN(inMs) || Number.isNaN(outMs) || outMs <= inMs) return acc;
      const net = (outMs - inMs) / 60000 - log.break_mins;
      return acc + Math.max(0, net);
    }, 0);
  }, [snapshot.todayLogs]);

  const todayClosedHours = todayClosedMinutes / 60;

  const handleRequestClockIn = () => {
    if (!isOnline) {
      toast.error("You are offline. Reconnect before clocking in.");
      return;
    }
    setNowMs(Date.now());
    setClockConfirmMode("in");
  };

  const handleRequestClockOut = () => {
    if (!isOnline) {
      toast.error("You are offline. Reconnect before clocking out.");
      return;
    }
    const parsedBreak = Number(
      breakMinsInput.trim() === "" ? "0" : breakMinsInput
    );
    if (!Number.isInteger(parsedBreak) || parsedBreak < 0) {
      toast.error("Break minutes must be a whole number (0 or greater).");
      return;
    }
    setNowMs(Date.now());
    setClockConfirmMode("out");
  };

  const handleConfirmClockIn = async () => {
    if (!userId || submittingRef.current) return;
    if (!isOnline) {
      throw new Error("You are offline. Reconnect before clocking in.");
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const { error } = await supabase.rpc("clock_in", {
        p_source: detectClockSource(),
      });

      if (error) {
        await fetchClockState(userId);
        throw new Error(formatAttendanceRpcError(error));
      }

      toast.success("Clocked in. Shift timer started.");
      setBreakMinsInput("0");
      await fetchClockState(userId);
      await onClockChange?.();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleConfirmClockOut = async () => {
    if (!userId || submittingRef.current) return;
    if (!isOnline) {
      throw new Error("You are offline. Reconnect before clocking out.");
    }

    const parsedBreak = Number(
      breakMinsInput.trim() === "" ? "0" : breakMinsInput
    );
    if (!Number.isInteger(parsedBreak) || parsedBreak < 0) {
      throw new Error("Break minutes must be a whole number (0 or greater).");
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const { error } = await supabase.rpc("clock_out", {
        p_break_mins: parsedBreak,
      });

      if (error) {
        await fetchClockState(userId);
        throw new Error(formatAttendanceRpcError(error));
      }

      toast.success("Clocked out. Worked hours saved.");
      setBreakMinsInput("0");
      setPriorCloseBreakInput("0");
      await fetchClockState(userId);
      await onClockChange?.();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const parsedBreakMins = Number(
    breakMinsInput.trim() === "" ? "0" : breakMinsInput
  );
  const validBreakMins =
    Number.isInteger(parsedBreakMins) && parsedBreakMins > 0
      ? parsedBreakMins
      : 0;
  const liveManilaTime = formatStudioTime(new Date(nowMs).toISOString());
  const elapsedMinutes = Math.floor(elapsedSeconds / 60);

  const handleClockOut = async (rawBreakValue: string): Promise<boolean> => {
    if (!userId || submittingRef.current) return false;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before clocking out.");
      return false;
    }

    const parsedBreak = Number(rawBreakValue.trim() === "" ? "0" : rawBreakValue);
    if (!Number.isInteger(parsedBreak) || parsedBreak < 0) {
      toast.error("Break minutes must be a whole number (0 or greater).");
      return false;
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const { error } = await supabase.rpc("clock_out", {
        p_break_mins: parsedBreak,
      });

      if (error) {
        toast.error(formatAttendanceRpcError(error));
        await fetchClockState(userId);
        return false;
      }

      toast.success("Clocked out. Worked hours saved.");
      setBreakMinsInput("0");
      setPriorCloseBreakInput("0");
      await fetchClockState(userId);
      await onClockChange?.();
      return true;
    } catch {
      toast.error("Unable to clock out right now. Please try again.");
      await fetchClockState(userId);
      return false;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <Card className="gap-0 overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 shadow-none">
        {!isOnline && (
          <div className="flex items-center gap-2 border-b border-status-danger-border bg-status-danger-subtle px-4 py-2.5 text-xs font-medium text-status-danger sm:px-6">
            <WifiOff className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>
              Offline — clock-in and clock-out are paused until your connection returns.
            </span>
          </div>
        )}

        {isPriorDateOpen && openLog && (
          <div className="border-b border-status-warning-border bg-status-warning-subtle px-4 py-3.5 sm:px-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 size-4 shrink-0 text-status-warning"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <div className="min-w-0 text-sm text-foreground">
                  <p className="font-semibold text-status-warning">
                    Unclosed shift from {formatStudioDate(openLog.work_date)}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-foreground/85">
                    You clocked in at{" "}
                    <span className="font-semibold tabular-nums">
                      {formatStudioTime(openLog.clock_in)}
                    </span>{" "}
                    (Manila time) and never clocked out. Do not close blindly if you finished
                    earlier — ask an admin to record your exact clock-out time, or confirm closing
                    now at current server time.
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {isAdmin && onOpenAdminFix && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onOpenAdminFix(openLog.work_date)}
                    className="min-h-11 rounded-md border-status-warning-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-secondary"
                  >
                    <Wrench className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Edit Log in Grid
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={!isOnline || submitting}
                  onClick={() => setPriorCloseOpen(true)}
                  className="min-h-11 rounded-md border-status-danger-border bg-card px-3.5 text-xs font-semibold text-destructive hover:bg-status-danger-subtle"
                >
                  Close Shift Now
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-5 p-4 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                Studio Time Clock · Asia/Manila
              </span>
              {loading ? null : openLog ? (
                <Badge
                  variant="outline"
                  className={
                    isPriorDateOpen
                      ? "rounded-md border-status-warning-border bg-status-warning-subtle px-2 py-0.5 text-[10px] font-semibold tracking-wider text-status-warning uppercase"
                      : "rounded-md border-status-success-border bg-status-success-subtle px-2 py-0.5 text-[10px] font-semibold tracking-wider text-status-success uppercase"
                  }
                >
                  {isPriorDateOpen ? "Unclosed Prior Shift" : "Clocked In"}
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="rounded-md border-[#E5E5E3] bg-secondary px-2 py-0.5 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase"
                >
                  Clocked Out
                </Badge>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                <span>Checking your current shift status...</span>
              </div>
            ) : loadError ? (
              <p className="text-sm text-destructive">{loadError}</p>
            ) : openLog ? (
              <div className="space-y-1">
                <p
                  className="text-3xl font-semibold tracking-tight text-foreground tabular-nums sm:text-4xl"
                  aria-live="off"
                >
                  {formatElapsedTimer(elapsedSeconds)}
                </p>
                <p className="text-xs text-muted-foreground">
                  Started{" "}
                  <span className="font-medium text-foreground tabular-nums">
                    {formatStudioTime(openLog.clock_in)}
                  </span>{" "}
                  on {formatStudioDate(openLog.work_date)}
                  {todayClosedHours > 0 && !isPriorDateOpen && (
                    <>
                      {" · "}Earlier today:{" "}
                      <span className="font-medium text-foreground tabular-nums">
                        {formatHours(todayClosedHours)}
                      </span>
                    </>
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-xl font-semibold text-foreground sm:text-2xl">
                  Ready to clock in
                </p>
                <p className="text-xs text-muted-foreground">
                  {snapshot.todayLogs.length > 0 ? (
                    <>
                      Today ({formatStudioDate(studioToday)}):{" "}
                      <span className="font-medium text-foreground tabular-nums">
                        {snapshot.todayLogs.length}{" "}
                        {snapshot.todayLogs.length === 1 ? "punch" : "punches"}
                      </span>{" "}
                      ·{" "}
                      <span className="font-medium text-foreground tabular-nums">
                        {formatHours(todayClosedHours)}
                      </span>{" "}
                      logged
                    </>
                  ) : (
                    <>
                      Today is {formatStudioDate(studioToday)}. Timestamps are stamped by the
                      studio server.
                    </>
                  )}{" "}
                  · Thresholds:{" "}
                  <span className="tabular-nums">{snapshot.halfDayMinHours.toFixed(1)}h</span> half /{" "}
                  <span className="tabular-nums">{snapshot.fullDayMinHours.toFixed(1)}h</span> full
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end lg:shrink-0">
            {!loading && openLog && !isPriorDateOpen && (
              <div className="w-full sm:w-28">
                <Label
                  htmlFor="clock-break-mins"
                  className="mb-1.5 block text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
                >
                  Break (mins)
                </Label>
                <Input
                  id="clock-break-mins"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={breakMinsInput}
                  onChange={(e) => setBreakMinsInput(e.target.value)}
                  disabled={submitting || !isOnline}
                  className="h-11 rounded-md border-[#E5E5E3] bg-card text-sm tabular-nums"
                />
              </div>
            )}

            {!loading && openLog ? (
              isPriorDateOpen ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Clock className="size-4 shrink-0 text-status-warning" strokeWidth={1.75} aria-hidden="true" />
                  <span>Resolve prior shift above before starting today.</span>
                </div>
              ) : (
                <Button
                  type="button"
                  onClick={handleRequestClockOut}
                  disabled={submitting || !isOnline}
                  className="min-h-11 w-full rounded-md bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-[#75171A] sm:w-auto"
                >
                  {submitting ? (
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <LogOut className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  {submitting ? "Clocking Out..." : "Clock Out"}
                </Button>
              )
            ) : (
              <Button
                type="button"
                onClick={handleRequestClockIn}
                disabled={loading || submitting || !isOnline}
                className="min-h-11 w-full rounded-md bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-[#75171A] sm:w-auto"
              >
                {submitting ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <LogIn className="size-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                {submitting ? "Clocking In..." : "Clock In"}
              </Button>
            )}
          </div>
        </div>
      </Card>

      <ConfirmActionDialog
        open={clockConfirmMode === "in"}
        onOpenChange={(open) => {
          if (!open) setClockConfirmMode(null);
        }}
        title="Clock In"
        confirmLabel="Confirm Clock In"
        tone="primary"
        onConfirm={handleConfirmClockIn}
        description={
          <>
            <p>
              Clock in now at{" "}
              <span className="font-semibold text-foreground tabular-nums">
                {liveManilaTime} PHT
              </span>
              ?
            </p>
            <p className="text-xs text-muted-foreground">
              The exact timestamp is recorded by the studio server in
              Asia/Manila time.
            </p>
          </>
        }
      />

      <ConfirmActionDialog
        open={clockConfirmMode === "out" && openLog !== null}
        onOpenChange={(open) => {
          if (!open) setClockConfirmMode(null);
        }}
        title="Clock Out"
        confirmLabel="Confirm Clock Out"
        tone="primary"
        onConfirm={handleConfirmClockOut}
        description={
          openLog ? (
            <>
              <p>
                Clock out at{" "}
                <span className="font-semibold text-foreground tabular-nums">
                  {liveManilaTime} PHT
                </span>
                ?
              </p>
              <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2 text-xs text-foreground tabular-nums">
                Started {formatStudioTime(openLog.clock_in)} · Elapsed{" "}
                {formatMinutesAsDuration(elapsedMinutes)}
                {validBreakMins > 0 ? ` · Break ${validBreakMins}m` : ""}
              </div>
              <p className="text-xs text-muted-foreground">
                Closing a shift requires an Admin to edit clock times later.
              </p>
            </>
          ) : null
        }
      />

      <Dialog open={priorCloseOpen} onOpenChange={setPriorCloseOpen}>
        <DialogContent className="rounded-md border border-[#E5E5E3] bg-card shadow-xs sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-semibold text-foreground">
              Close Unclosed Prior Shift?
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {openLog
                ? `This stamps the current server time as clock-out for your open shift from ${formatStudioDate(openLog.work_date)} (${formatStudioTime(openLog.clock_in)}). If you actually ended earlier, ask an admin to edit the exact time instead.`
                : "This stamps the current server time as clock-out."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5 py-2">
            <Label
              htmlFor="prior-close-break"
              className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
            >
              Break Minutes (optional)
            </Label>
            <Input
              id="prior-close-break"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={priorCloseBreakInput}
              onChange={(e) => setPriorCloseBreakInput(e.target.value)}
              disabled={submitting}
              className="h-11 rounded-md border-[#E5E5E3] bg-card text-sm tabular-nums"
            />
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => setPriorCloseOpen(false)}
              className="min-h-11 rounded-md border-[#E5E5E3] bg-card text-foreground hover:bg-secondary"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={submitting || !isOnline}
              onClick={() => {
                void handleClockOut(priorCloseBreakInput).then((ok) => {
                  if (ok) setPriorCloseOpen(false);
                });
              }}
              className="min-h-11 rounded-md bg-destructive text-white hover:bg-[#B91C1C]"
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : null}
              {submitting ? "Closing..." : "Confirm Close Now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
