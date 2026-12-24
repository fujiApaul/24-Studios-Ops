import { useState } from "react";
import { Clock3, Loader2, LogOut, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/hooks/useAuth";

export function PendingActivationPage() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const [isChecking, setIsChecking] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const displayName = profile?.full_name?.trim() || null;
  const email = profile?.email ?? user?.email ?? "your account";
  const missingProfile = profile === null;

  const handleCheckStatus = async () => {
    setIsChecking(true);
    try {
      const updated = await refreshProfile();
      if (updated?.is_active) {
        toast.success("Your account is now active. Redirecting...");
      } else {
        toast.info(
          "Your account is still awaiting activation by a Studio Admin."
        );
      }
    } catch {
      toast.error("Could not check account status. Please try again.");
    } finally {
      setIsChecking(false);
    }
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut();
      toast.success("Signed out.");
    } catch {
      toast.error("Failed to sign out. Please try again.");
      setIsSigningOut(false);
    }
  };

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-background px-4 py-8">
      <section className="w-full max-w-md rounded-md border border-[#E5E5E3] bg-card p-6 shadow-none sm:p-8">
        <div className="flex flex-col items-center text-center">
          <img
            src="/icons/logo-lockup.svg"
            alt="24 Studios"
            className="size-14 object-contain"
          />

          <Badge
            variant="outline"
            className="mt-4 gap-1.5 rounded-md border-status-warning-border bg-status-warning-subtle px-2.5 py-1 text-[11px] font-semibold tracking-wider text-status-warning uppercase"
          >
            <Clock3 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            Pending Activation
          </Badge>

          <h1 className="font-display mt-3 text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">
            Account Pending Activation
          </h1>

          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
            {missingProfile
              ? "We could not find an active studio profile linked to your login yet."
              : "Your studio account has been created, but it has not been activated by an administrator yet."}
          </p>
        </div>

        <div className="mt-5 rounded-md border border-[#E5E5E3] bg-secondary/60 px-4 py-3 text-sm">
          <p className="text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
            Signed In As
          </p>
          {displayName && (
            <p className="mt-1 font-medium text-foreground">{displayName}</p>
          )}
          <p className="truncate text-muted-foreground">{email}</p>
        </div>

        <p className="mt-4 text-center text-sm leading-relaxed text-muted-foreground">
          Please ask a <span className="font-medium text-foreground">Studio Admin</span>{" "}
          to activate your account in <span className="font-medium text-foreground">Staff &amp; Access</span>,
          then click <span className="font-medium text-foreground">Check Status</span> below.
        </p>

        <Separator className="my-6 bg-[#E5E5E3]" />

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Button
            type="button"
            onClick={handleCheckStatus}
            disabled={isChecking || isSigningOut}
            className="min-h-11 flex-1 rounded-md bg-primary text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            {isChecking ? (
              <>
                <Loader2
                  className="size-4 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Checking...
              </>
            ) : (
              <>
                <RefreshCw
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Check Status
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleSignOut}
            disabled={isChecking || isSigningOut}
            className="min-h-11 flex-1 rounded-md border-[#E5E5E3] bg-card text-sm font-medium text-foreground hover:bg-secondary"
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
                Sign Out
              </>
            )}
          </Button>
        </div>
      </section>
    </main>
  );
}
