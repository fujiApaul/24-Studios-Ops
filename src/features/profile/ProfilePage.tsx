import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowUpRight,
  Camera,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StaffAvatar } from "@/components/ui/StaffAvatar";
import { Textarea } from "@/components/ui/textarea";
import { ChangePasswordDialog } from "@/features/auth/ChangePasswordDialog";
import {
  calculateAge,
  extractAvatarStoragePath,
  formatTenure,
  resizeAvatarToBlob,
} from "@/features/profile/profileUtils";
import { useAuth } from "@/hooks/useAuth";
import {
  formatCurrency,
  formatStudioDate,
  getStudioToday,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase, type Profile } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface PersonalContactFormProps {
  profile: Profile;
  isOnline: boolean;
  studioToday: string;
  onSaved: () => Promise<void>;
}

function PersonalContactForm({
  profile,
  isOnline,
  studioToday,
  onSaved,
}: PersonalContactFormProps) {
  const [fullName, setFullName] = useState(profile.full_name);
  const [birthdate, setBirthdate] = useState(profile.birthdate ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [address, setAddress] = useState(profile.address ?? "");
  const [emergencyName, setEmergencyName] = useState(
    profile.emergency_contact_name ?? ""
  );
  const [emergencyPhone, setEmergencyPhone] = useState(
    profile.emergency_contact_phone ?? ""
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submitLockRef = useRef(false);

  const computedAge = calculateAge(birthdate || null, studioToday);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current) return;
    setError(null);

    if (!isOnline) {
      setError("You are offline. Reconnect before saving profile changes.");
      return;
    }

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setError("Full name is required.");
      return;
    }

    if (trimmedName.length > 120) {
      setError("Full name must be 120 characters or fewer.");
      return;
    }

    if (birthdate) {
      if (birthdate > studioToday) {
        setError("Birthdate cannot be in the future.");
        return;
      }
      const age = calculateAge(birthdate, studioToday);
      if (age === null || age > 100) {
        setError("Please enter a valid birthdate within the last 100 years.");
        return;
      }
    }

    submitLockRef.current = true;
    setSaving(true);
    try {
      const { error: rpcError } = await supabase.rpc("update_my_profile", {
        p_full_name: trimmedName,
        p_birthdate: birthdate || null,
        p_phone: phone.trim() || null,
        p_address: address.trim() || null,
        p_emergency_contact_name: emergencyName.trim() || null,
        p_emergency_contact_phone: emergencyPhone.trim() || null,
        p_avatar_url: null,
        p_clear_avatar: false,
      });

      if (rpcError) {
        const msg = rpcError.message || "Unable to update profile.";
        setError(msg);
        toast.error(msg);
        return;
      }

      await onSaved();
      toast.success("Profile updated.");
    } catch {
      const fallback = "Unable to update profile right now. Please try again.";
      setError(fallback);
      toast.error(fallback);
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-4"
      noValidate
    >
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2.5 text-sm text-status-danger"
        >
          <AlertCircle
            className="mt-0.5 size-4 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label
            htmlFor="profile-full-name"
            className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
          >
            Full Name
          </Label>
          <Input
            id="profile-full-name"
            type="text"
            maxLength={120}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            disabled={saving || !isOnline}
            className="min-h-11 rounded-md border-[#E5E5E3] bg-card"
            required
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label
              htmlFor="profile-birthdate"
              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
            >
              Birthdate
            </Label>
            {computedAge !== null && (
              <Badge
                variant="outline"
                className="rounded-md border-[#E5E5E3] bg-secondary px-1.5 py-0 text-[10px] font-semibold text-foreground tabular-nums"
              >
                {computedAge} yrs old
              </Badge>
            )}
          </div>
          <Input
            id="profile-birthdate"
            type="date"
            max={studioToday}
            value={birthdate}
            onChange={(e) => setBirthdate(e.target.value)}
            disabled={saving || !isOnline}
            className="min-h-11 rounded-md border-[#E5E5E3] bg-card tabular-nums"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label
            htmlFor="profile-phone"
            className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
          >
            Phone Number
          </Label>
          <Input
            id="profile-phone"
            type="tel"
            maxLength={40}
            placeholder="09XX XXX XXXX"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={saving || !isOnline}
            className="min-h-11 rounded-md border-[#E5E5E3] bg-card tabular-nums"
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label
            htmlFor="profile-address"
            className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
          >
            Address
          </Label>
          <Textarea
            id="profile-address"
            rows={2}
            maxLength={300}
            placeholder="Street, Barangay, City"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            disabled={saving || !isOnline}
            className="rounded-md border-[#E5E5E3] bg-card text-sm"
          />
        </div>
      </div>

      <div className="border-t border-[#E5E5E3] pt-4">
        <p className="mb-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Emergency Contact
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label
              htmlFor="profile-emergency-name"
              className="text-xs font-medium text-foreground"
            >
              Contact Name
            </Label>
            <Input
              id="profile-emergency-name"
              type="text"
              maxLength={120}
              placeholder="e.g., Maria Santos (Mother)"
              value={emergencyName}
              onChange={(e) => setEmergencyName(e.target.value)}
              disabled={saving || !isOnline}
              className="min-h-11 rounded-md border-[#E5E5E3] bg-card"
            />
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="profile-emergency-phone"
              className="text-xs font-medium text-foreground"
            >
              Contact Phone
            </Label>
            <Input
              id="profile-emergency-phone"
              type="tel"
              maxLength={40}
              placeholder="09XX XXX XXXX"
              value={emergencyPhone}
              onChange={(e) => setEmergencyPhone(e.target.value)}
              disabled={saving || !isOnline}
              className="min-h-11 rounded-md border-[#E5E5E3] bg-card tabular-nums"
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end pt-2">
        <Button
          type="submit"
          disabled={saving || !isOnline}
          className="min-h-11 w-full rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-[#75171A] sm:w-auto"
        >
          {saving ? (
            <>
              <Loader2
                className="size-4 animate-spin"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Saving...
            </>
          ) : (
            "Save Changes"
          )}
        </Button>
      </div>
    </form>
  );
}

export function ProfilePage() {
  const { user, profile, isAdmin, refreshProfile } = useAuth();
  const isOnline = useOnlineStatus();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const avatarLockRef = useRef(false);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  const studioToday = getStudioToday();

  if (!profile) {
    return (
      <div className="space-y-6">
        <PageHeader
          kicker="ACCOUNT"
          title="My Profile"
          subtitle="Manage your photo, contact details, and account security."
        />
        <Card className="flex min-h-40 items-center justify-center rounded-md border border-[#E5E5E3] bg-card p-6 ring-0">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading profile...
          </div>
        </Card>
      </div>
    );
  }

  const userId = profile.id ?? user?.id ?? "";
  const age = calculateAge(profile.birthdate, studioToday);
  const tenure = formatTenure(profile.hired_at, studioToday);
  const dailyRateValue = Number(profile.daily_rate);
  const roleLabel = profile.role === "admin" ? "Admin" : "Staff";

  // Form key excludes avatar_url so photo uploads never wipe unsaved form edits
  const personalFormKey = [
    profile.id,
    profile.full_name,
    profile.birthdate ?? "",
    profile.phone ?? "",
    profile.address ?? "",
    profile.emergency_contact_name ?? "",
    profile.emergency_contact_phone ?? "",
  ].join("|");

  const handleTriggerUpload = () => {
    if (!isOnline || avatarBusy) return;
    fileInputRef.current?.click();
  };

  const handleAvatarFileChange = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || avatarLockRef.current || !userId) return;

    if (!isOnline) {
      toast.error("You are offline. Reconnect to upload a photo.");
      return;
    }

    avatarLockRef.current = true;
    setAvatarBusy(true);
    const previousStoragePath = extractAvatarStoragePath(profile.avatar_url);

    try {
      const { blob, ext, contentType } = await resizeAvatarToBlob(file);
      const storagePath = `${userId}/avatar-${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(storagePath, blob, {
          contentType,
          cacheControl: "31536000",
          upsert: false,
        });

      if (uploadError) {
        throw new Error(uploadError.message || "Failed to upload photo.");
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from("avatars").getPublicUrl(storagePath);

      const { error: rpcError } = await supabase.rpc("update_my_profile", {
        p_full_name: profile.full_name,
        p_birthdate: profile.birthdate,
        p_phone: profile.phone,
        p_address: profile.address,
        p_emergency_contact_name: profile.emergency_contact_name,
        p_emergency_contact_phone: profile.emergency_contact_phone,
        p_avatar_url: publicUrl,
        p_clear_avatar: false,
      });

      if (rpcError) {
        // Best-effort cleanup of newly uploaded orphaned object
        void supabase.storage.from("avatars").remove([storagePath]);
        throw new Error(rpcError.message || "Failed to save profile photo.");
      }

      if (previousStoragePath && previousStoragePath !== storagePath) {
        void supabase.storage.from("avatars").remove([previousStoragePath]);
      }

      await refreshProfile();
      toast.success("Profile photo updated.");
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Unable to upload profile photo. Please try again.";
      toast.error(message);
    } finally {
      avatarLockRef.current = false;
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!profile.avatar_url || avatarLockRef.current) return;

    if (!isOnline) {
      toast.error("You are offline. Reconnect to remove your photo.");
      return;
    }

    avatarLockRef.current = true;
    setAvatarBusy(true);
    const previousStoragePath = extractAvatarStoragePath(profile.avatar_url);

    try {
      const { error: rpcError } = await supabase.rpc("update_my_profile", {
        p_full_name: profile.full_name,
        p_birthdate: profile.birthdate,
        p_phone: profile.phone,
        p_address: profile.address,
        p_emergency_contact_name: profile.emergency_contact_name,
        p_emergency_contact_phone: profile.emergency_contact_phone,
        p_avatar_url: null,
        p_clear_avatar: true,
      });

      if (rpcError) {
        throw new Error(rpcError.message || "Failed to remove profile photo.");
      }

      if (previousStoragePath) {
        void supabase.storage.from("avatars").remove([previousStoragePath]);
      }

      await refreshProfile();
      toast.success("Profile photo removed.");
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Unable to remove profile photo. Please try again.";
      toast.error(message);
    } finally {
      avatarLockRef.current = false;
      setAvatarBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="ACCOUNT"
        title="My Profile"
        subtitle="Manage your photo, personal details, emergency contact, and account security."
      />

      {!isOnline && (
        <div className="flex items-center gap-2.5 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" aria-hidden="true" />
          <span>
            You are offline. Profile and photo updates are disabled until you
            reconnect.
          </span>
        </div>
      )}

      {/* Identity & Summary Card */}
      <Card className="overflow-hidden rounded-md border border-[#E5E5E3] bg-card p-0 ring-0">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <StaffAvatar
              userId={userId}
              fullName={profile.full_name}
              avatarUrl={profile.avatar_url}
              scheduleColor={profile.schedule_color}
              size="xl"
            />
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-semibold text-foreground sm:text-xl">
                  {profile.full_name}
                </h2>
                <Badge
                  variant="outline"
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase",
                    profile.role === "admin"
                      ? "border-brand-border bg-brand-subtle text-brand"
                      : "border-[#E5E5E3] bg-secondary text-foreground"
                  )}
                >
                  {profile.role === "admin" && (
                    <ShieldCheck className="size-3" />
                  )}
                  {roleLabel}
                </Badge>
                <Badge
                  variant="outline"
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase",
                    profile.is_active
                      ? "border-status-success-border bg-status-success-subtle text-status-success"
                      : "border-status-warning-border bg-status-warning-subtle text-status-warning"
                  )}
                >
                  {profile.is_active ? "Active" : "Inactive"}
                </Badge>
              </div>
              {profile.job_title && (
                <p className="text-sm font-medium text-foreground">
                  {profile.job_title}
                </p>
              )}
              <p className="truncate text-xs text-muted-foreground">
                {profile.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleAvatarFileChange(e)}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
            <Button
              type="button"
              variant="outline"
              disabled={avatarBusy || !isOnline}
              onClick={handleTriggerUpload}
              className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-4 text-sm font-medium text-foreground hover:bg-secondary"
            >
              {avatarBusy ? (
                <>
                  <Loader2
                    className="size-4 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Updating...
                </>
              ) : (
                <>
                  <Camera
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Upload Photo
                </>
              )}
            </Button>

            {profile.avatar_url && (
              <Button
                type="button"
                variant="outline"
                disabled={avatarBusy || !isOnline}
                onClick={() => void handleRemoveAvatar()}
                className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-3.5 text-sm font-medium text-status-danger hover:bg-status-danger-subtle"
              >
                <Trash2
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Remove
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[#E5E5E3] border-t border-[#E5E5E3] bg-[#F8F8F7] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-3.5 sm:px-6">
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Age
            </p>
            <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
              {age !== null ? `${age} yrs` : "Not set"}
            </p>
          </div>
          <div className="px-5 py-3.5 sm:px-6">
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Hired
            </p>
            <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
              {profile.hired_at ? (
                <>
                  {formatStudioDate(profile.hired_at)}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    · {tenure}
                  </span>
                </>
              ) : (
                "Not set"
              )}
            </p>
          </div>
          <div className="px-5 py-3.5 sm:px-6">
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Daily Rate
            </p>
            <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
              {formatCurrency(dailyRateValue)}
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                / day
              </span>
            </p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Editable Personal & Emergency Contact Card */}
        <Card className="rounded-md border border-[#E5E5E3] bg-card p-5 ring-0 sm:p-6 lg:col-span-2">
          <div className="mb-5 border-b border-[#E5E5E3] pb-3.5">
            <h2 className="text-sm font-semibold text-foreground">
              Personal &amp; Emergency Contact
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Keep your phone number, address, and emergency contact up to date.
            </p>
          </div>

          <PersonalContactForm
            key={personalFormKey}
            profile={profile}
            isOnline={isOnline}
            studioToday={studioToday}
            onSaved={async () => {
              await refreshProfile();
            }}
          />
        </Card>

        <div className="space-y-5">
          {/* Read-Only Employment Details Card */}
          <Card className="rounded-md border border-[#E5E5E3] bg-card p-5 ring-0 sm:p-6">
            <div className="mb-4 border-b border-[#E5E5E3] pb-3">
              <h2 className="text-sm font-semibold text-foreground">
                Employment Details
              </h2>
            </div>

            <dl className="space-y-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Email</dt>
                <dd className="min-w-0 truncate text-right font-medium text-foreground">
                  {profile.email}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Role</dt>
                <dd className="font-medium text-foreground">{roleLabel}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Job Title</dt>
                <dd className="text-right font-medium text-foreground">
                  {profile.job_title ?? "Not set"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Date Hired</dt>
                <dd className="text-right font-medium text-foreground tabular-nums">
                  {profile.hired_at
                    ? formatStudioDate(profile.hired_at)
                    : "Not set"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Tenure</dt>
                <dd className="text-right font-medium text-foreground tabular-nums">
                  {tenure}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Daily Rate</dt>
                <dd className="text-right font-semibold text-foreground tabular-nums">
                  {formatCurrency(dailyRateValue)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Status</dt>
                <dd className="font-medium text-foreground">
                  {profile.is_active ? "Active" : "Inactive"}
                </dd>
              </div>
            </dl>

            <p className="mt-4 border-t border-[#E5E5E3] pt-3 text-xs leading-relaxed text-muted-foreground">
              Employment details and daily rate are managed by studio
              administrators.
            </p>

            {isAdmin && (
              <Button
                asChild
                variant="outline"
                className="mt-3 min-h-11 w-full rounded-md border-[#E5E5E3] bg-card text-xs font-semibold text-foreground hover:bg-secondary"
              >
                <Link to="/admin/staff">
                  Manage in Staff &amp; Access
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            )}
          </Card>

          {/* Security Card */}
          <Card className="rounded-md border border-[#E5E5E3] bg-card p-5 ring-0 sm:p-6">
            <div className="mb-3 border-b border-[#E5E5E3] pb-3">
              <h2 className="text-sm font-semibold text-foreground">
                Security
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Update your password anytime using your current session. Use a
              strong password with at least 8 characters.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => setChangePasswordOpen(true)}
              className="mt-4 min-h-11 w-full justify-center gap-2 rounded-md border-[#E5E5E3] bg-card text-sm font-medium text-foreground hover:bg-secondary"
            >
              <KeyRound
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Change Password
            </Button>
          </Card>
        </div>
      </div>

      <ChangePasswordDialog
        open={changePasswordOpen}
        onOpenChange={setChangePasswordOpen}
      />
    </div>
  );
}
