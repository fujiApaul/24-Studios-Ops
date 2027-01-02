import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/lib/supabase";

export function LoginPage() {
  const { signIn } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [mode, setMode] = useState<"signin" | "forgot">(() =>
    searchParams.get("mode") === "forgot" ? "forgot" : "signin"
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleOpenForgot = () => {
    setErrorMessage(null);
    setResetSent(false);
    setMode("forgot");
  };

  const handleBackToSignIn = () => {
    setErrorMessage(null);
    setResetSent(false);
    setMode("signin");
    if (searchParams.has("mode")) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      const msg = "Please enter both your email address and password.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await signIn(trimmedEmail, password);
      if (error) {
        setErrorMessage(error);
        toast.error(error);
        return;
      }
      toast.success("Welcome back to 24 Studios Ops.");
    } catch {
      const fallback = "Unable to sign in right now. Please try again.";
      setErrorMessage(fallback);
      toast.error(fallback);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      const msg = "Please enter a valid email address.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (!navigator.onLine) {
      const msg =
        "You appear to be offline. Reconnect to request a password reset link.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        trimmedEmail,
        {
          redirectTo: `${window.location.origin}/reset-password`,
        }
      );
      if (error) {
        console.error("Password reset request error:", error.message);
      }
      setResetSent(true);
    } catch (err) {
      console.error("Password reset request failed:", err);
      setResetSent(true);
    } finally {
      setIsSubmitting(false);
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
            {mode === "forgot" ? "Password Recovery" : "Studio Access"}
          </p>
          <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">
            {mode === "forgot" ? "Reset Password" : "24 Studios Ops"}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {mode === "forgot"
              ? "Enter your email to receive a password reset link."
              : "Internal studio management & front desk workspace"}
          </p>
        </div>

        {mode === "signin" ? (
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
                htmlFor="login-email"
                className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
              >
                Email Address
              </Label>
              <Input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="name@24studios.ph"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={isSubmitting}
                aria-invalid={Boolean(errorMessage)}
                className="h-11 rounded-md border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="login-password"
                className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
              >
                Password
              </Label>
              <div className="relative">
                <Input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(errorMessage)}
                  className="h-11 rounded-md border-input bg-card px-3 pr-11 text-sm text-foreground placeholder:text-muted-foreground"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={isSubmitting}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" strokeWidth={1.75} />
                  ) : (
                    <Eye className="size-4" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Button
                type="submit"
                disabled={isSubmitting}
                className="min-h-11 w-full rounded-md bg-primary text-sm font-medium text-primary-foreground hover:bg-[#75171A]"
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="size-4 animate-spin"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    Signing In...
                  </>
                ) : (
                  "Sign In"
                )}
              </Button>

              <button
                type="button"
                onClick={handleOpenForgot}
                disabled={isSubmitting}
                className="flex min-h-11 w-full items-center justify-center rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                Forgot password?
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-6 space-y-4">
            {resetSent ? (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-md border border-status-success-border bg-status-success-subtle px-3.5 py-3 text-sm leading-relaxed text-status-success"
              >
                <CheckCircle2
                  className="mt-0.5 size-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  If an account exists for that email, a password reset link has
                  been sent. Please check your inbox and spam folder.
                </span>
              </div>
            ) : (
              <form
                onSubmit={handleResetSubmit}
                className="space-y-4"
                noValidate
              >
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
                    htmlFor="forgot-email"
                    className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                  >
                    Email Address
                  </Label>
                  <Input
                    id="forgot-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="name@24studios.ph"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(errorMessage)}
                    className="h-11 rounded-md border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground"
                    required
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-11 w-full rounded-md bg-primary text-sm font-medium text-primary-foreground hover:bg-[#75171A]"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2
                        className="size-4 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      Sending Link...
                    </>
                  ) : (
                    "Send Reset Link"
                  )}
                </Button>
              </form>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={handleBackToSignIn}
              disabled={isSubmitting}
              className="min-h-11 w-full rounded-md border-[#E5E5E3] bg-card text-sm font-medium text-foreground hover:bg-secondary"
            >
              Back to Sign In
            </Button>
          </div>
        )}

        <Separator className="my-6 bg-[#E5E5E3]" />

        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          Accounts are invite-only. Contact a Studio Admin if you need access or
          assistance signing in.
        </p>
      </section>
    </main>
  );
}
