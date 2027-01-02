import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { AuthLoadingScreen } from "@/components/layout/AuthLoadingScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/lib/supabase";

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const {
    session,
    user,
    isActive,
    isPasswordRecovery,
    recoveryError,
    loading,
    clearPasswordRecovery,
    clearRecoveryError,
    signOut,
  } = useAuth();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  if (loading) {
    return <AuthLoadingScreen />;
  }

  // State 3: Already signed in normally without recovery mode active
  if (session && !isPasswordRecovery && !recoveryError) {
    return (
      <Navigate to={isActive ? "/today" : "/pending-activation"} replace />
    );
  }

  const handleRequestNewLink = () => {
    clearRecoveryError();
    clearPasswordRecovery();
    navigate("/login?mode=forgot", { replace: true });
  };

  const handleBackToLogin = () => {
    clearRecoveryError();
    clearPasswordRecovery();
    navigate("/login", { replace: true });
  };

  // State 2: Expired, invalid, or already-used recovery link (or no session)
  if (!session || recoveryError !== null) {
    return (
      <main className="flex min-h-screen w-full items-center justify-center bg-background px-4 py-8">
        <section className="w-full max-w-[400px] rounded-md border border-[#E5E5E3] bg-card p-6 shadow-none sm:p-8">
          <div className="flex flex-col items-center text-center">
            <img
              src="/icons/logo-lockup.svg"
              alt="24 Studios"
              className="size-14 object-contain"
            />
            <p className="mt-4 text-[11px] font-semibold tracking-[0.12em] text-status-warning uppercase">
              Recovery Link Expired
            </p>
            <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">
              Reset Link Expired
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              This password reset link has expired, is invalid, or has already
              been used. Please request a new link to continue.
            </p>
          </div>

          {recoveryError?.description && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-md border border-status-warning-border bg-status-warning-subtle px-3 py-2.5 text-sm text-status-warning"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{recoveryError.description}</span>
            </div>
          )}

          <div className="mt-6 space-y-2.5">
            <Button
              type="button"
              onClick={handleRequestNewLink}
              className="min-h-11 w-full rounded-md bg-primary text-sm font-medium text-primary-foreground hover:bg-[#75171A]"
            >
              Request a New Reset Link
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleBackToLogin}
              className="min-h-11 w-full rounded-md border-[#E5E5E3] bg-card text-sm font-medium text-foreground hover:bg-secondary"
            >
              Back to Sign In
            </Button>
          </div>
        </section>
      </main>
    );
  }

  // State 1: Active recovery session
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (newPassword.length < 8) {
      const msg = "Password must be at least 8 characters long.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (newPassword !== confirmPassword) {
      const msg = "Passwords do not match. Please re-enter them.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (!navigator.onLine) {
      const msg =
        "You appear to be offline. Reconnect to update your password.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        setErrorMessage(error.message);
        toast.error(error.message);
        return;
      }

      clearPasswordRecovery();
      clearRecoveryError();
      toast.success("Password updated successfully.");
      navigate(isActive ? "/today" : "/pending-activation", { replace: true });
    } catch {
      const fallback = "Unable to update your password right now. Please try again.";
      setErrorMessage(fallback);
      toast.error(fallback);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelAndSignOut = async () => {
    setIsSigningOut(true);
    try {
      clearPasswordRecovery();
      clearRecoveryError();
      await signOut();
      toast.success("Signed out.");
      navigate("/login", { replace: true });
    } catch {
      toast.error("Failed to sign out. Please try again.");
      setIsSigningOut(false);
    }
  };

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-background px-4 py-8">
      <section className="w-full max-w-[400px] rounded-md border border-[#E5E5E3] bg-card p-6 shadow-none sm:p-8">
        <div className="flex flex-col items-center text-center">
          <img
            src="/icons/logo-lockup.svg"
            alt="24 Studios"
            className="size-14 object-contain"
          />
          <p className="mt-4 text-[11px] font-semibold tracking-[0.12em] text-brand uppercase">
            Password Recovery
          </p>
          <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">
            Set New Password
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {user?.email
              ? `Create a new password for ${user.email}`
              : "Choose a new password for your 24 Studios account"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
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
              htmlFor="new-password"
              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
            >
              New Password
            </Label>
            <div className="relative">
              <Input
                id="new-password"
                name="new-password"
                type={showNewPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Enter a new password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={isSubmitting || isSigningOut}
                aria-invalid={Boolean(errorMessage)}
                className="h-11 rounded-md border-input bg-card px-3 pr-11 text-sm text-foreground placeholder:text-muted-foreground"
                required
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                disabled={isSubmitting || isSigningOut}
                aria-label={showNewPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {showNewPassword ? (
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
              htmlFor="confirm-password"
              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
            >
              Confirm New Password
            </Label>
            <div className="relative">
              <Input
                id="confirm-password"
                name="confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={isSubmitting || isSigningOut}
                aria-invalid={Boolean(errorMessage)}
                className="h-11 rounded-md border-input bg-card px-3 pr-11 text-sm text-foreground placeholder:text-muted-foreground"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                disabled={isSubmitting || isSigningOut}
                aria-label={
                  showConfirmPassword ? "Hide password" : "Show password"
                }
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {showConfirmPassword ? (
                  <EyeOff className="size-4" strokeWidth={1.75} />
                ) : (
                  <Eye className="size-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            disabled={isSubmitting || isSigningOut}
            className="min-h-11 w-full rounded-md bg-primary text-sm font-medium text-primary-foreground hover:bg-[#75171A]"
          >
            {isSubmitting ? (
              <>
                <Loader2
                  className="size-4 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Updating Password...
              </>
            ) : (
              "Update Password"
            )}
          </Button>
        </form>

        <Separator className="my-6 bg-[#E5E5E3]" />

        <Button
          type="button"
          variant="outline"
          onClick={handleCancelAndSignOut}
          disabled={isSubmitting || isSigningOut}
          className="min-h-11 w-full rounded-md border-[#E5E5E3] bg-card text-sm font-medium text-foreground hover:bg-secondary"
        >
          {isSigningOut ? (
            <>
              <Loader2
                className="size-4 animate-spin"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Signing Out...
            </>
          ) : (
            <>
              <LogOut
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Cancel &amp; Sign Out
            </>
          )}
        </Button>
      </section>
    </main>
  );
}
