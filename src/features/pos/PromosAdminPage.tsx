import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pencil, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PromoFormDialog } from "@/features/pos/components/PromoFormDialog";
import {
  PROMO_TYPES,
  getPackageCategoryLabel,
  getPromoTypeLabel,
  type PackageRow,
  type PromotionRow,
} from "@/features/pos/types";
import { formatDateWindow, formatPrice } from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

function formatPromoReward(promo: PromotionRow): string {
  if (promo.promo_type === "freebie_voucher") {
    return promo.freebie_label ?? "Freebie";
  }
  if (promo.promo_type === "percent_per_head") {
    return `${promo.discount_value}% / head`;
  }
  if (promo.promo_type === "percent_order") {
    return `${promo.discount_value}% off order`;
  }
  return `${formatPrice(promo.discount_value)} off`;
}

export function PromosAdminPage() {
  const isOnline = useOnlineStatus();
  const [promos, setPromos] = useState<PromotionRow[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [redemptionCounts, setRedemptionCounts] = useState<Map<string, number>>(
    new Map()
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [showInactive, setShowInactive] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const toggleLockRef = useRef<Set<string>>(new Set());
  const [pendingDeactivate, setPendingDeactivate] =
    useState<PromotionRow | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<PromotionRow | null>(null);

  const loadPromos = useCallback(async () => {
    setError(null);
    const [promosRes, packagesRes, redemptionsRes] = await Promise.all([
      supabase
        .from("promotions")
        .select("*")
        .order("promo_type", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("packages")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("order_promotions")
        .select("promotion_id, orders!inner(payment_status)")
        .neq("orders.payment_status", "voided"),
    ]);

    if (promosRes.error || packagesRes.error || redemptionsRes.error) {
      const message =
        promosRes.error?.message ??
        packagesRes.error?.message ??
        redemptionsRes.error?.message ??
        "Failed to load promotions.";
      setError(message);
      toast.error(message);
      setLoading(false);
      return;
    }

    const counts = new Map<string, number>();
    for (const row of redemptionsRes.data ?? []) {
      counts.set(row.promotion_id, (counts.get(row.promotion_id) ?? 0) + 1);
    }

    setPromos(promosRes.data ?? []);
    setPackages(packagesRes.data ?? []);
    setRedemptionCounts(counts);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadPromos();
  }, [loadPromos]);

  const packageNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const pkg of packages) {
      map.set(pkg.id, pkg.name);
    }
    return map;
  }, [packages]);

  const executeSetActive = async (
    promo: PromotionRow,
    nextValue: boolean,
    throwOnError = false
  ) => {
    if (toggleLockRef.current.has(promo.id)) return;
    if (!isOnline) {
      const msg = "You are offline. Reconnect before updating promotions.";
      if (throwOnError) throw new Error(msg);
      toast.error(msg);
      return;
    }

    toggleLockRef.current.add(promo.id);
    setBusyIds((prev) => new Set(prev).add(promo.id));
    try {
      const { error: updateError } = await supabase
        .from("promotions")
        .update({ is_active: nextValue })
        .eq("id", promo.id);
      if (updateError) {
        const msg = `Failed to update promotion: ${updateError.message}`;
        if (throwOnError) throw new Error(msg);
        toast.error(msg);
        return;
      }
      setPromos((prev) =>
        prev.map((item) =>
          item.id === promo.id ? { ...item, is_active: nextValue } : item
        )
      );
      toast.success(
        `${promo.name} ${nextValue ? "activated" : "deactivated"}.`
      );
    } finally {
      toggleLockRef.current.delete(promo.id);
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(promo.id);
        return next;
      });
    }
  };

  const handleToggleActive = async (promo: PromotionRow) => {
    if (promo.is_active) {
      setPendingDeactivate(promo);
      return;
    }
    await executeSetActive(promo, true);
  };

  const filteredPromos = useMemo(() => {
    return promos.filter((promo) => {
      if (!showInactive && !promo.is_active) return false;
      if (typeFilter !== "all" && promo.promo_type !== typeFilter) return false;
      return true;
    });
  }, [promos, typeFilter, showInactive]);

  const renderEligibility = (promo: PromotionRow) => {
    const chips: string[] = [];
    if (promo.requires_id) chips.push("Valid ID");
    if (promo.requires_paid_booking) chips.push("Paid Booking");
    if (promo.applies_to_categories && promo.applies_to_categories.length > 0) {
      chips.push(
        promo.applies_to_categories.map(getPackageCategoryLabel).join(", ")
      );
    }
    if (
      promo.applies_to_package_ids &&
      promo.applies_to_package_ids.length > 0
    ) {
      const names = promo.applies_to_package_ids.map(
        (id) => packageNameById.get(id) ?? "Package"
      );
      chips.push(names.length <= 2 ? names.join(", ") : `${names.length} pkgs`);
    }

    if (chips.length === 0) {
      return (
        <span className="text-xs text-muted-foreground">All orders</span>
      );
    }

    return (
      <div className="flex flex-wrap gap-1">
        {chips.map((label) => (
          <Badge
            key={label}
            variant="outline"
            className="rounded-md border-border bg-background px-1.5 py-0 text-[10px] font-medium text-foreground"
          >
            {label}
          </Badge>
        ))}
      </div>
    );
  };

  const renderRedemptions = (promo: PromotionRow) => {
    const used = redemptionCounts.get(promo.id) ?? 0;
    if (promo.max_redemptions === null) {
      return (
        <div className="text-xs tabular-nums">
          <span className="font-medium text-foreground">{used} used</span>
          <span className="block text-[11px] text-muted-foreground">
            Unlimited
          </span>
        </div>
      );
    }
    const remaining = Math.max(0, promo.max_redemptions - used);
    const exhausted = remaining === 0;
    return (
      <div className="text-xs tabular-nums">
        <span className="font-semibold text-foreground">
          {used} / {promo.max_redemptions}
        </span>
        <span
          className={cn(
            "block text-[11px] font-medium",
            exhausted ? "text-status-danger" : "text-muted-foreground"
          )}
        >
          {exhausted ? "Cap reached" : `${remaining} left`}
        </span>
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        kicker="DISCOUNTS & PERKS"
        title="Promotions & Vouchers"
        subtitle="Manage per-head ID discounts, order promos, fixed ₱ offers, and capped freebie vouchers."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadPromos()}
              disabled={loading}
              className="min-h-10 rounded-md border-border bg-card"
            >
              <RefreshCw
                className={cn("size-4", loading && "animate-spin")}
                strokeWidth={1.75}
              />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button
              type="button"
              onClick={() => {
                setEditingPromo(null);
                setDialogOpen(true);
              }}
              className="min-h-10 rounded-md bg-primary text-primary-foreground hover:bg-[#75171A]"
            >
              <Plus className="size-4" strokeWidth={2} />
              New Promotion
            </Button>
          </>
        }
      />

      {error && (
        <div className="mb-4 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
          {error}
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={typeFilter === "all" ? "default" : "outline"}
            onClick={() => setTypeFilter("all")}
            className="min-h-9 rounded-md text-xs"
          >
            All Types
          </Button>
          {PROMO_TYPES.map((t) => (
            <Button
              key={t.value}
              type="button"
              size="sm"
              variant={typeFilter === t.value ? "default" : "outline"}
              onClick={() => setTypeFilter(t.value)}
              className="min-h-9 rounded-md text-xs"
            >
              {t.label}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Switch
            id="promos-show-inactive"
            checked={showInactive}
            onCheckedChange={setShowInactive}
          />
          <Label
            htmlFor="promos-show-inactive"
            className="cursor-pointer text-xs font-medium text-muted-foreground"
          >
            Show inactive
          </Label>
        </div>
      </div>

      {loading ? (
        <Card className="flex items-center justify-center rounded-md border border-border bg-card py-14 shadow-none ring-0">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </Card>
      ) : filteredPromos.length === 0 ? (
        <Card className="rounded-md border border-border bg-card px-6 py-12 text-center shadow-none ring-0">
          <p className="text-sm font-medium text-foreground">
            No promotions match the selected filter.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Create a promotion or toggle "Show inactive" to view disabled offers.
          </p>
        </Card>
      ) : (
        <>
          <Card className="hidden overflow-hidden rounded-md border border-border bg-card py-0 shadow-none ring-0 md:block">
            <Table>
              <TableHeader className="bg-secondary/60">
                <TableRow className="border-border hover:bg-transparent">
                  <TableHead className="px-4 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Promotion
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Type
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Reward
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Eligibility Rules
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Redemptions
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Window
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-center text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Active
                  </TableHead>
                  <TableHead className="px-4 py-2.5 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPromos.map((promo) => (
                  <TableRow
                    key={promo.id}
                    className={cn(
                      "border-border hover:bg-secondary/30",
                      !promo.is_active && "opacity-60"
                    )}
                  >
                    <TableCell className="max-w-[260px] px-4 py-3 whitespace-normal">
                      <p className="font-medium text-foreground">{promo.name}</p>
                      {promo.code && (
                        <Badge
                          variant="outline"
                          className="mt-1 rounded-md border-border bg-secondary px-1.5 py-0 font-mono text-[10px] font-semibold text-foreground"
                        >
                          {promo.code}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      <Badge
                        variant="outline"
                        className={cn(
                          "rounded-md px-2 py-0.5 text-[11px] font-medium",
                          promo.promo_type === "freebie_voucher"
                            ? "border-brand-border bg-brand-subtle text-brand"
                            : "border-border bg-secondary text-foreground"
                        )}
                      >
                        {getPromoTypeLabel(promo.promo_type)}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[180px] px-3 py-3 text-xs font-semibold whitespace-normal text-foreground tabular-nums">
                      {formatPromoReward(promo)}
                    </TableCell>
                    <TableCell className="max-w-[220px] px-3 py-3 whitespace-normal">
                      {renderEligibility(promo)}
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      {renderRedemptions(promo)}
                    </TableCell>
                    <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                      {formatDateWindow(promo.starts_at, promo.ends_at)}
                    </TableCell>
                    <TableCell className="px-3 py-3 text-center">
                      <div className="inline-flex justify-center">
                        <Switch
                          aria-label={`Toggle ${promo.name} active status`}
                          checked={promo.is_active}
                          disabled={busyIds.has(promo.id)}
                          onCheckedChange={() => void handleToggleActive(promo)}
                        />
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingPromo(promo);
                          setDialogOpen(true);
                        }}
                        className="min-h-9 rounded-md border-border"
                      >
                        <Pencil className="size-3.5" strokeWidth={1.75} />
                        Edit
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          <div className="space-y-3 md:hidden">
            {filteredPromos.map((promo) => (
              <Card
                key={promo.id}
                className={cn(
                  "rounded-md border border-border bg-card p-4 shadow-none ring-0",
                  !promo.is_active && "opacity-65"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">{promo.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className={cn(
                          "rounded-md px-1.5 py-0 text-[10px] font-medium",
                          promo.promo_type === "freebie_voucher"
                            ? "border-brand-border bg-brand-subtle text-brand"
                            : "border-border bg-secondary text-foreground"
                        )}
                      >
                        {getPromoTypeLabel(promo.promo_type)}
                      </Badge>
                      {promo.code && (
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {promo.code}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {renderRedemptions(promo)}
                  </div>
                </div>
                <p className="mt-2 text-xs font-semibold text-foreground tabular-nums">
                  {formatPromoReward(promo)}
                </p>
                <div className="mt-2">{renderEligibility(promo)}</div>
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  {formatDateWindow(promo.starts_at, promo.ends_at)}
                </p>
                <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={promo.is_active}
                      disabled={busyIds.has(promo.id)}
                      onCheckedChange={() => void handleToggleActive(promo)}
                    />
                    <span className="text-xs text-muted-foreground">
                      {promo.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditingPromo(promo);
                      setDialogOpen(true);
                    }}
                    className="min-h-10 rounded-md"
                  >
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <PromoFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingPromo={editingPromo}
        packages={packages}
        onSaved={loadPromos}
      />

      <ConfirmActionDialog
        open={pendingDeactivate !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeactivate(null);
        }}
        title="Deactivate Promotion"
        confirmLabel="Deactivate"
        tone="destructive"
        onConfirm={async () => {
          if (!pendingDeactivate) return;
          await executeSetActive(pendingDeactivate, false, true);
        }}
        description={
          pendingDeactivate ? (
            <>
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2 text-xs text-foreground">
                <span className="font-semibold">{pendingDeactivate.name}</span>
                {pendingDeactivate.code && (
                  <Badge
                    variant="outline"
                    className="rounded-md border-[#E5E5E3] bg-card px-1.5 py-0 font-mono text-[10px] font-semibold text-foreground"
                  >
                    {pendingDeactivate.code}
                  </Badge>
                )}
              </div>
              <p>
                Deactivating this promotion will immediately hide it from
                front-desk POS checkout. Existing redemptions remain recorded
                and you can reactivate it anytime.
              </p>
            </>
          ) : null
        }
      />
    </div>
  );
}
