import { useRef, useState, type FormEvent } from "react";
import { Loader2, Trash2, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ROLE_LABEL_PRESETS,
  formatAttendanceRpcError,
  type ShiftRow,
} from "@/features/attendance/types";
import {
  computeShiftDurationHours,
  formatHours,
  normalizeTimeToInput,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

export interface ShiftStaffOption {
  id: string;
  fullName: string;
  scheduleColor: string | null;
}

interface ShiftFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  adminUserId: string;
  staffOptions: ShiftStaffOption[];
  editingShift: ShiftRow | null;
  defaultUserId: string;
  defaultDate: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  onSaved: () => Promise<void>;
}

interface FormBodyProps {
  adminUserId: string;
  staffOptions: ShiftStaffOption[];
  editingShift: ShiftRow | null;
  defaultUserId: string;
  defaultDate: string;
  defaultStartTime: string;
  defaultEndTime: string;
  onSaved: () => Promise<void>;
  onClose: () => void;
}

function ShiftFormBody({
  adminUserId,
  staffOptions,
  editingShift,
  defaultUserId,
  defaultDate,
  defaultStartTime,
  defaultEndTime,
  onSaved,
  onClose,
}: FormBodyProps) {
  const isOnline = useOnlineStatus();
  const isEditing = editingShift !== null;

  const [userId, setUserId] = useState<string>(
    editingShift?.user_id ?? defaultUserId ?? staffOptions[0]?.id ?? ""
  );
  const [shiftDate, setShiftDate] = useState<string>(
    editingShift?.shift_date ?? defaultDate
  );
  const [startTime, setStartTime] = useState<string>(
    editingShift
      ? normalizeTimeToInput(editingShift.start_time)
      : defaultStartTime
  );
  const [endTime, setEndTime] = useState<string>(
    editingShift ? normalizeTimeToInput(editingShift.end_time) : defaultEndTime
  );
  const [roleLabel, setRoleLabel] = useState<string>(
    editingShift?.role_label ?? "Studio Staff"
  );
  const [notes, setNotes] = useState<string>(editingShift?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);

  const submitLockRef = useRef(false);
  const removeLockRef = useRef(false);

  const durationHours = computeShiftDurationHours(startTime, endTime);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before saving shifts.");
      return;
    }

    if (!userId) {
      setError("Please select an employee.");
      return;
    }
    if (!shiftDate) {
      setError("Shift date is required.");
      return;
    }
    if (!startTime || !endTime) {
      setError("Both start time and end time are required.");
      return;
    }
    if (endTime <= startTime) {
      setError("End time must be later than start time.");
      return;
    }
    if (roleLabel.trim().length === 0) {
      setError("Role tag is required.");
      return;
    }

    setError(null);
    submitLockRef.current = true;
    setSaving(true);

    try {
      if (isEditing && editingShift) {
        const { error: updateError } = await supabase
          .from("shifts")
          .update({
            user_id: userId,
            shift_date: shiftDate,
            start_time: startTime,
            end_time: endTime,
            role_label: roleLabel.trim(),
            notes: notes.trim() || null,
          })
          .eq("id", editingShift.id);

        if (updateError) {
          const msg = formatAttendanceRpcError(updateError);
          setError(msg);
          toast.error(msg);
          return;
        }

        toast.success("Shift updated.");
      } else {
        const { error: insertError } = await supabase.from("shifts").insert({
          user_id: userId,
          shift_date: shiftDate,
          start_time: startTime,
          end_time: endTime,
          role_label: roleLabel.trim(),
          notes: notes.trim() || null,
          is_active: true,
          created_by: adminUserId,
        });

        if (insertError) {
          const msg = formatAttendanceRpcError(insertError);
          setError(msg);
          toast.error(msg);
          return;
        }

        toast.success("Shift added to schedule.");
      }

      await onSaved();
      onClose();
    } catch {
      toast.error("Failed to save shift. Please try again.");
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  const handleSoftRemove = async () => {
    if (!editingShift || removeLockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before cancelling shifts.");
      return;
    }

    removeLockRef.current = true;
    setRemoving(true);

    try {
      const { error: updateError } = await supabase
        .from("shifts")
        .update({ is_active: false })
        .eq("id", editingShift.id);

      if (updateError) {
        toast.error(formatAttendanceRpcError(updateError));
        return;
      }

      toast.success("Shift removed from schedule.");
      await onSaved();
      onClose();
    } catch {
      toast.error("Failed to remove shift. Please try again.");
    } finally {
      removeLockRef.current = false;
      setRemoving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {!isOnline && (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Offline — shift changes are disabled until reconnected.</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="shift-user" className="text-xs font-medium text-foreground">
            Employee
          </Label>
          <Select value={userId} onValueChange={setUserId}>
            <SelectTrigger
              id="shift-user"
              className="h-10 w-full rounded-md border-[#E5E5E3] bg-card"
            >
              <SelectValue placeholder="Select employee" />
            </SelectTrigger>
            <SelectContent>
              {staffOptions.map((staff) => (
                <SelectItem key={staff.id} value={staff.id}>
                  {staff.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="shift-date" className="text-xs font-medium text-foreground">
            Shift Date (Manila)
          </Label>
          <Input
            id="shift-date"
            type="date"
            value={shiftDate}
            onChange={(e) => setShiftDate(e.target.value)}
            disabled={saving || removing}
            className="h-10 rounded-md border-[#E5E5E3] bg-card tabular-nums"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="shift-start" className="text-xs font-medium text-foreground">
            Start Time
          </Label>
          <Input
            id="shift-start"
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            disabled={saving || removing}
            className="h-10 rounded-md border-[#E5E5E3] bg-card tabular-nums"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="shift-end" className="text-xs font-medium text-foreground">
            End Time
          </Label>
          <Input
            id="shift-end"
            type="time"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
            disabled={saving || removing}
            className="h-10 rounded-md border-[#E5E5E3] bg-card tabular-nums"
          />
        </div>
      </div>

      <div className="flex items-center justify-between rounded-md border border-[#E5E5E3] bg-secondary/40 px-3 py-2 text-xs">
        <span className="text-muted-foreground">Planned Duration</span>
        <span
          className={cn(
            "font-semibold tabular-nums",
            durationHours > 0 ? "text-foreground" : "text-destructive"
          )}
        >
          {durationHours > 0 ? formatHours(durationHours) : "End must be after start"}
        </span>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="shift-role" className="text-xs font-medium text-foreground">
          Role Tag
        </Label>
        <Input
          id="shift-role"
          value={roleLabel}
          onChange={(e) => setRoleLabel(e.target.value)}
          disabled={saving || removing}
          placeholder="e.g., Front Desk"
          className="h-10 rounded-md border-[#E5E5E3] bg-card"
        />
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {ROLE_LABEL_PRESETS.map((preset) => {
            const selected = roleLabel.trim().toLowerCase() === preset.toLowerCase();
            return (
              <button
                key={preset}
                type="button"
                onClick={() => setRoleLabel(preset)}
                className={cn(
                  "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-[#E5E5E3] bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                {preset}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="shift-notes" className="text-xs font-medium text-foreground">
          Notes (optional)
        </Label>
        <Textarea
          id="shift-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={saving || removing}
          placeholder="e.g., Open studio at 8:45 AM, prep Velvet backdrop."
          className="rounded-md border-[#E5E5E3] bg-card text-sm"
        />
      </div>

      {error && <p className="text-xs font-medium text-destructive">{error}</p>}

      {isEditing && confirmRemoveOpen && (
        <div className="space-y-2 rounded-md border border-status-danger-border bg-status-danger-subtle p-3">
          <p className="text-xs font-semibold text-status-danger">
            Cancel this shift assignment and hide it from the schedule?
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={removing}
              onClick={() => setConfirmRemoveOpen(false)}
              className="min-h-9 rounded-md border-[#E5E5E3] bg-card text-xs text-foreground hover:bg-secondary"
            >
              Keep Shift
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={removing || !isOnline}
              onClick={() => void handleSoftRemove()}
              className="min-h-9 rounded-md bg-destructive text-xs font-semibold text-white hover:bg-[#B91C1C]"
            >
              {removing ? (
                <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : null}
              {removing ? "Removing..." : "Confirm Remove"}
            </Button>
          </div>
        </div>
      )}

      <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {isEditing && !confirmRemoveOpen && (
            <Button
              type="button"
              variant="outline"
              disabled={saving || removing || !isOnline}
              onClick={() => setConfirmRemoveOpen(true)}
              className="min-h-11 w-full rounded-md border-status-danger-border bg-card text-xs font-semibold text-destructive hover:bg-status-danger-subtle sm:w-auto"
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              Remove Shift
            </Button>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            disabled={saving || removing}
            onClick={onClose}
            className="min-h-11 rounded-md border-[#E5E5E3] bg-card text-foreground hover:bg-secondary"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={saving || removing || !isOnline}
            className="min-h-11 rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-[#75171A]"
          >
            {saving ? (
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            ) : null}
            {saving ? "Saving..." : isEditing ? "Save Changes" : "Add Shift"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

export function ShiftFormDialog({
  open,
  onOpenChange,
  adminUserId,
  staffOptions,
  editingShift,
  defaultUserId,
  defaultDate,
  defaultStartTime = "09:00",
  defaultEndTime = "18:00",
  onSaved,
}: ShiftFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-md border border-[#E5E5E3] bg-card shadow-xs sm:max-w-lg">
        <DialogHeader>
          <p className="text-[11px] font-semibold tracking-[0.1em] text-brand uppercase">
            Weekly Roster
          </p>
          <DialogTitle className="font-display text-xl font-semibold text-foreground">
            {editingShift ? "Edit Shift" : "Add Shift"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Times follow Asia/Manila (GMT+8). Same-day shifts require end time after start time.
          </DialogDescription>
        </DialogHeader>

        <ShiftFormBody
          key={`${editingShift?.id ?? "new"}-${defaultUserId}-${defaultDate}-${defaultStartTime}-${defaultEndTime}-${open ? "open" : "closed"}`}
          adminUserId={adminUserId}
          staffOptions={staffOptions}
          editingShift={editingShift}
          defaultUserId={defaultUserId}
          defaultDate={defaultDate}
          defaultStartTime={defaultStartTime}
          defaultEndTime={defaultEndTime}
          onSaved={onSaved}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
