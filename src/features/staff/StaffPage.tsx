import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import { getStaffInitials } from "@/features/payroll/types";
import { EditStaffDialog } from "@/features/staff/EditStaffDialog";
import { formatStaffError, type StaffStatusFilter } from "@/features/staff/types";
import { useAuth } from "@/hooks/useAuth";
import { formatCurrency } from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase, type Profile } from "@/lib/supabase";
import { cn } from "@/lib/utils";

export function StaffPage() {
  const { user } = useAuth();
  const isOnline = useOnlineStatus();
  const currentUserId = user?.id ?? null;

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [statusFilter, setStatusFilter] = useState<StaffStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [hintExpanded, setHintExpanded] = useState(false);

  const [editTarget, setEditTarget] = useState<Profile | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data, error: queryError } = await supabase
        .from("profiles")
        .select("*")
        .order("is_active", { ascending: false })
        .order("role", { ascending: true })
        .order("full_name", { ascending: true });

      if (!active) return;

      if (queryError) {
        const msg = formatStaffError(queryError);
        setError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      setError(null);
      setProfiles(data ?? []);
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [reloadNonce]);

  const counts = useMemo(() => {
    let active = 0;
    let admins = 0;
    let inactive = 0;
    for (const p of profiles) {
      if (p.is_active) {
        active += 1;
        if (p.role === "admin") admins += 1;
      } else {
        inactive += 1;
      }
    }
    return { active, admins, inactive };
  }, [profiles]);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      if (statusFilter === "active" && !p.is_active) return false;
      if (statusFilter === "inactive" && p.is_active) return false;
      if (q.length > 0) {
        return (
          p.full_name.toLowerCase().includes(q) ||
          p.email.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [profiles, statusFilter, search]);

  const handleRefresh = () => {
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleOpenEdit = (member: Profile) => {
    setEditTarget(member);
    setEditOpen(true);
  };

  const filterOptions: { key: StaffStatusFilter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "active", label: "Active" },
    { key: "inactive", label: "Inactive" },
  ];

  const isTargetLastActiveAdmin =
    editTarget !== null &&
    editTarget.role === "admin" &&
    editTarget.is_active &&
    counts.admins <= 1;

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="ADMINISTRATION"
        title="Staff & Access"
        subtitle="Activate invited accounts, manage studio roles, assign colors, and maintain daily rates."
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={handleRefresh}
            disabled={loading}
            className="min-h-11 rounded-md border-[#E5E5E3] px-3.5"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      {!isOnline && (
        <div className="flex items-center gap-2.5 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" />
          <span>
            You are offline. Account updates are disabled until connection is
            restored.
          </span>
        </div>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Active Staff
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-foreground tabular-nums">
            {counts.active}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Includes admins &amp; active staff
          </p>
        </Card>

        <Card className="rounded-md border border-[#E5E5E3] bg-card p-4 ring-0">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Active Admins
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-foreground tabular-nums">
            {counts.admins}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Full dashboard, payroll &amp; staff access
          </p>
        </Card>

        <Card
          className={cn(
            "rounded-md border bg-card p-4 ring-0",
            counts.inactive > 0
              ? "border-status-warning-border"
              : "border-[#E5E5E3]"
          )}
        >
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Inactive / Pending
          </p>
          <p
            className={cn(
              "mt-1.5 text-2xl font-semibold tabular-nums",
              counts.inactive > 0 ? "text-status-warning" : "text-foreground"
            )}
          >
            {counts.inactive}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Awaiting activation or deactivated
          </p>
        </Card>
      </div>

      {/* Collapsible Onboarding Hint */}
      <Card className="rounded-md border border-[#E5E5E3] bg-card p-0 ring-0">
        <button
          type="button"
          onClick={() => setHintExpanded((prev) => !prev)}
          className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#F8F8F7] focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none"
        >
          <span className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <UserPlus className="size-4 text-brand" />
            How to invite a new team member
          </span>
          {hintExpanded ? (
            <ChevronUp className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          )}
        </button>
        {hintExpanded && (
          <div className="border-t border-[#E5E5E3] bg-[#F8F8F7] px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <p>
                For security, the browser app does not hold a Supabase service
                role key. Create or invite the user in{" "}
                <span className="font-medium text-foreground">
                  Supabase Dashboard → Authentication → Users
                </span>
                . They will automatically appear below as{" "}
                <span className="font-medium text-foreground">Inactive</span>{" "}
                with a ₱0.00 rate — click{" "}
                <span className="font-medium text-foreground">Edit</span> to
                activate them, confirm their role, and set their daily rate.
              </p>
            </div>
          </div>
        )}
      </Card>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#E5E5E3] bg-card p-1">
          {filterOptions.map((opt) => {
            const active = statusFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={cn(
                  "min-h-11 rounded-md px-4 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-secondary"
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-h-11 rounded-md border-[#E5E5E3] bg-card pl-9"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
          {error}
        </div>
      )}

      {loading ? (
        <Card className="flex min-h-48 items-center justify-center rounded-md border border-[#E5E5E3] bg-card p-6 ring-0">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading staff directory...
          </div>
        </Card>
      ) : filteredProfiles.length === 0 ? (
        <Card className="rounded-md border border-[#E5E5E3] bg-card px-6 py-12 text-center text-sm text-muted-foreground ring-0">
          No staff accounts match your current filter.
        </Card>
      ) : (
        <>
          {/* Desktop Table */}
          <Card className="hidden overflow-hidden rounded-md border border-[#E5E5E3] bg-card py-0 ring-0 md:block">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-secondary/60">
                  <TableRow className="border-[#E5E5E3] hover:bg-transparent">
                    <TableHead className="px-4 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Staff Member
                    </TableHead>
                    <TableHead className="px-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Email
                    </TableHead>
                    <TableHead className="px-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Role
                    </TableHead>
                    <TableHead className="px-3 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Daily Rate
                    </TableHead>
                    <TableHead className="px-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Status
                    </TableHead>
                    <TableHead className="px-4 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Action
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredProfiles.map((member) => {
                    const swatch = resolveStaffScheduleColor(
                      member.id,
                      member.schedule_color
                    );
                    const isSelf = member.id === currentUserId;
                    const rateValue = Number(member.daily_rate);
                    const isZeroRate = rateValue <= 0;

                    return (
                      <TableRow key={member.id} className="border-[#E5E5E3]">
                        <TableCell className="px-4">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border text-xs font-semibold"
                              style={{
                                backgroundColor: swatch.bg,
                                borderColor: swatch.border,
                                color: swatch.text,
                              }}
                            >
                              {getStaffInitials(member.full_name)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-foreground">
                                {member.full_name}
                              </span>
                              {isSelf && (
                                <Badge
                                  variant="outline"
                                  className="rounded-md border-[#E5E5E3] bg-secondary px-1.5 py-0 text-[10px] font-semibold text-muted-foreground uppercase"
                                >
                                  You
                                </Badge>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="px-3 text-xs text-muted-foreground">
                          {member.email}
                        </TableCell>
                        <TableCell className="px-3">
                          <Badge
                            variant="outline"
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase",
                              member.role === "admin"
                                ? "border-brand-border bg-brand-subtle text-brand"
                                : "border-[#E5E5E3] bg-secondary text-foreground"
                            )}
                          >
                            {member.role === "admin" && (
                              <ShieldCheck className="size-3" />
                            )}
                            {member.role === "admin" ? "Admin" : "Staff"}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isZeroRate && (
                              <Badge
                                variant="outline"
                                className="rounded-md border-status-warning-border bg-status-warning-subtle px-1.5 py-0 text-[10px] font-semibold text-status-warning"
                              >
                                Unset
                              </Badge>
                            )}
                            <span
                              className={cn(
                                "font-medium tabular-nums",
                                isZeroRate
                                  ? "text-status-warning"
                                  : "text-foreground"
                              )}
                            >
                              {formatCurrency(rateValue)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="px-3">
                          <Badge
                            variant="outline"
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase",
                              member.is_active
                                ? "border-status-success-border bg-status-success-subtle text-status-success"
                                : "border-status-warning-border bg-status-warning-subtle text-status-warning"
                            )}
                          >
                            {member.is_active ? "Active" : "Inactive"}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-4 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleOpenEdit(member)}
                            className="min-h-11 rounded-md border-[#E5E5E3] px-3 text-xs"
                          >
                            <Pencil className="size-3.5" />
                            Edit
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>

          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {filteredProfiles.map((member) => {
              const swatch = resolveStaffScheduleColor(
                member.id,
                member.schedule_color
              );
              const isSelf = member.id === currentUserId;
              const rateValue = Number(member.daily_rate);
              const isZeroRate = rateValue <= 0;

              return (
                <Card
                  key={member.id}
                  className="space-y-3 rounded-md border border-[#E5E5E3] bg-card p-4 ring-0"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border text-xs font-semibold"
                        style={{
                          backgroundColor: swatch.bg,
                          borderColor: swatch.border,
                          color: swatch.text,
                        }}
                      >
                        {getStaffInitials(member.full_name)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {member.full_name}
                          </p>
                          {isSelf && (
                            <Badge
                              variant="outline"
                              className="rounded-md border-[#E5E5E3] bg-secondary px-1.5 py-0 text-[10px] font-semibold text-muted-foreground uppercase"
                            >
                              You
                            </Badge>
                          )}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {member.email}
                        </p>
                      </div>
                    </div>

                    <Badge
                      variant="outline"
                      className={cn(
                        "shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase",
                        member.is_active
                          ? "border-status-success-border bg-status-success-subtle text-status-success"
                          : "border-status-warning-border bg-status-warning-subtle text-status-warning"
                      )}
                    >
                      {member.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#E5E5E3] pt-3">
                    <div className="space-y-1">
                      <Badge
                        variant="outline"
                        className={cn(
                          "rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase",
                          member.role === "admin"
                            ? "border-brand-border bg-brand-subtle text-brand"
                            : "border-[#E5E5E3] bg-secondary text-foreground"
                        )}
                      >
                        {member.role === "admin" ? "Admin" : "Staff"}
                      </Badge>
                      <p
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          isZeroRate ? "text-status-warning" : "text-foreground"
                        )}
                      >
                        {formatCurrency(rateValue)}
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          / day{isZeroRate ? " (unset)" : ""}
                        </span>
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleOpenEdit(member)}
                      className="min-h-11 rounded-md border-[#E5E5E3] px-4 text-xs"
                    >
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      <EditStaffDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        member={editTarget}
        isSelf={editTarget?.id === currentUserId}
        isLastActiveAdmin={isTargetLastActiveAdmin}
        onSaved={handleRefresh}
      />
    </div>
  );
}
