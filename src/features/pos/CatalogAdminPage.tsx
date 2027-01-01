import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pencil, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AddonFormDialog } from "@/features/pos/components/AddonFormDialog";
import { BackdropFormDialog } from "@/features/pos/components/BackdropFormDialog";
import { PackageFormDialog } from "@/features/pos/components/PackageFormDialog";
import {
  ADDON_CATEGORIES,
  BACKDROP_STATUSES,
  BACKDROP_TYPES,
  PACKAGE_CATEGORIES,
  formatBackdropAllowance,
  formatPaxRange,
  formatPrintsSummary,
  getAddonCategoryLabel,
  getBackdropStatusLabel,
  getBackdropTypeLabel,
  getPackageCategoryLabel,
  type AddonRow,
  type BackdropRow,
  type BackdropStatus,
  type PackageRow,
} from "@/features/pos/types";
import { formatDateWindow, formatPrice } from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

function BackdropStatusBadge({ status }: { status: string }) {
  if (status === "low") {
    return (
      <Badge
        variant="outline"
        className="rounded-md border-status-warning-border bg-status-warning-subtle px-2 py-0.5 text-[11px] font-medium text-status-warning"
      >
        Low Stock
      </Badge>
    );
  }
  if (status === "out") {
    return (
      <Badge
        variant="outline"
        className="rounded-md border-status-danger-border bg-status-danger-subtle px-2 py-0.5 text-[11px] font-medium text-status-danger"
      >
        Out of Stock
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="rounded-md border-status-success-border bg-status-success-subtle px-2 py-0.5 text-[11px] font-medium text-status-success"
    >
      Available
    </Badge>
  );
}

export function CatalogAdminPage() {
  const isOnline = useOnlineStatus();
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [addons, setAddons] = useState<AddonRow[]>([]);
  const [backdrops, setBackdrops] = useState<BackdropRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<string>("packages");
  const [pkgCategory, setPkgCategory] = useState<string>("all");
  const [addonCategory, setAddonCategory] = useState<string>("all");
  const [backdropType, setBackdropType] = useState<string>("all");
  const [backdropStatusFilter, setBackdropStatusFilter] =
    useState<string>("all");
  const [showInactive, setShowInactive] = useState(false);

  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const toggleLockRef = useRef<Set<string>>(new Set());
  const [pendingDeactivate, setPendingDeactivate] = useState<{
    kind: "package" | "addon" | "backdrop";
    id: string;
    name: string;
  } | null>(null);

  const [pkgDialogOpen, setPkgDialogOpen] = useState(false);
  const [editingPackage, setEditingPackage] = useState<PackageRow | null>(null);

  const [addonDialogOpen, setAddonDialogOpen] = useState(false);
  const [editingAddon, setEditingAddon] = useState<AddonRow | null>(null);

  const [backdropDialogOpen, setBackdropDialogOpen] = useState(false);
  const [editingBackdrop, setEditingBackdrop] = useState<BackdropRow | null>(
    null
  );

  const loadCatalog = useCallback(async () => {
    setError(null);
    const [pkgRes, addonRes, bdRes] = await Promise.all([
      supabase
        .from("packages")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("addons")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("backdrops")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
    ]);

    if (pkgRes.error || addonRes.error || bdRes.error) {
      const message =
        pkgRes.error?.message ??
        addonRes.error?.message ??
        bdRes.error?.message ??
        "Failed to load catalog.";
      setError(message);
      toast.error(message);
      setLoading(false);
      return;
    }

    setPackages(pkgRes.data ?? []);
    setAddons(addonRes.data ?? []);
    setBackdrops(bdRes.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const setBusy = (id: string, busy: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const executeSetActive = async (
    kind: "package" | "addon" | "backdrop",
    id: string,
    name: string,
    nextValue: boolean,
    throwOnError = false
  ) => {
    if (toggleLockRef.current.has(id)) return;
    if (!isOnline) {
      const msg = "You are offline. Reconnect before updating the catalog.";
      if (throwOnError) throw new Error(msg);
      toast.error(msg);
      return;
    }

    const tableName =
      kind === "package"
        ? "packages"
        : kind === "addon"
          ? "addons"
          : "backdrops";
    const entityLabel =
      kind === "package"
        ? "package"
        : kind === "addon"
          ? "add-on"
          : "backdrop";

    toggleLockRef.current.add(id);
    setBusy(id, true);
    try {
      const { error: updateError } = await supabase
        .from(tableName)
        .update({ is_active: nextValue })
        .eq("id", id);
      if (updateError) {
        const msg = `Failed to update ${entityLabel}: ${updateError.message}`;
        if (throwOnError) throw new Error(msg);
        toast.error(msg);
        return;
      }

      if (kind === "package") {
        setPackages((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, is_active: nextValue } : item
          )
        );
      } else if (kind === "addon") {
        setAddons((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, is_active: nextValue } : item
          )
        );
      } else {
        setBackdrops((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, is_active: nextValue } : item
          )
        );
      }
      toast.success(`${name} ${nextValue ? "activated" : "hidden from POS"}.`);
    } finally {
      toggleLockRef.current.delete(id);
      setBusy(id, false);
    }
  };

  const handleTogglePackageActive = async (pkg: PackageRow) => {
    if (pkg.is_active) {
      setPendingDeactivate({ kind: "package", id: pkg.id, name: pkg.name });
      return;
    }
    await executeSetActive("package", pkg.id, pkg.name, true);
  };

  const handleToggleAddonActive = async (addon: AddonRow) => {
    if (addon.is_active) {
      setPendingDeactivate({ kind: "addon", id: addon.id, name: addon.name });
      return;
    }
    await executeSetActive("addon", addon.id, addon.name, true);
  };

  const handleToggleBackdropActive = async (bd: BackdropRow) => {
    if (bd.is_active) {
      setPendingDeactivate({ kind: "backdrop", id: bd.id, name: bd.name });
      return;
    }
    await executeSetActive("backdrop", bd.id, bd.name, true);
  };

  const handleBackdropStatusChange = async (
    bd: BackdropRow,
    nextStatus: BackdropStatus
  ) => {
    if (bd.status === nextStatus) return;
    setBusy(bd.id, true);
    try {
      const { error: rpcError } = await supabase.rpc("update_backdrop_status", {
        p_backdrop_id: bd.id,
        p_status: nextStatus,
      });
      if (rpcError) {
        toast.error(`Failed to update stock status: ${rpcError.message}`);
        return;
      }
      setBackdrops((prev) =>
        prev.map((item) =>
          item.id === bd.id ? { ...item, status: nextStatus } : item
        )
      );
      toast.success(
        `${bd.name} marked as ${getBackdropStatusLabel(nextStatus)}.`
      );
    } finally {
      setBusy(bd.id, false);
    }
  };

  const filteredPackages = useMemo(() => {
    return packages.filter((pkg) => {
      if (!showInactive && !pkg.is_active) return false;
      if (pkgCategory !== "all" && pkg.category !== pkgCategory) return false;
      return true;
    });
  }, [packages, pkgCategory, showInactive]);

  const filteredAddons = useMemo(() => {
    return addons.filter((addon) => {
      if (!showInactive && !addon.is_active) return false;
      if (addonCategory !== "all" && addon.category !== addonCategory)
        return false;
      return true;
    });
  }, [addons, addonCategory, showInactive]);

  const filteredBackdrops = useMemo(() => {
    return backdrops.filter((bd) => {
      if (!showInactive && !bd.is_active) return false;
      if (backdropType !== "all" && bd.backdrop_type !== backdropType)
        return false;
      if (
        backdropStatusFilter !== "all" &&
        bd.status !== backdropStatusFilter
      )
        return false;
      return true;
    });
  }, [backdrops, backdropType, backdropStatusFilter, showInactive]);

  const handlePrimaryCreate = () => {
    if (activeTab === "addons") {
      setEditingAddon(null);
      setAddonDialogOpen(true);
    } else if (activeTab === "backdrops") {
      setEditingBackdrop(null);
      setBackdropDialogOpen(true);
    } else {
      setEditingPackage(null);
      setPkgDialogOpen(true);
    }
  };

  const primaryCreateLabel =
    activeTab === "addons"
      ? "New Add-on"
      : activeTab === "backdrops"
        ? "New Backdrop"
        : "New Package";

  return (
    <div>
      <PageHeader
        kicker="MENU & INVENTORY"
        title="Catalog & Backdrops"
        subtitle="Manage packages, add-ons, backdrop swatches, stock status, and seasonal date windows."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadCatalog()}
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
              onClick={handlePrimaryCreate}
              className="min-h-10 rounded-md bg-primary text-primary-foreground hover:bg-[#75171A]"
            >
              <Plus className="size-4" strokeWidth={2} />
              {primaryCreateLabel}
            </Button>
          </>
        }
      />

      {error && (
        <div className="mb-4 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
          {error}
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-4">
        <div className="flex flex-col gap-3 border-b border-border sm:flex-row sm:items-center sm:justify-between">
          <TabsList
            variant="line"
            className="h-auto w-full justify-start gap-4 overflow-x-auto p-0 sm:w-auto"
          >
            <TabsTrigger
              value="packages"
              className="min-h-10 flex-none rounded-none px-1 pb-2.5 text-sm font-medium text-muted-foreground after:bottom-0 after:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:after:opacity-100"
            >
              Packages
              <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">
                {packages.length}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="addons"
              className="min-h-10 flex-none rounded-none px-1 pb-2.5 text-sm font-medium text-muted-foreground after:bottom-0 after:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:after:opacity-100"
            >
              Add-ons
              <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">
                {addons.length}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="backdrops"
              className="min-h-10 flex-none rounded-none px-1 pb-2.5 text-sm font-medium text-muted-foreground after:bottom-0 after:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:after:opacity-100"
            >
              Backdrops
              <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">
                {backdrops.length}
              </span>
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-2 pb-2 sm:pb-1">
            <Switch
              id="catalog-show-inactive"
              checked={showInactive}
              onCheckedChange={setShowInactive}
            />
            <Label
              htmlFor="catalog-show-inactive"
              className="cursor-pointer text-xs font-medium text-muted-foreground"
            >
              Show inactive
            </Label>
          </div>
        </div>

        {/* PACKAGES TAB */}
        <TabsContent value="packages" className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={pkgCategory === "all" ? "default" : "outline"}
              onClick={() => setPkgCategory("all")}
              className="min-h-9 rounded-md text-xs"
            >
              All
            </Button>
            {PACKAGE_CATEGORIES.map((cat) => (
              <Button
                key={cat.value}
                type="button"
                size="sm"
                variant={pkgCategory === cat.value ? "default" : "outline"}
                onClick={() => setPkgCategory(cat.value)}
                className="min-h-9 rounded-md text-xs"
              >
                {cat.label}
              </Button>
            ))}
          </div>

          {loading ? (
            <Card className="flex items-center justify-center rounded-md border border-border bg-card py-14 shadow-none ring-0">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </Card>
          ) : filteredPackages.length === 0 ? (
            <Card className="rounded-md border border-border bg-card px-6 py-12 text-center shadow-none ring-0">
              <p className="text-sm font-medium text-foreground">
                No packages match the selected filter.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Create a new package or toggle "Show inactive" to view archived entries.
              </p>
            </Card>
          ) : (
            <>
              {/* Desktop table */}
              <Card className="hidden overflow-hidden rounded-md border border-border bg-card py-0 shadow-none ring-0 md:block">
                <Table>
                  <TableHeader className="bg-secondary/60">
                    <TableRow className="border-border hover:bg-transparent">
                      <TableHead className="px-4 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Package
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Category
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Price
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Session & Pax
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Backdrops
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Prints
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
                    {filteredPackages.map((pkg) => (
                      <TableRow
                        key={pkg.id}
                        className={cn(
                          "border-border hover:bg-secondary/30",
                          !pkg.is_active && "opacity-60"
                        )}
                      >
                        <TableCell className="max-w-[260px] px-4 py-3 whitespace-normal">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground">
                              {pkg.name}
                            </span>
                            {!pkg.allow_promotions && (
                              <Badge
                                variant="outline"
                                className="rounded-md border-border bg-secondary px-1.5 py-0 text-[10px] font-medium text-muted-foreground"
                              >
                                No Promos
                              </Badge>
                            )}
                            {pkg.badge_label && (
                              <Badge
                                variant="outline"
                                className="rounded-md border-brand-border bg-brand-subtle px-1.5 py-0 text-[10px] font-semibold text-brand"
                              >
                                {pkg.badge_label}
                              </Badge>
                            )}
                          </div>
                          {pkg.perks_summary && (
                            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                              {pkg.perks_summary}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <Badge
                            variant="secondary"
                            className="rounded-md border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground"
                          >
                            {getPackageCategoryLabel(pkg.category)}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-3 py-3 text-right font-semibold text-foreground tabular-nums">
                          {formatPrice(pkg.price)}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-foreground tabular-nums">
                          {pkg.duration_mins} min ·{" "}
                          {formatPaxRange(pkg.min_pax, pkg.max_pax)}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                          {formatBackdropAllowance(pkg)}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                          {formatPrintsSummary(pkg)}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                          {formatDateWindow(
                            pkg.available_from,
                            pkg.available_until
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-center">
                          <div className="inline-flex justify-center">
                            <Switch
                              aria-label={`Toggle ${pkg.name} active status`}
                              checked={pkg.is_active}
                              disabled={busyIds.has(pkg.id)}
                              onCheckedChange={() =>
                                void handleTogglePackageActive(pkg)
                              }
                            />
                          </div>
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingPackage(pkg);
                              setPkgDialogOpen(true);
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

              {/* Mobile cards */}
              <div className="space-y-3 md:hidden">
                {filteredPackages.map((pkg) => (
                  <Card
                    key={pkg.id}
                    className={cn(
                      "rounded-md border border-border bg-card p-4 shadow-none ring-0",
                      !pkg.is_active && "opacity-65"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-foreground">
                            {pkg.name}
                          </p>
                          {!pkg.allow_promotions && (
                            <Badge
                              variant="outline"
                              className="rounded-md border-border bg-secondary px-1.5 py-0 text-[10px] font-medium text-muted-foreground"
                            >
                              No Promos
                            </Badge>
                          )}
                          {pkg.badge_label && (
                            <Badge
                              variant="outline"
                              className="rounded-md border-brand-border bg-brand-subtle px-1.5 py-0 text-[10px] font-semibold text-brand"
                            >
                              {pkg.badge_label}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {getPackageCategoryLabel(pkg.category)} ·{" "}
                          {pkg.duration_mins} min ·{" "}
                          {formatPaxRange(pkg.min_pax, pkg.max_pax)}
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold text-foreground tabular-nums">
                        {formatPrice(pkg.price)}
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {formatBackdropAllowance(pkg)} · {formatPrintsSummary(pkg)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {formatDateWindow(pkg.available_from, pkg.available_until)}
                    </p>
                    <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={pkg.is_active}
                          disabled={busyIds.has(pkg.id)}
                          onCheckedChange={() =>
                            void handleTogglePackageActive(pkg)
                          }
                        />
                        <span className="text-xs text-muted-foreground">
                          {pkg.is_active ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingPackage(pkg);
                          setPkgDialogOpen(true);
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
        </TabsContent>

        {/* ADD-ONS TAB */}
        <TabsContent value="addons" className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={addonCategory === "all" ? "default" : "outline"}
              onClick={() => setAddonCategory("all")}
              className="min-h-9 rounded-md text-xs"
            >
              All
            </Button>
            {ADDON_CATEGORIES.map((cat) => (
              <Button
                key={cat.value}
                type="button"
                size="sm"
                variant={addonCategory === cat.value ? "default" : "outline"}
                onClick={() => setAddonCategory(cat.value)}
                className="min-h-9 rounded-md text-xs"
              >
                {cat.label}
              </Button>
            ))}
          </div>

          {loading ? (
            <Card className="flex items-center justify-center rounded-md border border-border bg-card py-14 shadow-none ring-0">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </Card>
          ) : filteredAddons.length === 0 ? (
            <Card className="rounded-md border border-border bg-card px-6 py-12 text-center shadow-none ring-0">
              <p className="text-sm font-medium text-foreground">
                No add-ons match the selected filter.
              </p>
            </Card>
          ) : (
            <>
              <Card className="hidden overflow-hidden rounded-md border border-border bg-card py-0 shadow-none ring-0 md:block">
                <Table>
                  <TableHeader className="bg-secondary/60">
                    <TableRow className="border-border hover:bg-transparent">
                      <TableHead className="px-4 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Add-on
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Category
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Price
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
                    {filteredAddons.map((addon) => (
                      <TableRow
                        key={addon.id}
                        className={cn(
                          "border-border hover:bg-secondary/30",
                          !addon.is_active && "opacity-60"
                        )}
                      >
                        <TableCell className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground">
                              {addon.name}
                            </span>
                            {addon.requires_editing && (
                              <Badge
                                variant="outline"
                                className="rounded-md border-status-warning-border bg-status-warning-subtle px-1.5 py-0 text-[10px] font-semibold text-status-warning uppercase"
                              >
                                Editing
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <Badge
                            variant="secondary"
                            className="rounded-md border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground"
                          >
                            {getAddonCategoryLabel(addon.category)}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-3 py-3 text-right font-semibold text-foreground tabular-nums">
                          {formatPrice(addon.price)}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                          {formatDateWindow(
                            addon.available_from,
                            addon.available_until
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-center">
                          <div className="inline-flex justify-center">
                            <Switch
                              aria-label={`Toggle ${addon.name} active status`}
                              checked={addon.is_active}
                              disabled={busyIds.has(addon.id)}
                              onCheckedChange={() =>
                                void handleToggleAddonActive(addon)
                              }
                            />
                          </div>
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingAddon(addon);
                              setAddonDialogOpen(true);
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
                {filteredAddons.map((addon) => (
                  <Card
                    key={addon.id}
                    className={cn(
                      "rounded-md border border-border bg-card p-4 shadow-none ring-0",
                      !addon.is_active && "opacity-65"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-foreground">
                          {addon.name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-muted-foreground">
                            {getAddonCategoryLabel(addon.category)}
                          </span>
                          {addon.requires_editing && (
                            <Badge
                              variant="outline"
                              className="rounded-md border-status-warning-border bg-status-warning-subtle px-1.5 py-0 text-[10px] font-semibold text-status-warning uppercase"
                            >
                              Editing
                            </Badge>
                          )}
                        </div>
                      </div>
                      <p className="text-sm font-semibold text-foreground tabular-nums">
                        {formatPrice(addon.price)}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={addon.is_active}
                          disabled={busyIds.has(addon.id)}
                          onCheckedChange={() =>
                            void handleToggleAddonActive(addon)
                          }
                        />
                        <span className="text-xs text-muted-foreground">
                          {addon.is_active ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingAddon(addon);
                          setAddonDialogOpen(true);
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
        </TabsContent>

        {/* BACKDROPS TAB */}
        <TabsContent value="backdrops" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={backdropType === "all" ? "default" : "outline"}
                onClick={() => setBackdropType("all")}
                className="min-h-9 rounded-md text-xs"
              >
                All Types
              </Button>
              {BACKDROP_TYPES.map((t) => (
                <Button
                  key={t.value}
                  type="button"
                  size="sm"
                  variant={backdropType === t.value ? "default" : "outline"}
                  onClick={() => setBackdropType(t.value)}
                  className="min-h-9 rounded-md text-xs"
                >
                  {t.label}
                </Button>
              ))}
            </div>

            <Select
              value={backdropStatusFilter}
              onValueChange={setBackdropStatusFilter}
            >
              <SelectTrigger className="h-9 w-40 rounded-md bg-card text-xs">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {BACKDROP_STATUSES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {loading ? (
            <Card className="flex items-center justify-center rounded-md border border-border bg-card py-14 shadow-none ring-0">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </Card>
          ) : filteredBackdrops.length === 0 ? (
            <Card className="rounded-md border border-border bg-card px-6 py-12 text-center shadow-none ring-0">
              <p className="text-sm font-medium text-foreground">
                No backdrops match the selected filter.
              </p>
            </Card>
          ) : (
            <>
              <Card className="hidden overflow-hidden rounded-md border border-border bg-card py-0 shadow-none ring-0 md:block">
                <Table>
                  <TableHeader className="bg-secondary/60">
                    <TableRow className="border-border hover:bg-transparent">
                      <TableHead className="px-4 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Backdrop Swatch
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Type
                      </TableHead>
                      <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Stock Status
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
                    {filteredBackdrops.map((bd) => (
                      <TableRow
                        key={bd.id}
                        className={cn(
                          "border-border hover:bg-secondary/30",
                          !bd.is_active && "opacity-60"
                        )}
                      >
                        <TableCell className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <span
                              className="size-7 shrink-0 rounded-full ring-1 ring-black/15"
                              style={{ backgroundColor: bd.hex_color }}
                            />
                            <div>
                              <p className="font-medium text-foreground">
                                {bd.name}
                              </p>
                              <p className="font-mono text-[11px] text-muted-foreground uppercase">
                                {bd.hex_color}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <Badge
                            variant="outline"
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[11px] font-medium",
                              bd.backdrop_type === "themed"
                                ? "border-brand-border bg-brand-subtle text-brand"
                                : "border-border bg-secondary text-foreground"
                            )}
                          >
                            {getBackdropTypeLabel(bd.backdrop_type)}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <Select
                            value={bd.status}
                            disabled={busyIds.has(bd.id)}
                            onValueChange={(value) =>
                              void handleBackdropStatusChange(
                                bd,
                                value as BackdropStatus
                              )
                            }
                          >
                            <SelectTrigger className="h-9 w-36 rounded-md bg-card text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {BACKDROP_STATUSES.map((s) => (
                                <SelectItem key={s.value} value={s.value}>
                                  {s.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                          {formatDateWindow(
                            bd.available_from,
                            bd.available_until
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-center">
                          <div className="inline-flex justify-center">
                            <Switch
                              aria-label={`Toggle ${bd.name} active status`}
                              checked={bd.is_active}
                              disabled={busyIds.has(bd.id)}
                              onCheckedChange={() =>
                                void handleToggleBackdropActive(bd)
                              }
                            />
                          </div>
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingBackdrop(bd);
                              setBackdropDialogOpen(true);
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:hidden">
                {filteredBackdrops.map((bd) => (
                  <Card
                    key={bd.id}
                    className={cn(
                      "rounded-md border border-border bg-card p-4 shadow-none ring-0",
                      !bd.is_active && "opacity-65"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="size-8 shrink-0 rounded-full ring-1 ring-black/15"
                          style={{ backgroundColor: bd.hex_color }}
                        />
                        <div>
                          <p className="font-semibold text-foreground">
                            {bd.name}
                          </p>
                          <p className="font-mono text-[11px] text-muted-foreground uppercase">
                            {bd.hex_color} ·{" "}
                            {getBackdropTypeLabel(bd.backdrop_type)}
                          </p>
                        </div>
                      </div>
                      <BackdropStatusBadge status={bd.status} />
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <Select
                        value={bd.status}
                        disabled={busyIds.has(bd.id)}
                        onValueChange={(value) =>
                          void handleBackdropStatusChange(
                            bd,
                            value as BackdropStatus
                          )
                        }
                      >
                        <SelectTrigger className="h-10 flex-1 rounded-md bg-card text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {BACKDROP_STATUSES.map((s) => (
                            <SelectItem key={s.value} value={s.value}>
                              {s.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingBackdrop(bd);
                          setBackdropDialogOpen(true);
                        }}
                        className="min-h-10 rounded-md"
                      >
                        <Pencil className="size-3.5" />
                        Edit
                      </Button>
                    </div>
                    <div className="mt-2.5 flex items-center gap-2 border-t border-border pt-2.5">
                      <Switch
                        checked={bd.is_active}
                        disabled={busyIds.has(bd.id)}
                        onCheckedChange={() =>
                          void handleToggleBackdropActive(bd)
                        }
                      />
                      <span className="text-xs text-muted-foreground">
                        {bd.is_active ? "Active" : "Inactive"}
                      </span>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>

      <PackageFormDialog
        open={pkgDialogOpen}
        onOpenChange={setPkgDialogOpen}
        editingPackage={editingPackage}
        backdrops={backdrops}
        onSaved={loadCatalog}
      />

      <AddonFormDialog
        open={addonDialogOpen}
        onOpenChange={setAddonDialogOpen}
        editingAddon={editingAddon}
        onSaved={loadCatalog}
      />

      <BackdropFormDialog
        open={backdropDialogOpen}
        onOpenChange={setBackdropDialogOpen}
        editingBackdrop={editingBackdrop}
        onSaved={loadCatalog}
      />

      <ConfirmActionDialog
        open={pendingDeactivate !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeactivate(null);
        }}
        title={
          pendingDeactivate?.kind === "package"
            ? "Deactivate Package"
            : pendingDeactivate?.kind === "addon"
              ? "Deactivate Add-on"
              : "Deactivate Backdrop"
        }
        confirmLabel="Deactivate"
        tone="destructive"
        onConfirm={async () => {
          if (!pendingDeactivate) return;
          await executeSetActive(
            pendingDeactivate.kind,
            pendingDeactivate.id,
            pendingDeactivate.name,
            false,
            true
          );
        }}
        description={
          pendingDeactivate ? (
            <p>
              Hide{" "}
              <span className="font-semibold text-foreground">
                {pendingDeactivate.name}
              </span>{" "}
              from front-desk POS checkout immediately? Existing orders remain
              intact and you can reactivate it anytime.
            </p>
          ) : null
        }
      />
    </div>
  );
}
