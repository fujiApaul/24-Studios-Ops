import { useRef, useState, type FormEvent } from "react";
import { AlertCircle, Eye, EyeOff, Loader2, WifiOff } from "lucide-react";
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
import { useAuth } from "@/hooks/useAuth";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";

interface ChangePasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ChangePasswordDialog({
  open,
  onOpenChange,
}: ChangePasswordDialogProps) {
  const { user, profile } = useAuth();
  const isOnline = useOnlineStatus();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const accountEmail = user?.email ?? profile?.email ?? "";

  const resetForm = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setErrorMessage(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && (isSubmitting || submitLockRef.current)) return;
    if (!nextOpen) {
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current) return;
    setErrorMessage(null);

    if (!isOnline || !navigator.onLine) {
      setErrorMessage(
        "You appear to be offline. Reconnect to update your password."
      );
      return;
    }

    if (!accountEmail) {
      setErrorMessage(
        "Could not determine your account email. Please sign out and sign back in."
      );
      return;
    }

    if (currentPassword.length === 0) {
      setErrorMessage("Please enter your current password.");
      return;
    }

    if (newPassword.length < 8) {
      setErrorMessage("New password must be at least 8 characters long.");
      return;
    }

    if (newPassword === currentPassword) {
      setErrorMessage(
        "New password must be different from your current password."
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("New passwords do not match. Please re-enter them.");
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: accountEmail,
        password: currentPassword,
      });

      if (verifyError) {
        const isInvalidCreds =
          verifyError.code === "invalid_credentials" ||
          /invalid login credentials/i.test(verifyError.message);
        setErrorMessage(
          isInvalidCreds
            ? "Current password is incorrect."
            : verifyError.message || "Could not verify your current password."
        );
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        const isSamePassword =
          updateError.code === "same_password" ||
          /different from the old password/i.test(updateError.message);
        setErrorMessage(
          isSamePassword
            ? "New password must be different from your current password."
            : updateError.message || "Unable to update your password right now."
        );
        return;
      }

      resetForm();
      onOpenChange(false);
      toast.success("Password updated.");
    } catch {
      setErrorMessage(
        "Unable to update your password right now. Please try again."
      );
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={!isSubmitting}
        onInteractOutside={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
        className="max-h-[90vh] overflow-y-auto rounded-md border border-[#E5E5E3] bg-[#FFFFFF] p-5 text-[#111111] shadow-xs sm:max-w-md"
      >
        <DialogHeader>
          <p className="text-[11px] font-semibold tracking-[0.12em] text-brand uppercase">
            Account Security
          </p>
          <DialogTitle className="font-display text-xl font-semibold text-[#111111]">
            Change Password
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            {accountEmail
              ? `Update the password for ${accountEmail}.`
              : "Verify your current password and choose a new one."}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4"
          noValidate
        >
          {!isOnline && (
            <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
              <WifiOff
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                You are offline. Reconnect before updating your password.
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2.5 text-sm text-status-danger"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label
              htmlFor="change-current-password"
              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
            >
              Current Password
            </Label>
            <div className="relative">
              <Input
                id="change-current-password"
                name="current-password"
                type={showCurrent ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={isSubmitting}
                aria-invalid={Boolean(errorMessage)}
                className="h-11 rounded-md border-input bg-[#FFFFFF] px-3 pr-11 text-sm text-[#111111] placeholder:text-muted-foreground"
                required
              />
              <button
                type="button"
                onClick={() => setShowCurrent((prev) => !prev)}
                disabled={isSubmitting}
                aria-label={
                  showCurrent ? "Hide current password" : "Show current password"
                }
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {showCurrent ? (
                  <EyeOff className="size-4" strokeWidth={1.75} />
                ) : (
                  <Eye className="size-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="change-new-password"
              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
            >
              New Password
            </Label>
            <div className="relative">
              <Input
                id="change-new-password"
                name="new-password"
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Enter a new password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={isSubmitting}
                aria-invalid={Boolean(errorMessage)}
                className="h-11 rounded-md border-input bg-[#FFFFFF] px-3 pr-11 text-sm text-[#111111] placeholder:text-muted-foreground"
                required
              />
              <button
                type="button"
                onClick={() => setShowNew((prev) => !prev)}
                disabled={isSubmitting}
                aria-label={
                  showNew ? "Hide new password" : "Show new password"
                }
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {showNew ? (
                  <EyeOff className="size-4" strokeWidth={1.75} />
                ) : (
                  <Eye className="size-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Minimum 8 characters
            </p>
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="change-confirm-password"
              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
            >
              Confirm New Password
            </Label>
            <div className="relative">
              <Input
                id="change-confirm-password"
                name="confirm-password"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isSubmitting}
                aria-invalid={Boolean(errorMessage)}
                className="h-11 rounded-md border-input bg-[#FFFFFF] px-3 pr-11 text-sm text-[#111111] placeholder:text-muted-foreground"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirm((prev) => !prev)}
                disabled={isSubmitting}
                aria-label={
                  showConfirm
                    ? "Hide confirm new password"
                    : "Show confirm new password"
                }
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {showConfirm ? (
                  <EyeOff className="size-4" strokeWidth={1.75} />
                ) : (
                  <Eye className="size-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </div>

          <DialogFooter className="-mx-5 -mb-5 mt-2 gap-2 rounded-b-md border-t border-[#E5E5E3] bg-secondary/40 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => handleOpenChange(false)}
              className="min-h-11 rounded-md border-[#E5E5E3] bg-[#FFFFFF] px-4 text-sm font-medium text-[#111111] hover:bg-secondary"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || !isOnline}
              className="min-h-11 rounded-md bg-[#8F1D21] px-4 text-sm font-semibold text-white hover:bg-[#75171A]"
            >
              {isSubmitting && (
                <Loader2
                  className="size-4 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              {isSubmitting ? "Updating..." : "Update Password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
