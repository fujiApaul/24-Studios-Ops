import { useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Check, Loader2, Lock, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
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
import { StaffAvatar } from "@/components/ui/StaffAvatar";
import { Switch } from "@/components/ui/switch";
import {
  STUDIO_SCHEDULE_PALETTE,
  resolveStaffScheduleColor,
  type ScheduleColorKey,
} from "@/features/attendance/scheduleColors";
import {
  calculateAge,
  formatTenure,
} from "@/features/profile/profileUtils";
import { formatStaffError } from "@/features/staff/types";
import { useAuth } from "@/hooks/useAuth";
import { formatStudioDate } from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase, type Profile, type UserRole } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface EditStaffDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  member: Profile | null;
  isSelf: boolean;
  isLastActiveAdmin: boolean;
  onSaved: () => void;
}

interface EditStaffFormProps {
  member: Profile;
  isSelf: boolean;
  isLastActiveAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function EditStaffForm({
  member,
  isSelf,
  isLastActiveAdmin,
  onClose,
  onSaved,
}: EditStaffFormProps) {
  const isOnline = useOnlineStatus();
  const { refreshProfile } = useAuth();
  const isRoleOrStatusLocked = isSelf || isLastActiveAdmin;

  const [fullName, setFullName] = useState(member.full_name);
  const [jobTitle, setJobTitle] = useState(member.job_title ?? "");
  const [hiredAt, setHiredAt] = useState(member.hired_at ?? "");
  const [role, setRole] = useState<UserRole>(
    member.role === "admin" ? "admin" : "staff"
  );
  const [dailyRateInput, setDailyRateInput] = useState(() =>
    Number(member.daily_rate).toFixed(2)
  );
  const [scheduleColor, setScheduleColor] = useState<string | null>(
    member.schedule_color
  );
  const [isActive, setIsActive] = useState(member.is_active);
  const [pendingAccessChange, setPendingAccessChange] = useState<
    | { kind: "role"; nextRole: UserRole }
    | { kind: "active"; nextActive: boolean }
    | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submitLockRef = useRef(false);

  const resolvedSwatch = resolveStaffScheduleColor(member.id, scheduleColor);
  const displayName = fullName.trim() || member.full_name;

  const lockReason = isSelf
    ? "You cannot demote or deactivate your own admin account."
    : isLastActiveAdmin
      ? "At least one active admin account must remain enabled."
      : null;

  const handleRequestRoleChange = (nextRole: UserRole) => {
    if (isRoleOrStatusLocked || nextRole === role) return;
    setPendingAccessChange({ kind: "role", nextRole });
  };

  const handleRequestToggleActive = (checked: boolean) => {
    if (isRoleOrStatusLocked || checked === isActive) return;
    setPendingAccessChange({ kind: "active", nextActive: checked });
  };

  const handleConfirmAccessChange = async () => {
    if (!pendingAccessChange || isRoleOrStatusLocked) return;
    if (!isOnline) {
      throw new Error("You are offline. Reconnect before updating access.");
    }

    if (pendingAccessChange.kind === "role") {
      const nextRole = pendingAccessChange.nextRole;
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ role: nextRole })
        .eq("id", member.id);

      if (updateError) {
        throw new Error(formatStaffError(updateError));
      }

      setRole(nextRole);
      toast.success(
        nextRole === "admin"
          ? `${displayName} promoted to Admin.`
          : `${displayName} changed to Staff.`
      );
      onSaved();
      return;
    }

    const nextActive = pendingAccessChange.nextActive;
    const { error: updateError } = await supabase
      .from("profiles")
      .update({ is_active: nextActive })
      .eq("id", member.id);

    if (updateError) {
      throw new Error(formatStaffError(updateError));
    }

    setIsActive(nextActive);
    toast.success(
      nextActive
        ? `${displayName} reactivated.`
        : `${displayName} deactivated.`
    );
    onSaved();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitLockRef.current) return;

    if (!isOnline) {
      setError("You are offline. Reconnect before saving staff changes.");
      return;
    }

    const trimmedName = fullName.trim();
    if (trimmedName.length === 0) {
      setError("Full name is required.");
      return;
    }

    const parsedRate = Number(dailyRateInput);
    if (!Number.isFinite(parsedRate) || parsedRate < 0) {
      setError("Daily rate must be a valid number greater than or equal to 0.");
      return;
    }

    const roundedRate = Math.round(parsedRate * 100) / 100;

    submitLockRef.current = true;
    setSaving(true);
    setError(null);

    try {
      const { error: updateError } = await supabase
        .from("profiles")
        .update({
          full_name: trimmedName,
          daily_rate: roundedRate,
          schedule_color: scheduleColor,
          job_title: jobTitle.trim() || null,
          hired_at: hiredAt || null,
        })
        .eq("id", member.id);

      if (updateError) {
        const msg = formatStaffError(updateError);
        setError(msg);
        toast.error(msg);
        return;
      }

      if (isSelf) {
        await refreshProfile();
      }

      toast.success(`${trimmedName}'s profile updated.`);
      onSaved();
      onClose();
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  const memberAge = calculateAge(member.birthdate);
  const tenurePreview = hiredAt ? formatTenure(hiredAt) : null;
  const hasPersonalDetails = Boolean(
    member.phone ||
      member.birthdate ||
      member.address ||
      member.emergency_contact_name ||
      member.emergency_contact_phone
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-center gap-3 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3.5 py-2.5">
        <StaffAvatar
          userId={member.id}
          fullName={fullName || member.full_name}
          avatarUrl={member.avatar_url}
          scheduleColor={scheduleColor}
          size="md"
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">
            {fullName || member.full_name}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {member.email}
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="staff-full-name" className="text-xs font-medium">
          Full Name
        </Label>
        <Input
          id="staff-full-name"
          type="text"
          maxLength={120}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          disabled={saving || !isOnline}
          className="min-h-11 rounded-md border-[#E5E5E3]"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="staff-job-title" className="text-xs font-medium">
            Job Title
          </Label>
          <Input
            id="staff-job-title"
            type="text"
            maxLength={80}
            placeholder="e.g., Studio Photographer"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            disabled={saving || !isOnline}
            className="min-h-11 rounded-md border-[#E5E5E3]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="staff-hired-at" className="text-xs font-medium">
              Date Hired
            </Label>
            {tenurePreview && tenurePreview !== "Not set" && (
              <span className="text-[10px] font-medium text-muted-foreground tabular-nums">
                {tenurePreview}
              </span>
            )}
          </div>
          <Input
            id="staff-hired-at"
            type="date"
            value={hiredAt}
            onChange={(e) => setHiredAt(e.target.value)}
            disabled={saving || !isOnline}
            className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="staff-role" className="text-xs font-medium">
            Role
          </Label>
          <Select
            value={role}
            onValueChange={(value) =>
              handleRequestRoleChange(value === "admin" ? "admin" : "staff")
            }
            disabled={saving || !isOnline || isRoleOrStatusLocked}
          >
            <SelectTrigger
              id="staff-role"
              className="min-h-11 w-full rounded-md border-[#E5E5E3]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="staff">Staff</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="staff-daily-rate" className="text-xs font-medium">
            Daily Rate (₱)
          </Label>
          <Input
            id="staff-daily-rate"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={dailyRateInput}
            onChange={(e) => setDailyRateInput(e.target.value)}
            disabled={saving || !isOnline}
            className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
          />
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Changing <span className="font-medium text-foreground">daily rate</span>{" "}
        only affects open and future payroll previews. Finalized payroll runs
        keep their frozen rate snapshots.
      </p>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-medium">Identity &amp; Schedule Color</Label>
          {scheduleColor !== null && (
            <button
              type="button"
              disabled={saving || !isOnline}
              onClick={() => setScheduleColor(null)}
              className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50"
            >
              <RotateCcw className="size-3" />
              Reset to Auto
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {STUDIO_SCHEDULE_PALETTE.map((swatch) => {
            const isSelected = resolvedSwatch.key === swatch.key;
            return (
              <button
                key={swatch.key}
                type="button"
                disabled={saving || !isOnline}
                onClick={() => setScheduleColor(swatch.key as ScheduleColorKey)}
                className={cn(
                  "flex min-h-11 items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none disabled:opacity-50",
                  isSelected
                    ? "border-primary bg-brand-subtle/40 text-foreground"
                    : "border-[#E5E5E3] bg-card text-foreground hover:bg-secondary"
                )}
              >
                <span
                  className="size-3 shrink-0 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: swatch.accent }}
                />
                <span className="min-w-0 flex-1 truncate">{swatch.label}</span>
                {isSelected && (
                  <Check className="size-3 shrink-0 text-primary" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex min-h-14 items-center justify-between gap-3 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3.5 py-2.5">
        <div className="min-w-0">
          <Label
            htmlFor="staff-active"
            className="text-sm font-medium text-foreground"
          >
            Active Account
          </Label>
          <p className="text-xs text-muted-foreground">
            {isActive
              ? "User can sign in and access their role workspace."
              : "User is blocked on Pending Activation with zero operational access."}
          </p>
        </div>
        <Switch
          id="staff-active"
          checked={isActive}
          onCheckedChange={handleRequestToggleActive}
          disabled={saving || !isOnline || isRoleOrStatusLocked}
        />
      </div>

      <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3.5 py-3">
        <p className="mb-2 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
          Personal &amp; Emergency Contact (Read-Only)
        </p>
        {hasPersonalDetails ? (
          <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Phone</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {member.phone ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Birthdate / Age</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {member.birthdate
                  ? `${formatStudioDate(member.birthdate)}${memberAge !== null ? ` (${memberAge} yrs)` : ""}`
                  : "—"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Address</dt>
              <dd className="font-medium text-foreground">
                {member.address ?? "—"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Emergency Contact</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {member.emergency_contact_name || member.emergency_contact_phone
                  ? [
                      member.emergency_contact_name,
                      member.emergency_contact_phone,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "—"}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-xs text-muted-foreground">
            Not yet filled in by this team member on their profile page.
          </p>
        )}
      </div>

      {lockReason && (
        <div className="flex items-start gap-2 rounded-md border border-status-warning-border bg-status-warning-subtle px-3 py-2 text-xs text-status-warning">
          <Lock className="mt-0.5 size-3.5 shrink-0" />
          <span>{lockReason}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs text-status-danger">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <DialogFooter className="mt-2 rounded-b-md border-[#E5E5E3] bg-secondary/40">
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={onClose}
          className="min-h-11 rounded-md border-[#E5E5E3]"
        >
          Cancel
        </Button>

        <Button
          type="submit"
          disabled={saving || !isOnline}
          className="min-h-11 rounded-md bg-primary px-4 text-primary-foreground hover:bg-[#75171A]"
        >
          {saving ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Saving...
            </>
          ) : (
            "Save Changes"
          )}
        </Button>
      </DialogFooter>

      <ConfirmActionDialog
        open={pendingAccessChange !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAccessChange(null);
        }}
        title={
          pendingAccessChange?.kind === "role"
            ? pendingAccessChange.nextRole === "admin"
              ? "Promote to Admin"
              : "Change Role to Staff"
            : pendingAccessChange?.nextActive
              ? "Reactivate Account"
              : "Deactivate Account"
        }
        confirmLabel={
          pendingAccessChange?.kind === "role"
            ? pendingAccessChange.nextRole === "admin"
              ? "Promote to Admin"
              : "Change to Staff"
            : pendingAccessChange?.nextActive
              ? "Reactivate Account"
              : "Deactivate Account"
        }
        tone={
          pendingAccessChange?.kind === "role"
            ? pendingAccessChange.nextRole === "admin"
              ? "primary"
              : "destructive"
            : pendingAccessChange?.nextActive
              ? "primary"
              : "destructive"
        }
        onConfirm={handleConfirmAccessChange}
        description={
          pendingAccessChange?.kind === "role" ? (
            pendingAccessChange.nextRole === "admin" ? (
              <p>
                Promote{" "}
                <span className="font-semibold text-foreground">
                  {displayName}
                </span>{" "}
                to Admin? They will gain access to revenue, payroll, staff
                management, and studio settings.
              </p>
            ) : (
              <p>
                Change{" "}
                <span className="font-semibold text-foreground">
                  {displayName}
                </span>{" "}
                from Admin to Staff? They will lose access to revenue, payroll,
                staff management, and studio settings.
              </p>
            )
          ) : pendingAccessChange?.nextActive ? (
            <p>
              Reactivate{" "}
              <span className="font-semibold text-foreground">
                {displayName}
              </span>
              ? They will immediately regain access to 24 Studios Ops as{" "}
              <span className="font-semibold text-foreground">
                {role === "admin" ? "Admin" : "Staff"}
              </span>
              .
            </p>
          ) : (
            <p>
              Deactivate{" "}
              <span className="font-semibold text-foreground">
                {displayName}
              </span>
              ? They will immediately lose access to 24 Studios Ops. Historical
              orders, attendance logs, and finalized payslips remain preserved.
            </p>
          )
        }
      />
    </form>
  );
}

export function EditStaffDialog({
  open,
  onOpenChange,
  member,
  isSelf,
  isLastActiveAdmin,
  onSaved,
}: EditStaffDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-md border border-[#E5E5E3] bg-card p-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-foreground">
            Edit Staff Account
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Update display name, job title, hire date, access role, daily rate,
            schedule color, or activation status.
          </DialogDescription>
        </DialogHeader>

        {open && member && (
          <EditStaffForm
            key={`${member.id}-${member.updated_at}`}
            member={member}
            isSelf={isSelf}
            isLastActiveAdmin={isLastActiveAdmin}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
