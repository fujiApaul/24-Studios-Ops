import { useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Check, Loader2, Pencil, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  HOLIDAY_MULTIPLIER_PRESETS,
  OVERRIDE_STATUS_OPTIONS,
  computeEffectiveCredit,
  formatAttendanceRpcError,
  getAttendanceStatusMeta,
  getOverrideOption,
  isAttendanceOverrideStatus,
  type AttendanceOverrideRow,
  type AttendanceOverrideStatus,
  type DailyAttendanceSummaryRow,
  type TimeLogRow,
} from "@/features/attendance/types";
import {
  formatDayCredit,
  formatHours,
  formatStudioDate,
  formatStudioDateTime,
  formatStudioTime,
  getStudioToday,
  studioDateTimeLocalToIso,
  toStudioDateTimeLocalValue,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

export interface SelectedAttendanceCell {
  userId: string;
  fullName: string;
  workDate: string;
}

interface AttendanceCellSheetProps {
  cell: SelectedAttendanceCell | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  summary: DailyAttendanceSummaryRow | null;
  overrideRow: AttendanceOverrideRow | null;
  logs: TimeLogRow[];
  onSaved: () => Promise<void>;
}

interface SheetBodyProps {
  cell: SelectedAttendanceCell;
  summary: DailyAttendanceSummaryRow | null;
  overrideRow: AttendanceOverrideRow | null;
  logs: TimeLogRow[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}

function defaultCloseLocalForDate(workDate: string): string {
  const today = getStudioToday();
  if (workDate < today) {
    return `${workDate}T18:00`;
  }
  return toStudioDateTimeLocalValue(new Date());
}

function AttendanceCellSheetBody({
  cell,
  summary,
  overrideRow,
  logs,
  onSaved,
  onClose,
}: SheetBodyProps) {
  const isOnline = useOnlineStatus();

  const initialStatus: AttendanceOverrideStatus =
    overrideRow && isAttendanceOverrideStatus(overrideRow.status)
      ? overrideRow.status
      : "paid_leave";

  const initialOption = getOverrideOption(initialStatus);

  const [status, setStatus] = useState<AttendanceOverrideStatus>(initialStatus);
  const [dayCredit, setDayCredit] = useState<string>(
    overrideRow
      ? Number(overrideRow.day_credit).toFixed(2)
      : initialOption.defaultCredit.toFixed(2)
  );
  const [multiplier, setMultiplier] = useState<string>(
    overrideRow
      ? Number(overrideRow.multiplier).toFixed(2)
      : initialOption.defaultMultiplier.toFixed(2)
  );
  const [note, setNote] = useState<string>(overrideRow?.note ?? "");
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [savingOverride, setSavingOverride] = useState(false);

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearReason, setClearReason] = useState("");
  const [clearingOverride, setClearingOverride] = useState(false);

  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editClockIn, setEditClockIn] = useState("");
  const [editClockOut, setEditClockOut] = useState("");
  const [editBreakMins, setEditBreakMins] = useState("0");
  const [editReason, setEditReason] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingLog, setSavingLog] = useState(false);

  const overrideLockRef = useRef(false);
  const clearLockRef = useRef(false);
  const logLockRef = useRef(false);

  const parsedCredit = Number(dayCredit);
  const parsedMultiplier = Number(multiplier);
  const previewEffectiveCredit = computeEffectiveCredit(
    Number.isFinite(parsedCredit) ? parsedCredit : 0,
    Number.isFinite(parsedMultiplier) ? parsedMultiplier : 1
  );

  const currentMeta = summary
    ? getAttendanceStatusMeta(summary.derived_status, summary.is_override)
    : null;

  const handleStatusChange = (nextVal: string) => {
    if (!isAttendanceOverrideStatus(nextVal)) return;
    const opt = getOverrideOption(nextVal);
    setStatus(nextVal);
    setDayCredit(opt.defaultCredit.toFixed(2));
    setMultiplier(opt.defaultMultiplier.toFixed(2));
    setOverrideError(null);
  };

  const handleSaveOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (overrideLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before saving overrides.");
      return;
    }

    const creditVal = Number(dayCredit);
    const multVal = Number(multiplier);

    if (!Number.isFinite(creditVal) || creditVal < 0 || creditVal > 9.99) {
      setOverrideError("Day credit must be between 0.00 and 9.99.");
      return;
    }
    if (!Number.isFinite(multVal) || multVal < 0 || multVal > 9.99) {
      setOverrideError("Multiplier must be between 0.00 and 9.99.");
      return;
    }
    if (note.trim().length === 0) {
      setOverrideError("Please enter an audit reason or note for this override.");
      return;
    }

    setOverrideError(null);
    overrideLockRef.current = true;
    setSavingOverride(true);

    try {
      const { error } = await supabase.rpc("upsert_attendance_override", {
        p_user_id: cell.userId,
        p_work_date: cell.workDate,
        p_status: status,
        p_day_credit: Math.round(creditVal * 100) / 100,
        p_multiplier: Math.round(multVal * 100) / 100,
        p_note: note.trim(),
      });

      if (error) {
        const msg = formatAttendanceRpcError(error);
        setOverrideError(msg);
        toast.error(msg);
        return;
      }

      toast.success("Attendance override saved.");
      await onSaved();
      onClose();
    } catch {
      toast.error("Failed to save override. Please try again.");
    } finally {
      overrideLockRef.current = false;
      setSavingOverride(false);
    }
  };

  const handleClearOverride = async () => {
    if (clearLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before clearing overrides.");
      return;
    }

    clearLockRef.current = true;
    setClearingOverride(true);

    try {
      const { error } = await supabase.rpc("clear_attendance_override", {
        p_user_id: cell.userId,
        p_work_date: cell.workDate,
        p_reason: clearReason.trim() || undefined,
      });

      if (error) {
        toast.error(formatAttendanceRpcError(error));
        return;
      }

      toast.success("Attendance override cleared.");
      setConfirmClearOpen(false);
      await onSaved();
      onClose();
    } catch {
      toast.error("Failed to clear override. Please try again.");
    } finally {
      clearLockRef.current = false;
      setClearingOverride(false);
    }
  };

  const startEditingLog = (log: TimeLogRow) => {
    setEditingLogId(log.id);
    setEditClockIn(toStudioDateTimeLocalValue(new Date(log.clock_in)));
    setEditClockOut(
      log.clock_out
        ? toStudioDateTimeLocalValue(new Date(log.clock_out))
        : defaultCloseLocalForDate(log.work_date)
    );
    setEditBreakMins(String(log.break_mins));
    setEditReason("");
    setEditError(null);
  };

  const handleSaveLogEdit = async (e: FormEvent, log: TimeLogRow) => {
    e.preventDefault();
    if (logLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before editing time logs.");
      return;
    }

    if (!editClockIn.trim()) {
      setEditError("Clock-in time is required.");
      return;
    }

    const clockInIso = studioDateTimeLocalToIso(editClockIn);
    const clockOutIso = editClockOut.trim()
      ? studioDateTimeLocalToIso(editClockOut)
      : null;
    const breakVal = Number(editBreakMins.trim() === "" ? "0" : editBreakMins);

    if (!Number.isInteger(breakVal) || breakVal < 0) {
      setEditError("Break minutes must be a whole number (0 or greater).");
      return;
    }

    const inMs = new Date(clockInIso).getTime();
    if (Number.isNaN(inMs)) {
      setEditError("Clock-in time is invalid.");
      return;
    }

    if (clockOutIso) {
      const outMs = new Date(clockOutIso).getTime();
      if (Number.isNaN(outMs) || outMs <= inMs) {
        setEditError("Clock-out time must be later than clock-in time.");
        return;
      }
      const durationMins = (outMs - inMs) / 60000;
      if (breakVal >= durationMins) {
        setEditError("Break duration must be shorter than the shift duration.");
        return;
      }
    }

    if (editReason.trim().length === 0) {
      setEditError("Please enter an audit reason for this time-log edit.");
      return;
    }

    setEditError(null);
    logLockRef.current = true;
    setSavingLog(true);

    try {
      const { error } = await supabase.rpc("admin_edit_time_log", {
        p_time_log_id: log.id,
        p_clock_in: clockInIso,
        p_clock_out: clockOutIso,
        p_break_mins: breakVal,
        p_admin_note: editReason.trim(),
      });

      if (error) {
        const msg = formatAttendanceRpcError(error);
        setEditError(msg);
        toast.error(msg);
        return;
      }

      toast.success(
        log.clock_out === null && clockOutIso
          ? "Unclosed shift closed and audited."
          : "Time log updated and audited."
      );
      setEditingLogId(null);
      await onSaved();
    } catch {
      toast.error("Failed to save time-log edit. Please try again.");
    } finally {
      logLockRef.current = false;
      setSavingLog(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-5 px-5 pb-6">
      {!isOnline && (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Offline — edits are disabled until reconnected.</span>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-3 gap-2 rounded-md border border-[#E5E5E3] bg-secondary/40 p-3">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Worked
          </p>
          <p className="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
            {summary ? formatHours(Number(summary.worked_hours)) : "0.00h"}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Credit
          </p>
          <p className="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
            {summary
              ? formatDayCredit(
                  computeEffectiveCredit(
                    Number(summary.day_credit),
                    Number(summary.multiplier)
                  )
                )
              : "0.00"}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Status
          </p>
          <div className="mt-0.5">
            {currentMeta ? (
              <Badge
                variant="outline"
                className={cn(
                  "rounded-md px-1.5 py-0 text-[10px] font-semibold uppercase",
                  currentMeta.badgeClass
                )}
              >
                {currentMeta.label}
              </Badge>
            ) : (
              <span className="text-xs text-muted-foreground">No Record</span>
            )}
          </div>
        </div>
      </div>

      {/* Attendance Override Form */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Daily Attendance Override
          </h3>
          {overrideRow && (
            <Badge
              variant="outline"
              className="rounded-md border-brand-border bg-brand-subtle px-2 py-0.5 text-[10px] font-semibold text-brand uppercase"
            >
              Active Override
            </Badge>
          )}
        </div>

        <form onSubmit={(e) => void handleSaveOverride(e)} className="space-y-3">
          <div className="space-y-1.5">
            <Label
              htmlFor="override-status"
              className="text-xs font-medium text-foreground"
            >
              Override Status
            </Label>
            <Select value={status} onValueChange={handleStatusChange}>
              <SelectTrigger
                id="override-status"
                className="h-10 w-full rounded-md border-[#E5E5E3] bg-card"
              >
                <SelectValue placeholder="Select status" />
              </SelectTrigger>
              <SelectContent>
                {OVERRIDE_STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              {getOverrideOption(status).description}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label
                htmlFor="override-credit"
                className="text-xs font-medium text-foreground"
              >
                Day Credit
              </Label>
              <Input
                id="override-credit"
                type="number"
                step="0.05"
                min="0"
                max="9.99"
                inputMode="decimal"
                value={dayCredit}
                onChange={(e) => setDayCredit(e.target.value)}
                disabled={savingOverride || clearingOverride}
                className="h-10 rounded-md border-[#E5E5E3] bg-card tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="override-multiplier"
                className="text-xs font-medium text-foreground"
              >
                Multiplier
              </Label>
              <Input
                id="override-multiplier"
                type="number"
                step="0.05"
                min="0"
                max="9.99"
                inputMode="decimal"
                value={multiplier}
                onChange={(e) => setMultiplier(e.target.value)}
                disabled={savingOverride || clearingOverride}
                className="h-10 rounded-md border-[#E5E5E3] bg-card tabular-nums"
              />
            </div>
          </div>

          {status === "holiday" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground">Presets:</span>
              {HOLIDAY_MULTIPLIER_PRESETS.map((preset) => {
                const isSelected =
                  Math.abs(parsedMultiplier - preset.value) < 0.001;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setMultiplier(preset.value.toFixed(2))}
                    className={cn(
                      "rounded-md border px-2 py-1 text-[11px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-[#E5E5E3] bg-card text-foreground hover:bg-secondary"
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between rounded-md border border-[#E5E5E3] bg-secondary/40 px-3 py-2 text-xs">
            <span className="text-muted-foreground">Effective Paid Day Credit</span>
            <span className="font-semibold text-foreground tabular-nums">
              {formatDayCredit(previewEffectiveCredit)} day
            </span>
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="override-note"
              className="text-xs font-medium text-foreground"
            >
              Audit Reason / Note <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="override-note"
              rows={2}
              placeholder="e.g., Approved paid leave request, Special Non-Working Holiday, or manual punch correction."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={savingOverride || clearingOverride}
              className="rounded-md border-[#E5E5E3] bg-card text-sm"
            />
          </div>

          {overrideError && (
            <p className="text-xs font-medium text-destructive">{overrideError}</p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="submit"
              disabled={savingOverride || clearingOverride || !isOnline}
              className="min-h-11 flex-1 rounded-md bg-primary text-sm font-semibold text-primary-foreground hover:bg-[#75171A]"
            >
              {savingOverride ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Check className="size-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              {savingOverride ? "Saving..." : "Save Override"}
            </Button>

            {overrideRow && !confirmClearOpen && (
              <Button
                type="button"
                variant="outline"
                disabled={savingOverride || clearingOverride || !isOnline}
                onClick={() => setConfirmClearOpen(true)}
                className="min-h-11 rounded-md border-status-danger-border bg-card text-xs font-semibold text-destructive hover:bg-status-danger-subtle"
              >
                Clear Override
              </Button>
            )}
          </div>
        </form>

        {overrideRow && confirmClearOpen && (
          <div className="space-y-2.5 rounded-md border border-status-danger-border bg-status-danger-subtle p-3">
            <p className="text-xs font-semibold text-status-danger">
              Revert this override back to raw time-log calculation?
            </p>
            <Input
              placeholder="Optional reason for clearing"
              value={clearReason}
              onChange={(e) => setClearReason(e.target.value)}
              disabled={clearingOverride}
              className="h-9 rounded-md border-status-danger-border bg-card text-xs"
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={clearingOverride}
                onClick={() => setConfirmClearOpen(false)}
                className="min-h-9 rounded-md border-[#E5E5E3] bg-card text-xs text-foreground hover:bg-secondary"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={clearingOverride || !isOnline}
                onClick={() => void handleClearOverride()}
                className="min-h-9 rounded-md bg-destructive text-xs font-semibold text-white hover:bg-[#B91C1C]"
              >
                {clearingOverride ? (
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : null}
                {clearingOverride ? "Clearing..." : "Confirm Clear"}
              </Button>
            </div>
          </div>
        )}
      </section>

      <Separator className="bg-[#E5E5E3]" />

      {/* Individual Time Logs Section */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Time Logs ({logs.length})
          </h3>
          <span className="text-[11px] text-muted-foreground">Asia/Manila (GMT+8)</span>
        </div>

        {logs.length === 0 ? (
          <div className="rounded-md border border-[#E5E5E3] bg-secondary/40 p-4 text-xs text-muted-foreground">
            No clock-in punches recorded on this date. Use the override form above to record paid
            leave, holiday, or manual attendance credit.
          </div>
        ) : (
          <div className="space-y-3">
            {logs.map((log) => {
              const isOpen = log.clock_out === null;
              const isEditing = editingLogId === log.id;

              return (
                <div
                  key={log.id}
                  className={cn(
                    "space-y-2.5 rounded-md border p-3.5",
                    isOpen
                      ? "border-status-warning-border bg-status-warning-subtle/60"
                      : "border-[#E5E5E3] bg-card"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-foreground tabular-nums">
                          {formatStudioTime(log.clock_in)} –{" "}
                          {log.clock_out ? formatStudioTime(log.clock_out) : "Open"}
                        </span>
                        {isOpen && (
                          <Badge
                            variant="outline"
                            className="rounded-md border-status-warning-border bg-status-warning-subtle px-1.5 py-0 text-[10px] font-semibold text-status-warning uppercase"
                          >
                            <AlertTriangle className="size-3" strokeWidth={1.75} aria-hidden="true" />
                            Unclosed
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        Break: {log.break_mins}m · Source: {log.source}
                        {log.edited_at &&
                          ` · Edited ${formatStudioDateTime(log.edited_at)}`}
                      </p>
                    </div>

                    {!isEditing && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!isOnline}
                        onClick={() => startEditingLog(log)}
                        className="min-h-9 shrink-0 rounded-md border-[#E5E5E3] bg-card text-xs font-medium text-foreground hover:bg-secondary"
                      >
                        <Pencil className="size-3" strokeWidth={1.75} aria-hidden="true" />
                        {isOpen ? "Close Shift" : "Edit Punch"}
                      </Button>
                    )}
                  </div>

                  {log.admin_note && !isEditing && (
                    <div className="rounded-md border border-[#E5E5E3] bg-secondary/50 px-2.5 py-1.5 text-[11px] text-muted-foreground whitespace-pre-line">
                      {log.admin_note}
                    </div>
                  )}

                  {isEditing && (
                    <form
                      onSubmit={(e) => void handleSaveLogEdit(e, log)}
                      className="space-y-2.5 border-t border-[#E5E5E3] pt-3"
                    >
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label
                            htmlFor={`in-${log.id}`}
                            className="text-[11px] font-medium text-foreground"
                          >
                            Clock In (Manila)
                          </Label>
                          <Input
                            id={`in-${log.id}`}
                            type="datetime-local"
                            value={editClockIn}
                            onChange={(e) => setEditClockIn(e.target.value)}
                            disabled={savingLog}
                            className="h-9 rounded-md border-[#E5E5E3] bg-card text-xs tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label
                            htmlFor={`out-${log.id}`}
                            className="text-[11px] font-medium text-foreground"
                          >
                            Clock Out (Manila)
                          </Label>
                          <Input
                            id={`out-${log.id}`}
                            type="datetime-local"
                            value={editClockOut}
                            onChange={(e) => setEditClockOut(e.target.value)}
                            disabled={savingLog}
                            className="h-9 rounded-md border-[#E5E5E3] bg-card text-xs tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label
                          htmlFor={`break-${log.id}`}
                          className="text-[11px] font-medium text-foreground"
                        >
                          Break Minutes
                        </Label>
                        <Input
                          id={`break-${log.id}`}
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          value={editBreakMins}
                          onChange={(e) => setEditBreakMins(e.target.value)}
                          disabled={savingLog}
                          className="h-9 w-28 rounded-md border-[#E5E5E3] bg-card text-xs tabular-nums"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label
                          htmlFor={`reason-${log.id}`}
                          className="text-[11px] font-medium text-foreground"
                        >
                          Audit Reason <span className="text-destructive">*</span>
                        </Label>
                        <Textarea
                          id={`reason-${log.id}`}
                          rows={2}
                          placeholder="e.g., Staff forgot to clock out at closing (6:00 PM)."
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          disabled={savingLog}
                          className="rounded-md border-[#E5E5E3] bg-card text-xs"
                        />
                      </div>

                      {editError && (
                        <p className="text-xs font-medium text-destructive">{editError}</p>
                      )}

                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={savingLog}
                          onClick={() => {
                            setEditingLogId(null);
                            setEditError(null);
                          }}
                          className="min-h-9 rounded-md border-[#E5E5E3] bg-card text-xs text-foreground hover:bg-secondary"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={savingLog || !isOnline}
                          className="min-h-9 rounded-md bg-primary text-xs font-semibold text-primary-foreground hover:bg-[#75171A]"
                        >
                          {savingLog ? (
                            <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                          ) : null}
                          {savingLog
                            ? "Saving..."
                            : isOpen && editClockOut.trim()
                              ? "Close & Save Audit"
                              : "Save Audit Edit"}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function AttendanceCellSheet({
  cell,
  open,
  onOpenChange,
  summary,
  overrideRow,
  logs,
  onSaved,
}: AttendanceCellSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto border-l border-[#E5E5E3] bg-card p-0 shadow-xs sm:max-w-lg"
      >
        <SheetHeader className="border-b border-[#E5E5E3] px-5 py-4">
          <p className="text-[11px] font-semibold tracking-[0.1em] text-brand uppercase">
            Attendance Details
          </p>
          <SheetTitle className="font-display text-xl font-semibold text-foreground">
            {cell?.fullName ?? "Employee"}
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            {cell ? formatStudioDate(cell.workDate) : ""} · Set an override or audit punch times.
          </SheetDescription>
        </SheetHeader>

        {cell && (
          <AttendanceCellSheetBody
            key={`${cell.userId}-${cell.workDate}-${open ? "open" : "closed"}-${overrideRow?.updated_at ?? "none"}-${logs.map((l) => `${l.id}:${l.edited_at ?? l.clock_out ?? "open"}`).join("|")}`}
            cell={cell}
            summary={summary}
            overrideRow={overrideRow}
            logs={logs}
            onSaved={onSaved}
            onClose={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
