import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { ChevronRight, LogOut, Menu } from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { StaffAvatar } from "@/components/ui/StaffAvatar";
import { getNavGroupsForRole } from "@/config/navigation";
import { useAuth } from "@/hooks/useAuth";
import { isAdminRole, type UserRole } from "@/lib/supabase";
import { cn } from "@/lib/utils";

function RoleBadge({ role }: { role: UserRole }) {
  if (role === "admin") {
    return (
      <Badge
        variant="outline"
        className="rounded-md border-brand-border bg-brand-subtle px-2 py-0.5 text-[10px] font-semibold tracking-wider text-brand uppercase"
      >
        Admin
      </Badge>
    );
  }

  return (
    <Badge
      variant="secondary"
      className="rounded-md border border-[#E5E5E3] bg-secondary px-2 py-0.5 text-[10px] font-semibold tracking-wider text-foreground uppercase"
    >
      Staff
    </Badge>
  );
}

interface SidebarContentProps {
  userId: string | null;
  role: UserRole;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  scheduleColor: string | null;
  onRequestSignOut: () => void;
  onNavigate?: () => void;
  mobile?: boolean;
}

function SidebarContent({
  userId,
  role,
  displayName,
  email,
  avatarUrl,
  scheduleColor,
  onRequestSignOut,
  onNavigate,
  mobile = false,
}: SidebarContentProps) {
  const navGroups = getNavGroupsForRole(role);

  return (
    <div className="flex h-full flex-col justify-start bg-card">
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-[#E5E5E3] px-5">
        <img
          src="/icons/logo-mark.svg"
          alt="24 Studios"
          className="size-8 shrink-0 object-contain"
        />
        <span className="truncate text-[13px] font-semibold tracking-[0.14em] text-foreground uppercase">
          24 Studios
        </span>
      </div>

      <nav
        aria-label="Primary"
        className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4"
      >
        {navGroups.map((group) => (
          <div key={group.section}>
            <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
              {group.section}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "relative flex w-full items-center gap-2.5 rounded-md px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                          mobile ? "min-h-11" : "min-h-10",
                          isActive
                            ? "bg-sidebar-accent font-semibold text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r before:bg-brand"
                            : "font-medium text-muted-foreground hover:bg-sidebar-accent/70 hover:text-foreground"
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={cn(
                              "size-4 shrink-0",
                              isActive ? "text-brand" : "text-muted-foreground"
                            )}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="mt-auto shrink-0 space-y-2 border-t border-[#E5E5E3] p-3">
        <NavLink
          to="/profile"
          onClick={onNavigate}
          aria-label="Open my profile"
          className={({ isActive }) =>
            cn(
              "group flex min-h-11 w-full items-center gap-2.5 rounded-md border px-2 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              isActive
                ? "border-brand-border bg-brand-subtle/40"
                : "border-transparent hover:border-[#E5E5E3] hover:bg-secondary/70"
            )
          }
        >
          {({ isActive }) => (
            <>
              <StaffAvatar
                userId={userId}
                fullName={displayName}
                avatarUrl={avatarUrl}
                scheduleColor={scheduleColor}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <p className="truncate text-xs font-semibold text-foreground">
                    {displayName}
                  </p>
                  <RoleBadge role={role} />
                </div>
                <p className="truncate text-[11px] text-muted-foreground">
                  {email}
                </p>
              </div>
              <ChevronRight
                className={cn(
                  "size-3.5 shrink-0 transition-colors",
                  isActive
                    ? "text-brand"
                    : "text-muted-foreground group-hover:text-foreground"
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </>
          )}
        </NavLink>

        <Button
          type="button"
          variant="outline"
          onClick={onRequestSignOut}
          className={cn(
            "w-full justify-start gap-2 rounded-md border-[#E5E5E3] bg-card text-sm font-medium text-foreground hover:bg-secondary",
            mobile ? "min-h-11" : "min-h-10"
          )}
        >
          <LogOut className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Sign Out
        </Button>
      </div>
    </div>
  );
}

export function AppShell() {
  const { user, profile, signOut } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);

  const userId = profile?.id ?? user?.id ?? null;
  const role: UserRole = isAdminRole(profile?.role) ? "admin" : "staff";
  const displayName =
    profile?.full_name?.trim() || user?.email?.split("@")[0] || "Studio User";
  const email = profile?.email ?? user?.email ?? "";
  const avatarUrl = profile?.avatar_url ?? null;
  const scheduleColor = profile?.schedule_color ?? null;

  const handleConfirmSignOut = async () => {
    setMobileMenuOpen(false);
    await signOut();
    toast.success("Signed out.");
  };

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* Desktop & tablet persistent sidebar */}
      <aside className="sticky top-0 hidden h-screen shrink-0 justify-start border-r border-[#E5E5E3] bg-card md:flex md:w-56 md:flex-col lg:w-60">
        <SidebarContent
          userId={userId}
          role={role}
          displayName={displayName}
          email={email}
          avatarUrl={avatarUrl}
          scheduleColor={scheduleColor}
          onRequestSignOut={() => setSignOutConfirmOpen(true)}
        />
      </aside>

      {/* Mobile navigation drawer */}
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent
          side="left"
          className="w-72 max-w-[85vw] gap-0 border-r border-[#E5E5E3] bg-card p-0 shadow-xs"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>24 Studios Ops Navigation</SheetTitle>
            <SheetDescription>
              Navigate between studio modules and account controls.
            </SheetDescription>
          </SheetHeader>
          <SidebarContent
            userId={userId}
            role={role}
            displayName={displayName}
            email={email}
            avatarUrl={avatarUrl}
            scheduleColor={scheduleColor}
            onRequestSignOut={() => setSignOutConfirmOpen(true)}
            onNavigate={() => setMobileMenuOpen(false)}
            mobile
          />
        </SheetContent>
      </Sheet>

      <ConfirmActionDialog
        open={signOutConfirmOpen}
        onOpenChange={setSignOutConfirmOpen}
        title="Sign Out"
        confirmLabel="Sign Out"
        tone="primary"
        requireOnline={false}
        onConfirm={handleConfirmSignOut}
        description={
          <>
            <p>Sign out of 24 Studios Ops?</p>
            <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2 text-xs text-foreground">
              <p className="font-semibold">{displayName}</p>
              {email && (
                <p className="mt-0.5 text-muted-foreground">{email}</p>
              )}
            </div>
          </>
        }
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile sticky top bar */}
        <header className="sticky top-0 z-30 flex h-14 w-full items-center justify-between gap-2 border-b border-[#E5E5E3] bg-card px-3 md:hidden">
          <div className="flex min-w-0 items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="min-h-10 min-w-10 rounded-md text-foreground hover:bg-secondary"
            >
              <Menu className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </Button>
            <img
              src="/icons/logo-mark.svg"
              alt="24 Studios"
              className="size-7 shrink-0 object-contain"
            />
            <span className="truncate text-xs font-semibold tracking-[0.14em] text-foreground uppercase">
              24 Studios
            </span>
          </div>

          <RoleBadge role={role} />
        </header>

        <main className="min-w-0 flex-1 overflow-x-clip px-4 py-6 sm:px-6 md:px-8 md:py-8">
          <div className="mx-auto w-full max-w-[1400px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
