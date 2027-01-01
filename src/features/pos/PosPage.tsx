import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Gift,
  Info,
  Link2,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { BackdropStatusDialog } from "@/features/pos/components/BackdropStatusDialog";
import { OpenDepositsTab } from "@/features/pos/OpenDepositsTab";
import { OrdersHistoryTab } from "@/features/pos/OrdersHistoryTab";
import {
  ADDON_CATEGORIES,
  PACKAGE_CATEGORIES,
  PAYMENT_METHODS,
  computeExtraBackdropsNeeded,
  computeMonetaryPromoPreview,
  formatBackdropAllowance,
  formatPaxRange,
  formatPrintsSummary,
  getPackageCategoryLabel,
  getPaymentMethodLabel,
  isAdditionalPaxAddon,
  isExtraBackdropAddon,
  isPromoApplicableToPackage,
  isPromoExhausted,
  parseCreatePosOrderResponse,
  roundMoney,
  type ActivePromotion,
  type AddonRow,
  type BackdropRow,
  type BackdropStatus,
  type BookingType,
  type LinkablePosOrder,
  type OrderWithRelations,
  type PackageRow,
  type PaymentMethod,
  type StudioSettingsRow,
} from "@/features/pos/types";
import { useAuth } from "@/hooks/useAuth";
import {
  formatCurrency,
  formatPrice,
  formatStudioTime,
  getStudioToday,
  isWithinDateWindow,
  studioDateTimeLocalToIso,
  toStudioDateTimeLocalValue,
} from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

function getDefaultSessionLocalValue(): string {
  const nextHour = new Date();
  nextHour.setMinutes(0, 0, 0);
  nextHour.setHours(nextHour.getHours() + 1);
  return toStudioDateTimeLocalValue(nextHour);
}

function mergeOrdersById(
  first: OrderWithRelations[],
  second: OrderWithRelations[]
): OrderWithRelations[] {
  const map = new Map<string, OrderWithRelations>();
  for (const order of first) map.set(order.id, order);
  for (const order of second) map.set(order.id, order);
  return Array.from(map.values()).sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

const ORDER_SELECT_QUERY =
  "*, order_items(*), order_backdrops(*, backdrops(hex_color, backdrop_type)), order_promotions(*, promotions(code)), order_payments(*)";

export function PosPage() {
  const { isAdmin } = useAuth();
  const isOnline = useOnlineStatus();

  // Top-level tab state
  const [posTab, setPosTab] = useState<string>("checkout");

  // Remote data
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [addons, setAddons] = useState<AddonRow[]>([]);
  const [backdrops, setBackdrops] = useState<BackdropRow[]>([]);
  const [activePromotions, setActivePromotions] = useState<ActivePromotion[]>(
    []
  );
  const [settings, setSettings] = useState<StudioSettingsRow | null>(null);
  const [staffNameById, setStaffNameById] = useState<Map<string, string>>(
    new Map()
  );
  const [orders, setOrders] = useState<OrderWithRelations[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Catalog navigation state
  const [searchQuery, setSearchQuery] = useState("");
  const [pkgCategoryTab, setPkgCategoryTab] = useState<string>("solo_duo");
  const [addonCategoryTab, setAddonCategoryTab] =
    useState<string>("photo_session");
  const [policyExpanded, setPolicyExpanded] = useState(false);
  const [showOrderNote, setShowOrderNote] = useState(false);
  const [showVoucherRef, setShowVoucherRef] = useState(false);
  const [showManualDiscount, setShowManualDiscount] = useState(false);
  const [backdropStockDialogOpen, setBackdropStockDialogOpen] = useState(false);

  // Linked mid-shoot add-on order state
  const [linkedParentOrder, setLinkedParentOrder] =
    useState<LinkablePosOrder | null>(null);
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const [linkSearch, setLinkSearch] = useState("");
  const [linkableOrders, setLinkableOrders] = useState<LinkablePosOrder[]>([]);
  const [loadingLinkable, setLoadingLinkable] = useState(false);

  // Cart & order state
  const [bookingType, setBookingType] = useState<BookingType>("walk_in");
  const [sessionAtLocal, setSessionAtLocal] = useState<string>("");
  const [customerName, setCustomerName] = useState("");
  const [basePax, setBasePax] = useState(1);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(
    null
  );
  const [cartAddons, setCartAddons] = useState<Record<string, number>>({});
  const [selectedBackdropIds, setSelectedBackdropIds] = useState<string[]>([]);

  // Promotions state
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [selectedMonetaryPromoId, setSelectedMonetaryPromoId] = useState<
    string | null
  >(null);
  const [manualFreebiePromoIds, setManualFreebiePromoIds] = useState<string[]>(
    []
  );
  const [dismissedAutoPromoIds, setDismissedAutoPromoIds] = useState<string[]>(
    []
  );
  const [eligibleHeads, setEligibleHeads] = useState(1);
  const [idVerified, setIdVerified] = useState(false);
  const [voucherNotes, setVoucherNotes] = useState("");
  const [manualDiscountInput, setManualDiscountInput] = useState("");

  // Payment & handoff state
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [bookingPayMode, setBookingPayMode] = useState<"full" | "deposit">(
    "full"
  );
  const [depositAmountInput, setDepositAmountInput] = useState("");
  const [orderNotes, setOrderNotes] = useState("");
  const [createKanbanTask, setCreateKanbanTask] = useState(true);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const submitInFlightRef = useRef(false);

  const defaultReservationFee = settings?.default_reservation_fee ?? 300;

  const refreshPromotions = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_active_promotions");
    if (error) {
      toast.error(`Failed to refresh promotions: ${error.message}`);
      return;
    }
    setActivePromotions(data ?? []);
  }, []);

  const loadLinkableOrders = useCallback(async () => {
    setLoadingLinkable(true);
    try {
      const { data, error } = await supabase.rpc("get_linkable_pos_orders");
      if (error) {
        toast.error(`Failed to load linkable orders: ${error.message}`);
        return;
      }
      setLinkableOrders(data ?? []);
    } finally {
      setLoadingLinkable(false);
    }
  }, []);

  const filteredLinkableOrders = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    if (!q) return linkableOrders;
    return linkableOrders.filter(
      (order) =>
        order.order_no.toLowerCase().includes(q) ||
        order.customer_name.toLowerCase().includes(q) ||
        (order.package_name ?? "").toLowerCase().includes(q)
    );
  }, [linkableOrders, linkSearch]);

  const voucherRefVisible =
    showVoucherRef ||
    voucherNotes.trim().length > 0 ||
    manualFreebiePromoIds.length > 0;
  const orderNoteVisible = showOrderNote || orderNotes.trim().length > 0;
  const manualDiscountVisible =
    isAdmin && (showManualDiscount || manualDiscountInput.trim().length > 0);

  const refreshOrders = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const [recentRes, depositRes] = await Promise.all([
        supabase
          .from("orders")
          .select(ORDER_SELECT_QUERY)
          .order("created_at", { ascending: false })
          .limit(150),
        supabase
          .from("orders")
          .select(ORDER_SELECT_QUERY)
          .eq("payment_status", "deposit")
          .order("session_at", { ascending: true }),
      ]);

      if (recentRes.error || depositRes.error) {
        const message =
          recentRes.error?.message ??
          depositRes.error?.message ??
          "Failed to load orders.";
        toast.error(message);
        return;
      }

      setOrders(
        mergeOrdersById(recentRes.data ?? [], depositRes.data ?? [])
      );
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  const loadInitialData = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const today = getStudioToday();
      const [pkgRes, addonRes, bdRes, promosRes, settingsRes, staffRes] =
        await Promise.all([
          supabase
            .from("packages")
            .select("*")
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true }),
          supabase
            .from("addons")
            .select("*")
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true }),
          supabase
            .from("backdrops")
            .select("*")
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true }),
          supabase.rpc("get_active_promotions"),
          supabase.from("studio_settings").select("*").eq("id", 1).maybeSingle(),
          supabase.rpc("get_staff_directory"),
        ]);

      if (
        pkgRes.error ||
        addonRes.error ||
        bdRes.error ||
        promosRes.error ||
        settingsRes.error
      ) {
        const message =
          pkgRes.error?.message ??
          addonRes.error?.message ??
          bdRes.error?.message ??
          promosRes.error?.message ??
          settingsRes.error?.message ??
          "Failed to load POS catalog.";
        setCatalogError(message);
        toast.error(message);
        return;
      }

      setPackages(
        (pkgRes.data ?? []).filter((p) =>
          isWithinDateWindow(today, p.available_from, p.available_until)
        )
      );
      setAddons(
        (addonRes.data ?? []).filter((a) =>
          isWithinDateWindow(today, a.available_from, a.available_until)
        )
      );
      setBackdrops(
        (bdRes.data ?? []).filter((b) =>
          isWithinDateWindow(today, b.available_from, b.available_until)
        )
      );
      setActivePromotions(promosRes.data ?? []);

      if (settingsRes.data) {
        setSettings(settingsRes.data);
        setCreateKanbanTask(settingsRes.data.auto_create_kanban_on_order);
      }

      if (!staffRes.error && staffRes.data) {
        const map = new Map<string, string>();
        for (const member of staffRes.data) {
          map.set(member.id, member.full_name);
        }
        setStaffNameById(map);
      }
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
    void refreshOrders();
  }, [loadInitialData, refreshOrders]);

  // Derived catalog lookups
  const hasSeasonalPackages = useMemo(
    () => packages.some((pkg) => pkg.category === "seasonal"),
    [packages]
  );

  const visiblePackageTabs = useMemo(
    () =>
      PACKAGE_CATEGORIES.filter(
        (cat) => cat.value !== "seasonal" || hasSeasonalPackages
      ),
    [hasSeasonalPackages]
  );

  useEffect(() => {
    if (pkgCategoryTab === "seasonal" && !hasSeasonalPackages) {
      setPkgCategoryTab("solo_duo");
    }
  }, [pkgCategoryTab, hasSeasonalPackages]);

  const selectedPackage = useMemo(
    () => packages.find((p) => p.id === selectedPackageId) ?? null,
    [packages, selectedPackageId]
  );

  const extraBackdropAddon = useMemo(
    () => addons.find(isExtraBackdropAddon) ?? null,
    [addons]
  );

  const additionalPaxAddon = useMemo(
    () => addons.find(isAdditionalPaxAddon) ?? null,
    [addons]
  );

  const addonById = useMemo(() => {
    const map = new Map<string, AddonRow>();
    for (const addon of addons) map.set(addon.id, addon);
    return map;
  }, [addons]);

  const backdropById = useMemo(() => {
    const map = new Map<string, BackdropRow>();
    for (const bd of backdrops) map.set(bd.id, bd);
    return map;
  }, [backdrops]);

  const openDepositCount = useMemo(
    () => orders.filter((o) => o.payment_status === "deposit").length,
    [orders]
  );

  // Filtered catalog views
  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredPackages = useMemo(() => {
    return packages.filter((pkg) => {
      if (normalizedSearch) {
        return (
          pkg.name.toLowerCase().includes(normalizedSearch) ||
          (pkg.perks_summary ?? "").toLowerCase().includes(normalizedSearch) ||
          getPackageCategoryLabel(pkg.category)
            .toLowerCase()
            .includes(normalizedSearch)
        );
      }
      return pkg.category === pkgCategoryTab;
    });
  }, [packages, pkgCategoryTab, normalizedSearch]);

  const filteredAddons = useMemo(() => {
    return addons.filter((addon) => {
      if (normalizedSearch) {
        return addon.name.toLowerCase().includes(normalizedSearch);
      }
      return addon.category === addonCategoryTab;
    });
  }, [addons, addonCategoryTab, normalizedSearch]);

  const solidBackdrops = useMemo(
    () => backdrops.filter((b) => b.backdrop_type === "solid"),
    [backdrops]
  );

  const themedBackdrops = useMemo(
    () => backdrops.filter((b) => b.backdrop_type === "themed"),
    [backdrops]
  );

  // Multi-backdrop validation matching create_pos_order across all 3 modes
  const backdropRequirement = useMemo(() => {
    const selectedBds = selectedBackdropIds
      .map((id) => backdropById.get(id))
      .filter((b): b is BackdropRow => b !== undefined);

    const req = computeExtraBackdropsNeeded(
      selectedPackage,
      selectedBds,
      linkedParentOrder
    );
    const currentExtraQty = extraBackdropAddon
      ? (cartAddons[extraBackdropAddon.id] ?? 0)
      : 0;
    const missingExtraQty = Math.max(
      0,
      req.extraBackdropsNeeded - currentExtraQty
    );

    return {
      ...req,
      currentExtraQty,
      missingExtraQty,
    };
  }, [
    selectedBackdropIds,
    selectedPackage,
    linkedParentOrder,
    backdropById,
    extraBackdropAddon,
    cartAddons,
  ]);

  // Derive base pax (bounded strictly to selected package) and total pax
  const additionalPaxQty = additionalPaxAddon
    ? (cartAddons[additionalPaxAddon.id] ?? 0)
    : 0;

  const effectiveBasePax = useMemo(() => {
    if (!selectedPackage) return 0;
    if (additionalPaxQty > 0) return selectedPackage.max_pax;
    return Math.max(
      selectedPackage.min_pax,
      Math.min(basePax, selectedPackage.max_pax)
    );
  }, [selectedPackage, additionalPaxQty, basePax]);

  const totalPax = selectedPackage
    ? effectiveBasePax + additionalPaxQty
    : Math.max(1, additionalPaxQty);

  // Always derive clamped eligible heads (1 <= eligibleHeads <= totalPax)
  const clampedEligibleHeads = Math.max(
    1,
    Math.min(Math.floor(eligibleHeads) || 1, totalPax)
  );

  // Cart totals preview (display only — server RPC is authoritative)
  const addonItems = useMemo(() => {
    return Object.entries(cartAddons)
      .filter(([, qty]) => qty > 0)
      .map(([addonId, qty]) => {
        const addon = addonById.get(addonId);
        return addon ? { addon, qty } : null;
      })
      .filter((item): item is { addon: AddonRow; qty: number } => item !== null);
  }, [cartAddons, addonById]);

  const subtotalPreview = useMemo(() => {
    const pkgAmount = selectedPackage ? selectedPackage.price : 0;
    const addonsAmount = addonItems.reduce(
      (sum, { addon, qty }) => sum + addon.price * qty,
      0
    );
    return roundMoney(pkgAmount + addonsAmount);
  }, [selectedPackage, addonItems]);

  const cartItemCount =
    (selectedPackage ? 1 : 0) +
    addonItems.reduce((sum, { qty }) => sum + qty, 0);

  // Promotions eligibility & preview
  const monetaryPromos = useMemo(
    () =>
      activePromotions.filter((p) => p.promo_type !== "freebie_voucher"),
    [activePromotions]
  );

  const freebiePromos = useMemo(
    () =>
      activePromotions.filter((p) => p.promo_type === "freebie_voucher"),
    [activePromotions]
  );

  const packageExemptFromPromos = Boolean(
    selectedPackage && !selectedPackage.allow_promotions
  );

  const parentExemptFromPromos = Boolean(
    linkedParentOrder && !linkedParentOrder.allow_promotions
  );

  const promosExempt = packageExemptFromPromos || parentExemptFromPromos;

  const selectedMonetaryPromo = useMemo(() => {
    if (promosExempt) return null;
    const candidate =
      monetaryPromos.find((p) => p.id === selectedMonetaryPromoId) ?? null;
    if (!candidate) return null;
    if (
      !isPromoApplicableToPackage(candidate, selectedPackage) ||
      isPromoExhausted(candidate) ||
      (candidate.promo_type === "percent_per_head" && !selectedPackage)
    ) {
      return null;
    }
    return candidate;
  }, [promosExempt, monetaryPromos, selectedMonetaryPromoId, selectedPackage]);

  const promoDiscountPreview = useMemo(() => {
    if (!selectedMonetaryPromo) return 0;
    return computeMonetaryPromoPreview(
      selectedMonetaryPromo,
      selectedPackage?.price ?? 0,
      subtotalPreview,
      totalPax,
      clampedEligibleHeads
    );
  }, [
    selectedMonetaryPromo,
    selectedPackage,
    subtotalPreview,
    totalPax,
    clampedEligibleHeads,
  ]);

  const discountedSubtotalPreview = useMemo(
    () => Math.max(0, roundMoney(subtotalPreview - promoDiscountPreview)),
    [subtotalPreview, promoDiscountPreview]
  );

  const rawManualDiscount = useMemo(() => {
    if (!isAdmin || !manualDiscountInput.trim()) return 0;
    const parsed = Number(manualDiscountInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return roundMoney(parsed);
  }, [isAdmin, manualDiscountInput]);

  const manualDiscountCapped =
    isAdmin && rawManualDiscount > discountedSubtotalPreview + 0.001;

  const manualDiscountPreview = useMemo(
    () =>
      isAdmin
        ? roundMoney(Math.min(rawManualDiscount, discountedSubtotalPreview))
        : 0,
    [isAdmin, rawManualDiscount, discountedSubtotalPreview]
  );

  const totalDiscountPreview = useMemo(
    () =>
      Math.min(
        roundMoney(promoDiscountPreview + manualDiscountPreview),
        subtotalPreview
      ),
    [promoDiscountPreview, manualDiscountPreview, subtotalPreview]
  );

  const totalAmountPreview = useMemo(
    () => Math.max(0, roundMoney(subtotalPreview - totalDiscountPreview)),
    [subtotalPreview, totalDiscountPreview]
  );

  const rawDepositAmount = useMemo(() => {
    if (!depositAmountInput.trim()) return NaN;
    const num = Number(depositAmountInput);
    return Number.isFinite(num) ? roundMoney(num) : NaN;
  }, [depositAmountInput]);

  const depositExceedsTotal =
    bookingType === "booking" &&
    bookingPayMode === "deposit" &&
    totalAmountPreview > 0 &&
    Number.isFinite(rawDepositAmount) &&
    rawDepositAmount > totalAmountPreview + 0.001;

  const clampedDepositAmount = useMemo(() => {
    if (!Number.isFinite(rawDepositAmount) || rawDepositAmount <= 0) return 0;
    return totalAmountPreview > 0
      ? roundMoney(Math.min(rawDepositAmount, totalAmountPreview))
      : 0;
  }, [rawDepositAmount, totalAmountPreview]);

  const effectivePaymentStatus: "paid" | "deposit" =
    bookingType === "booking" &&
    bookingPayMode === "deposit" &&
    totalAmountPreview > 0 &&
    clampedDepositAmount < totalAmountPreview
      ? "deposit"
      : "paid";

  const effectivePaidPreview =
    effectivePaymentStatus === "paid"
      ? totalAmountPreview
      : clampedDepositAmount;

  const remainingBalancePreview = Math.max(
    0,
    roundMoney(totalAmountPreview - effectivePaidPreview)
  );

  const isPaidBookingActive =
    bookingType === "booking" && effectivePaidPreview > 0;

  // Derive eligible attached freebie vouchers purely (manual + auto-attached early-bird)
  const effectiveFreebiePromoIds = useMemo(() => {
    if (promosExempt) return [];

    const next = new Set<string>();

    for (const id of manualFreebiePromoIds) {
      const promo = freebiePromos.find((p) => p.id === id);
      if (!promo) continue;
      if (isPromoExhausted(promo)) continue;
      if (!isPromoApplicableToPackage(promo, selectedPackage)) continue;
      if (promo.requires_paid_booking && !isPaidBookingActive) continue;
      next.add(id);
    }

    if (isPaidBookingActive && selectedPackage && selectedPackage.allow_promotions) {
      for (const promo of freebiePromos) {
        if (!promo.requires_paid_booking) continue;
        if (isPromoExhausted(promo)) continue;
        if (!isPromoApplicableToPackage(promo, selectedPackage)) continue;
        if (dismissedAutoPromoIds.includes(promo.id)) continue;
        next.add(promo.id);
      }
    }

    return Array.from(next);
  }, [
    promosExempt,
    manualFreebiePromoIds,
    freebiePromos,
    selectedPackage,
    isPaidBookingActive,
    dismissedAutoPromoIds,
  ]);

  const attachedFreebies = useMemo(
    () =>
      effectiveFreebiePromoIds
        .map((id) => freebiePromos.find((p) => p.id === id))
        .filter((p): p is ActivePromotion => p !== undefined),
    [effectiveFreebiePromoIds, freebiePromos]
  );

  // Handlers
  const applyPackageChange = (nextPkg: PackageRow | null) => {
    const shouldClearExtraPax =
      !nextPkg ||
      (selectedPackage !== null && nextPkg.max_pax > selectedPackage.max_pax);
    const nextExtraPaxQty = shouldClearExtraPax ? 0 : additionalPaxQty;

    setSelectedPackageId(nextPkg?.id ?? null);

    // 1. Default basePax to package max_pax (or 1 if cleared) & clamp eligibleHeads
    const nextBasePax = nextPkg ? nextPkg.max_pax : 1;
    setBasePax(nextBasePax);
    const nextTotalPax = nextPkg
      ? nextPkg.max_pax + nextExtraPaxQty
      : 1;
    setEligibleHeads((prev) =>
      Math.max(1, Math.min(Math.floor(prev) || 1, nextTotalPax))
    );

    // 2. Reconcile Additional Backdrop Color & Additional Pax strictly
    const selectedBds = selectedBackdropIds
      .map((id) => backdropById.get(id))
      .filter((b): b is BackdropRow => b !== undefined);
    const nextBackdropReq = computeExtraBackdropsNeeded(nextPkg, selectedBds);

    setCartAddons((prev) => {
      const next = { ...prev };
      let changed = false;

      if (extraBackdropAddon && next[extraBackdropAddon.id] !== undefined) {
        const current = next[extraBackdropAddon.id];
        if (current > nextBackdropReq.extraBackdropsNeeded) {
          if (nextBackdropReq.extraBackdropsNeeded === 0) {
            delete next[extraBackdropAddon.id];
          } else {
            next[extraBackdropAddon.id] = nextBackdropReq.extraBackdropsNeeded;
          }
          changed = true;
        }
      }

      if (
        shouldClearExtraPax &&
        additionalPaxAddon &&
        next[additionalPaxAddon.id] !== undefined
      ) {
        delete next[additionalPaxAddon.id];
        changed = true;
      }

      return changed ? next : prev;
    });

    // 3. Detach any monetary promo, promo code, or freebie voucher no longer eligible
    const removedPromoNames: string[] = [];

    if (nextPkg && !nextPkg.allow_promotions) {
      setPromoCodeInput("");
    }

    if (selectedMonetaryPromoId) {
      const activeMonetary = monetaryPromos.find(
        (p) => p.id === selectedMonetaryPromoId
      );
      if (
        !activeMonetary ||
        !isPromoApplicableToPackage(activeMonetary, nextPkg) ||
        (activeMonetary.promo_type === "percent_per_head" && !nextPkg)
      ) {
        if (activeMonetary) removedPromoNames.push(activeMonetary.name);
        setSelectedMonetaryPromoId(null);
        setIdVerified(false);
      }
    }

    // Check effective freebies (manual + auto-attached) so exempt switches report them
    const nextManualFreebies: string[] = [];
    for (const id of manualFreebiePromoIds) {
      const promo = freebiePromos.find((p) => p.id === id);
      if (promo && isPromoApplicableToPackage(promo, nextPkg)) {
        nextManualFreebies.push(id);
      }
    }
    for (const id of effectiveFreebiePromoIds) {
      const promo = freebiePromos.find((p) => p.id === id);
      if (promo && !isPromoApplicableToPackage(promo, nextPkg)) {
        const label = promo.freebie_label ?? promo.name;
        if (!removedPromoNames.includes(label)) {
          removedPromoNames.push(label);
        }
      }
    }
    if (nextManualFreebies.length !== manualFreebiePromoIds.length) {
      setManualFreebiePromoIds(nextManualFreebies);
    }

    setDismissedAutoPromoIds([]);

    if (removedPromoNames.length > 0) {
      toast.info(
        nextPkg && !nextPkg.allow_promotions
          ? `${nextPkg.name} is exempt from promos. Removed: ${removedPromoNames.join(", ")}`
          : `Removed ineligible promo(s): ${removedPromoNames.join(", ")}`
      );
    }
  };

  const handleSelectPackage = (pkg: PackageRow) => {
    if (selectedPackageId === pkg.id) {
      applyPackageChange(null);
      return;
    }
    applyPackageChange(pkg);
  };

  const handleBookingTypeChange = (nextType: BookingType) => {
    if (nextType === bookingType) return;

    if (nextType === "walk_in") {
      setBookingType("walk_in");
      setBookingPayMode("full");
      setDepositAmountInput("");
      setSessionAtLocal("");

      const removedNames: string[] = [];
      if (selectedMonetaryPromoId) {
        const promo = monetaryPromos.find(
          (p) => p.id === selectedMonetaryPromoId
        );
        if (promo?.requires_paid_booking) {
          removedNames.push(promo.name);
          setSelectedMonetaryPromoId(null);
          setIdVerified(false);
        }
      }

      const nextManualFreebies = manualFreebiePromoIds.filter((id) => {
        const promo = freebiePromos.find((p) => p.id === id);
        if (promo?.requires_paid_booking) {
          removedNames.push(promo.freebie_label ?? promo.name);
          return false;
        }
        return true;
      });
      if (nextManualFreebies.length !== manualFreebiePromoIds.length) {
        setManualFreebiePromoIds(nextManualFreebies);
      }

      if (removedNames.length > 0) {
        toast.info(
          `Detached booking-only promo(s): ${removedNames.join(", ")}`
        );
      }
      return;
    }

    // Switching walk_in -> booking
    setBookingType("booking");
    setSessionAtLocal(getDefaultSessionLocalValue());
    if (totalAmountPreview > 0 && defaultReservationFee >= totalAmountPreview) {
      setBookingPayMode("full");
      setDepositAmountInput(totalAmountPreview.toFixed(2));
    } else {
      setBookingPayMode("deposit");
      setDepositAmountInput(defaultReservationFee.toFixed(2));
    }
  };

  const handleBasePaxChange = (nextBasePax: number) => {
    if (!selectedPackage || additionalPaxQty > 0) return;
    const clamped = Math.max(
      selectedPackage.min_pax,
      Math.min(Math.floor(nextBasePax), selectedPackage.max_pax)
    );
    setBasePax(clamped);
    setEligibleHeads((prev) =>
      Math.max(1, Math.min(Math.floor(prev) || 1, clamped))
    );
  };

  const handleAdjustAddon = (addonId: string, delta: number) => {
    const current = cartAddons[addonId] ?? 0;
    const nextQty = Math.max(0, current + delta);

    // Cap Additional Backdrop Color when a package is selected
    if (
      selectedPackage &&
      extraBackdropAddon &&
      addonId === extraBackdropAddon.id &&
      delta > 0 &&
      current >= backdropRequirement.extraBackdropsNeeded
    ) {
      return;
    }

    setCartAddons((prev) => {
      if (nextQty === 0) {
        const rest = { ...prev };
        delete rest[addonId];
        return rest;
      }
      return { ...prev, [addonId]: nextQty };
    });

    // Snap basePax up to max_pax when adding Additional Pax with a package selected
    if (additionalPaxAddon && addonId === additionalPaxAddon.id) {
      if (selectedPackage) {
        if (delta > 0) {
          setBasePax(selectedPackage.max_pax);
        }
        const nextTotalPax =
          (nextQty > 0 ? selectedPackage.max_pax : effectiveBasePax) + nextQty;
        setEligibleHeads((prev) =>
          Math.max(1, Math.min(Math.floor(prev) || 1, nextTotalPax))
        );
      } else {
        const nextTotalPax = Math.max(1, nextQty);
        setEligibleHeads((prev) =>
          Math.max(1, Math.min(Math.floor(prev) || 1, nextTotalPax))
        );
      }
    }
  };

  const handleRemoveAddon = (addonId: string) => {
    setCartAddons((prev) => {
      const rest = { ...prev };
      delete rest[addonId];
      return rest;
    });
    if (additionalPaxAddon && addonId === additionalPaxAddon.id) {
      const nextTotalPax = selectedPackage ? effectiveBasePax : 1;
      setEligibleHeads((prev) =>
        Math.max(1, Math.min(Math.floor(prev) || 1, nextTotalPax))
      );
    }
  };

  const reconcileBackdropsInCart = (
    nextBackdropIds: string[],
    parentOverride: LinkablePosOrder | null = linkedParentOrder,
    pkgOverride: PackageRow | null = selectedPackage
  ) => {
    setSelectedBackdropIds(nextBackdropIds);
    if (!extraBackdropAddon) return;

    const nextSelectedBds = nextBackdropIds
      .map((id) => backdropById.get(id))
      .filter((b): b is BackdropRow => b !== undefined);
    const nextReq = computeExtraBackdropsNeeded(
      pkgOverride,
      nextSelectedBds,
      parentOverride
    );

    setCartAddons((prev) => {
      const current = prev[extraBackdropAddon.id] ?? 0;

      // In linked or standalone add-on-only mode, auto-sync Additional Backdrop Color both up and down
      if (pkgOverride === null) {
        if (current === nextReq.extraBackdropsNeeded) return prev;
        if (nextReq.extraBackdropsNeeded === 0) {
          const rest = { ...prev };
          delete rest[extraBackdropAddon.id];
          return rest;
        }
        return { ...prev, [extraBackdropAddon.id]: nextReq.extraBackdropsNeeded };
      }

      // Normal package mode keeps Phase 2 prompt-to-add & auto-decrement behavior
      if (current <= nextReq.extraBackdropsNeeded) return prev;
      if (nextReq.extraBackdropsNeeded === 0) {
        const rest = { ...prev };
        delete rest[extraBackdropAddon.id];
        return rest;
      }
      return { ...prev, [extraBackdropAddon.id]: nextReq.extraBackdropsNeeded };
    });
  };

  const handleToggleBackdrop = (bd: BackdropRow) => {
    if (bd.status === "out") return;
    if (linkedParentOrder?.existing_backdrop_ids.includes(bd.id)) {
      toast.info(
        `${bd.name} is already included on ${linkedParentOrder.order_no}.`
      );
      return;
    }
    const nextBackdropIds = selectedBackdropIds.includes(bd.id)
      ? selectedBackdropIds.filter((id) => id !== bd.id)
      : [...selectedBackdropIds, bd.id];
    reconcileBackdropsInCart(nextBackdropIds);
  };

  const handleAddRequiredExtraBackdrops = () => {
    if (!extraBackdropAddon || backdropRequirement.missingExtraQty <= 0) return;
    const qtyToAdd = backdropRequirement.missingExtraQty;
    setCartAddons((prev) => ({
      ...prev,
      [extraBackdropAddon.id]: (prev[extraBackdropAddon.id] ?? 0) + qtyToAdd,
    }));
    toast.success(
      `Added ${qtyToAdd}× ${extraBackdropAddon.name} (${formatCurrency(extraBackdropAddon.price * qtyToAdd)}).`
    );
  };

  const handleToggleMonetaryPromo = (promo: ActivePromotion) => {
    if (selectedMonetaryPromoId === promo.id) {
      setSelectedMonetaryPromoId(null);
      setIdVerified(false);
      return;
    }
    setSelectedMonetaryPromoId(promo.id);
    if (promo.promo_type === "percent_per_head") {
      setEligibleHeads((prev) =>
        Math.max(1, Math.min(Math.floor(prev) || 1, totalPax))
      );
    }
    setIdVerified(false);
  };

  const handleToggleFreebiePromo = (promo: ActivePromotion) => {
    const isSelected = effectiveFreebiePromoIds.includes(promo.id);
    if (isSelected) {
      setManualFreebiePromoIds((prev) => prev.filter((id) => id !== promo.id));
      if (promo.requires_paid_booking) {
        setDismissedAutoPromoIds((prev) =>
          prev.includes(promo.id) ? prev : [...prev, promo.id]
        );
      }
    } else {
      setManualFreebiePromoIds((prev) =>
        prev.includes(promo.id) ? prev : [...prev, promo.id]
      );
      setDismissedAutoPromoIds((prev) => prev.filter((id) => id !== promo.id));
    }
  };

  const handleApplyPromoCode = () => {
    if (promosExempt) {
      toast.error(
        parentExemptFromPromos
          ? `Promotions unavailable — linked parent order (${linkedParentOrder?.package_name ?? linkedParentOrder?.order_no}) is exempt from promos.`
          : `${selectedPackage?.name ?? "This package"} is exempt from discounts and vouchers.`
      );
      return;
    }
    const code = promoCodeInput.trim().toLowerCase();
    if (!code) return;
    const match = activePromotions.find(
      (p) => (p.code ?? "").toLowerCase() === code
    );
    if (!match) {
      toast.error(`Promo code "${promoCodeInput.trim()}" not found or inactive.`);
      return;
    }
    if (isPromoExhausted(match)) {
      toast.error(`"${match.name}" has reached its redemption cap.`);
      return;
    }
    if (!isPromoApplicableToPackage(match, selectedPackage)) {
      toast.error(`"${match.name}" does not apply to the current package.`);
      return;
    }
    if (match.requires_paid_booking && !isPaidBookingActive) {
      toast.error(`"${match.name}" requires a confirmed paid booking.`);
      return;
    }
    if (match.promo_type === "freebie_voucher") {
      if (!effectiveFreebiePromoIds.includes(match.id)) {
        handleToggleFreebiePromo(match);
      }
      toast.success(`Applied freebie: ${match.freebie_label ?? match.name}.`);
    } else {
      if (match.promo_type === "percent_per_head" && !selectedPackage) {
        toast.error("Select a package first before applying a per-head discount.");
        return;
      }
      setSelectedMonetaryPromoId(match.id);
      if (match.promo_type === "percent_per_head") {
        setEligibleHeads((prev) =>
          Math.max(1, Math.min(Math.floor(prev) || 1, totalPax))
        );
      }
      setIdVerified(false);
      toast.success(`Applied promo: ${match.name}.`);
    }
    setPromoCodeInput("");
  };

  const handleResetCart = () => {
    setCustomerName("");
    setBookingType("walk_in");
    setSessionAtLocal("");
    setBasePax(1);
    setSelectedPackageId(null);
    setCartAddons({});
    setSelectedBackdropIds([]);
    setPromoCodeInput("");
    setSelectedMonetaryPromoId(null);
    setManualFreebiePromoIds([]);
    setDismissedAutoPromoIds([]);
    setEligibleHeads(1);
    setIdVerified(false);
    setVoucherNotes("");
    setManualDiscountInput("");
    setPaymentMethod("cash");
    setBookingPayMode("full");
    setDepositAmountInput("");
    setOrderNotes("");
    setShowOrderNote(false);
    setShowVoucherRef(false);
    setShowManualDiscount(false);
    setLinkedParentOrder(null);
    setLinkPopoverOpen(false);
    setLinkSearch("");
    setCreateKanbanTask(settings?.auto_create_kanban_on_order ?? true);
  };

  const handleLinkParentOrder = (parent: LinkablePosOrder) => {
    setLinkedParentOrder(parent);
    setLinkPopoverOpen(false);
    setLinkSearch("");
    setCustomerName(parent.customer_name);
    setBookingType("walk_in");
    setBookingPayMode("full");
    setDepositAmountInput("");
    setSessionAtLocal("");
    if (selectedPackageId !== null) {
      applyPackageChange(null);
      toast.info(
        "Cleared package — linked mid-shoot orders are add-on only."
      );
    }

    // Remove any already-selected backdrops that exist on the parent order family
    const existingSet = new Set(parent.existing_backdrop_ids);
    const keptBackdrops = selectedBackdropIds.filter(
      (id) => !existingSet.has(id)
    );
    if (keptBackdrops.length !== selectedBackdropIds.length) {
      toast.info(
        `Removed backdrop(s) already selected on ${parent.order_no}.`
      );
    }
    reconcileBackdropsInCart(keptBackdrops, parent, null);

    // Clear promos if parent package is promo-exempt (e.g. Quick Snap)
    if (!parent.allow_promotions) {
      setPromoCodeInput("");
      setSelectedMonetaryPromoId(null);
      setManualFreebiePromoIds([]);
      setIdVerified(false);
    } else if (
      selectedMonetaryPromoId &&
      monetaryPromos.find((p) => p.id === selectedMonetaryPromoId)
        ?.promo_type === "percent_per_head"
    ) {
      setSelectedMonetaryPromoId(null);
      setIdVerified(false);
    }

    setCreateKanbanTask(false);
  };

  const handleUnlinkParentOrder = () => {
    setLinkedParentOrder(null);
    reconcileBackdropsInCart(selectedBackdropIds, null, selectedPackage);
    setCreateKanbanTask(settings?.auto_create_kanban_on_order ?? true);
  };

  const handleStartLinkedAddonFromOrder = (order: OrderWithRelations) => {
    const pkgItem =
      order.order_items.find((i) => i.item_type === "package") ?? null;
    const pkgLookup = pkgItem
      ? packages.find((p) => p.id === pkgItem.item_id) ?? null
      : null;

    const existingExtraQty = order.order_items.reduce((sum, item) => {
      if (item.item_type !== "addon") return sum;
      const addon = addonById.get(item.item_id);
      if (addon && isExtraBackdropAddon(addon)) {
        return sum + item.quantity;
      }
      return sum;
    }, 0);

    // Immediate optimistic link so tab switch feels instant
    handleLinkParentOrder({
      id: order.id,
      order_no: order.order_no,
      customer_name: order.customer_name,
      booking_type: order.booking_type,
      payment_status: order.payment_status,
      session_at: order.session_at,
      work_date: order.work_date,
      package_name: pkgItem?.item_name_snapshot ?? null,
      package_id: pkgItem?.item_id ?? null,
      allow_promotions: pkgLookup?.allow_promotions ?? true,
      included_backdrops_limit: pkgItem
        ? (pkgLookup?.included_backdrops_limit ?? null)
        : 0,
      allowed_backdrop_ids: pkgLookup?.allowed_backdrop_ids ?? null,
      total_pax: order.total_pax,
      existing_backdrop_ids: order.order_backdrops.map((b) => b.backdrop_id),
      existing_extra_backdrop_qty: existingExtraQty,
    });
    setPosTab("checkout");
    window.scrollTo({ top: 0, behavior: "smooth" });

    // Hydrate authoritative family state (includes any prior child add-on orders)
    void (async () => {
      const { data } = await supabase.rpc("get_linkable_pos_orders", {
        p_search: order.order_no,
      });
      const exact = (data ?? []).find((row) => row.id === order.id);
      if (exact) {
        handleLinkParentOrder(exact);
      }
    })();
  };

  // Validation before submit
  const needsIdCheck = Boolean(selectedMonetaryPromo?.requires_id);
  const walkInNeedsBackdrop = Boolean(
    selectedPackage &&
      bookingType === "walk_in" &&
      selectedBackdropIds.length === 0
  );
  const submitBlocker = useMemo<string | null>(() => {
    if (!isOnline) return "Offline — reconnect to submit";
    if (cartItemCount === 0) return "Add a package or add-on";
    if (linkedParentOrder && selectedPackage) {
      return "Remove package for linked add-on order";
    }
    if (!customerName.trim()) return "Enter customer name";
    if (walkInNeedsBackdrop) return "Select at least 1 backdrop color";
    if (backdropRequirement.missingExtraQty > 0) {
      return extraBackdropAddon
        ? `Add ${backdropRequirement.missingExtraQty}× ${extraBackdropAddon.name}`
        : "Too many backdrops selected";
    }
    if (
      selectedMonetaryPromo &&
      selectedMonetaryPromo.promo_type === "percent_per_head" &&
      !selectedPackage
    ) {
      return "Per-head promo requires a package";
    }
    if (needsIdCheck && !idVerified) {
      return "Confirm Valid ID Verified";
    }
    if (
      bookingType === "booking" &&
      bookingPayMode === "deposit" &&
      totalAmountPreview > 0
    ) {
      if (!Number.isFinite(rawDepositAmount) || rawDepositAmount <= 0) {
        return "Deposit must be greater than ₱0.00";
      }
      if (depositExceedsTotal) {
        return "Deposit cannot exceed order total";
      }
    }
    if (
      selectedMonetaryPromo?.requires_paid_booking &&
      !isPaidBookingActive
    ) {
      return "Promo requires paid confirmed booking";
    }
    return null;
  }, [
    isOnline,
    cartItemCount,
    linkedParentOrder,
    customerName,
    walkInNeedsBackdrop,
    backdropRequirement.missingExtraQty,
    extraBackdropAddon,
    selectedMonetaryPromo,
    selectedPackage,
    needsIdCheck,
    idVerified,
    bookingType,
    bookingPayMode,
    totalAmountPreview,
    rawDepositAmount,
    depositExceedsTotal,
    isPaidBookingActive,
  ]);

  const handleSubmitOrder = async () => {
    if (submitBlocker || submitInFlightRef.current) return;

    const promoIds = [
      ...(selectedMonetaryPromo ? [selectedMonetaryPromo.id] : []),
      ...effectiveFreebiePromoIds,
    ];

    const addonsPayload = addonItems.map(({ addon, qty }) => ({
      addon_id: addon.id,
      quantity: qty,
    }));

    const isPerHead = selectedMonetaryPromo?.promo_type === "percent_per_head";

    submitInFlightRef.current = true;
    setSubmittingOrder(true);
    try {
      const { data, error } = await supabase.rpc("create_pos_order", {
        p_package_id: selectedPackage?.id ?? undefined,
        p_addons: addonsPayload,
        p_backdrop_ids: selectedBackdropIds,
        p_customer_name: customerName.trim(),
        p_booking_type: bookingType,
        p_session_at:
          bookingType === "booking" && sessionAtLocal
            ? studioDateTimeLocalToIso(sessionAtLocal)
            : undefined,
        p_total_pax: totalPax,
        p_payment_method: paymentMethod,
        p_payment_status: effectivePaymentStatus,
        p_amount_paid:
          effectivePaymentStatus === "paid"
            ? totalAmountPreview
            : effectivePaidPreview,
        p_promotion_ids: promoIds,
        p_eligible_heads: isPerHead ? clampedEligibleHeads : 0,
        p_id_verified: needsIdCheck ? idVerified : false,
        p_voucher_notes: voucherNotes.trim() || undefined,
        p_manual_discount_amount: isAdmin ? manualDiscountPreview : 0,
        p_notes: orderNotes.trim() || undefined,
        p_create_task: createKanbanTask,
        p_parent_order_id: linkedParentOrder?.id ?? undefined,
      });

      if (error) {
        toast.error(`Checkout failed: ${error.message}`);
        return;
      }

      const result = parseCreatePosOrderResponse(data);
      if (result) {
        const balance = Math.max(
          0,
          roundMoney(result.total_amount - result.amount_paid)
        );
        const kanbanNote = result.parent_task_updated
          ? " · Appended to active Kanban card"
          : "";
        toast.success(
          balance > 0
            ? `${result.order_no} saved · Deposit ${formatCurrency(result.amount_paid)} (${getPaymentMethodLabel(paymentMethod)}) · Balance ${formatCurrency(balance)}${kanbanNote}`
            : `${result.order_no} completed · Total ${formatCurrency(result.total_amount)} paid via ${getPaymentMethodLabel(paymentMethod)}${kanbanNote}`
        );
      } else {
        toast.success("Order recorded successfully.");
      }

      handleResetCart();
      await Promise.all([
        refreshPromotions(),
        refreshOrders(),
        loadLinkableOrders(),
      ]);
    } finally {
      submitInFlightRef.current = false;
      setSubmittingOrder(false);
    }
  };

  const handleBackdropStatusUpdated = (
    backdropId: string,
    status: BackdropStatus
  ) => {
    const affectedBackdrop = backdrops.find((b) => b.id === backdropId);
    setBackdrops((prev) =>
      prev.map((b) => (b.id === backdropId ? { ...b, status } : b))
    );
    if (status === "out" && selectedBackdropIds.includes(backdropId)) {
      const nextBackdropIds = selectedBackdropIds.filter(
        (id) => id !== backdropId
      );
      reconcileBackdropsInCart(nextBackdropIds);
      toast.warning(
        `${affectedBackdrop?.name ?? "Backdrop"} is now Out of Stock and was removed from the cart.`
      );
    }
  };

  const handleOrderDataChanged = useCallback(async () => {
    await Promise.all([refreshOrders(), refreshPromotions()]);
  }, [refreshOrders, refreshPromotions]);

  const scrollToSummary = () => {
    const el = document.getElementById("pos-order-summary");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const renderBackdropSwatch = (bd: BackdropRow) => {
    const isOut = bd.status === "out";
    const isLow = bd.status === "low";
    const isOnParent = Boolean(
      linkedParentOrder?.existing_backdrop_ids.includes(bd.id)
    );
    const isDisabled = isOut || isOnParent;
    const isSelected = selectedBackdropIds.includes(bd.id);
    const activeAllowedIds =
      selectedPackage?.allowed_backdrop_ids ??
      (linkedParentOrder?.package_id
        ? linkedParentOrder.allowed_backdrop_ids
        : null);
    const isAllowed =
      !activeAllowedIds ||
      activeAllowedIds.length === 0 ||
      activeAllowedIds.includes(bd.id);

    return (
      <button
        key={bd.id}
        type="button"
        disabled={isDisabled}
        onClick={() => handleToggleBackdrop(bd)}
        title={
          isOut
            ? `${bd.name} (Out of Stock)`
            : isOnParent
              ? `Already selected on ${linkedParentOrder?.order_no ?? "parent order"}`
              : isLow
                ? `${bd.name} (Low Stock)`
                : bd.name
        }
        className={cn(
          "inline-flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition-colors",
          isDisabled
            ? "cursor-not-allowed border-border bg-secondary/60 text-muted-foreground opacity-60"
            : isSelected
              ? "border-brand bg-brand-subtle text-foreground ring-1 ring-brand/25"
              : isAllowed
                ? "border-border bg-card text-foreground hover:border-foreground/40 hover:bg-secondary/40"
                : "border-dashed border-border bg-background text-muted-foreground hover:border-foreground/40"
        )}
      >
        <span
          className="relative flex size-4.5 shrink-0 items-center justify-center rounded-full ring-1 ring-black/15"
          style={{ backgroundColor: bd.hex_color }}
        >
          {isSelected && (
            <span className="flex size-3 items-center justify-center rounded-full bg-brand text-brand-foreground">
              <Check className="size-2.5" strokeWidth={3} />
            </span>
          )}
        </span>
        <span className={cn("min-w-0 flex-1 truncate", isOut && "line-through")}>
          {bd.name}
        </span>
        {isOnParent && (
          <Badge
            variant="outline"
            className="shrink-0 rounded border-border bg-card px-1 py-0 text-[9px] font-medium text-muted-foreground"
          >
            On parent
          </Badge>
        )}
        {!isOnParent && isLow && (
          <Badge
            variant="outline"
            className="shrink-0 rounded border-status-warning-border bg-status-warning-subtle px-1 py-0 text-[10px] font-semibold text-status-warning"
          >
            Low
          </Badge>
        )}
        {!isOnParent && isOut && (
          <Badge
            variant="outline"
            className="shrink-0 rounded border-status-danger-border bg-status-danger-subtle px-1 py-0 text-[10px] font-semibold text-status-danger"
          >
            Out
          </Badge>
        )}
      </button>
    );
  };

  return (
    <div className={cn("pb-24 lg:pb-6")}>
      {/* Offline Warning Banner */}
      {!isOnline && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-3 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger"
        >
          <WifiOff className="size-4 shrink-0" strokeWidth={2} />
          <div>
            <p className="font-semibold">You are currently offline</p>
            <p className="text-xs opacity-90">
              Order submission, deposit settlements, and voids are disabled until your connection is restored.
            </p>
          </div>
        </div>
      )}

      <PageHeader
        kicker="FRONT DESK"
        title="Point of Sale"
        actions={
          posTab === "checkout" ? (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search items..."
                  className="h-11 rounded-md bg-card pl-9 pr-8"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery("")}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <div className="inline-flex h-11 shrink-0 rounded-md border border-border bg-card p-1">
                <button
                  type="button"
                  onClick={() => handleBookingTypeChange("walk_in")}
                  className={cn(
                    "flex-1 rounded-[4px] px-3 text-xs font-semibold whitespace-nowrap transition-colors sm:flex-none",
                    bookingType === "walk_in"
                      ? "bg-primary text-primary-foreground hover:bg-[#75171A]"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Walk-in
                </button>
                <button
                  type="button"
                  onClick={() => handleBookingTypeChange("booking")}
                  className={cn(
                    "flex-1 rounded-[4px] px-3 text-xs font-semibold whitespace-nowrap transition-colors sm:flex-none",
                    bookingType === "booking"
                      ? "bg-primary text-primary-foreground hover:bg-[#75171A]"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Confirmed Booking
                </button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleOrderDataChanged()}
              disabled={loadingOrders}
              className="min-h-10 rounded-md border-border bg-card"
            >
              <RefreshCw
                className={cn("size-4", loadingOrders && "animate-spin")}
                strokeWidth={1.75}
              />
              Refresh
            </Button>
          )
        }
      />

      <Tabs value={posTab} onValueChange={setPosTab} className="w-full gap-5">
        <div className="w-full border-b border-border">
          <TabsList
            variant="line"
            className="h-auto w-full justify-start gap-6 overflow-x-auto p-0"
          >
            <TabsTrigger
              value="checkout"
              className="min-h-11 flex-none rounded-none px-1 pb-2.5 text-sm font-medium text-muted-foreground after:bottom-0 after:h-[2px] after:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:after:opacity-100"
            >
              Checkout
            </TabsTrigger>
            <TabsTrigger
              value="deposits"
              className="min-h-11 flex-none rounded-none px-1 pb-2.5 text-sm font-medium text-muted-foreground after:bottom-0 after:h-[2px] after:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:after:opacity-100"
            >
              Open Deposits
              {openDepositCount > 0 && (
                <Badge
                  variant="outline"
                  className="ml-1.5 rounded-md border-status-warning-border bg-status-warning-subtle px-1.5 py-0 text-[10px] font-semibold text-status-warning tabular-nums"
                >
                  {openDepositCount}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="history"
              className="min-h-11 flex-none rounded-none px-1 pb-2.5 text-sm font-medium text-muted-foreground after:bottom-0 after:h-[2px] after:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:after:opacity-100"
            >
              Orders History
            </TabsTrigger>
          </TabsList>
        </div>

        {/* CHECKOUT TAB */}
        <TabsContent value="checkout" className="mt-0">
          {catalogError && (
            <div className="mb-4 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
              {catalogError}
            </div>
          )}

          {loadingCatalog ? (
            <Card className="flex items-center justify-center rounded-md border border-border bg-card py-20 shadow-none ring-0">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </Card>
          ) : (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.85fr)_minmax(340px,1fr)] xl:grid-cols-[minmax(0,1.85fr)_minmax(380px,1fr)]">
              {/* LEFT COLUMN — Catalog, Backdrops, Add-ons & Promos */}
              <div className="min-w-0 space-y-5">
                {/* 1. PACKAGES */}
                <section className="space-y-3">
                  {linkedParentOrder && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-brand-border bg-brand-subtle/60 px-3 py-2 text-xs text-foreground">
                      <span className="flex items-center gap-1.5 font-medium">
                        <Link2 className="size-3.5 shrink-0 text-brand" strokeWidth={1.75} />
                        <span>
                          Add-on mode — linked to{" "}
                          <span className="font-mono font-semibold text-brand tabular-nums">
                            {linkedParentOrder.order_no}
                          </span>
                          . Packages are disabled; select add-ons below.
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={handleUnlinkParentOrder}
                        className="font-semibold text-brand hover:underline"
                      >
                        Unlink
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border">
                    <div className="flex items-center gap-4 overflow-x-auto">
                      {visiblePackageTabs.map((cat) => {
                        const active =
                          !normalizedSearch && pkgCategoryTab === cat.value;
                        return (
                          <button
                            key={cat.value}
                            type="button"
                            onClick={() => {
                              setSearchQuery("");
                              setPkgCategoryTab(cat.value);
                            }}
                            className={cn(
                              "relative min-h-11 shrink-0 px-1 text-sm transition-colors",
                              active
                                ? "font-semibold text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-primary"
                                : "font-medium text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>
                    {normalizedSearch && (
                      <span className="pb-2 text-xs text-muted-foreground">
                        Filtering packages for &ldquo;{searchQuery}&rdquo;
                      </span>
                    )}
                  </div>

                  {filteredPackages.length === 0 ? (
                    <Card className="rounded-md border border-border bg-card px-4 py-8 text-center text-xs text-muted-foreground shadow-none ring-0">
                      No active packages found.
                    </Card>
                  ) : (
                    <div
                      className={cn(
                        "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3",
                        linkedParentOrder && "opacity-50"
                      )}
                    >
                      {filteredPackages.map((pkg) => {
                        const isSelected = selectedPackageId === pkg.id;
                        const pkgDisabled = linkedParentOrder !== null;
                        return (
                          <button
                            key={pkg.id}
                            type="button"
                            disabled={pkgDisabled}
                            onClick={() => handleSelectPackage(pkg)}
                            className={cn(
                              "relative flex min-h-[132px] flex-col justify-between rounded-md border bg-card p-4 text-left transition-colors",
                              pkgDisabled && "cursor-not-allowed",
                              isSelected
                                ? "border-brand ring-1 ring-brand/25"
                                : "border-border hover:border-foreground/35"
                            )}
                          >
                            {isSelected && (
                              <span
                                aria-hidden="true"
                                className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-brand text-brand-foreground"
                              >
                                <Check className="size-3" strokeWidth={3} />
                              </span>
                            )}

                            <div className={cn(isSelected && "pr-6")}>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-[15px] font-semibold text-foreground">
                                  {pkg.name}
                                </p>
                                {pkg.badge_label && (
                                  <Badge
                                    variant="outline"
                                    className="rounded border-brand-border bg-brand-subtle px-1.5 py-0 text-[10px] font-semibold text-brand"
                                  >
                                    {pkg.badge_label}
                                  </Badge>
                                )}
                                {!pkg.allow_promotions && (
                                  <Badge
                                    variant="outline"
                                    className="rounded border-border bg-secondary px-1.5 py-0 text-[10px] font-medium text-muted-foreground"
                                  >
                                    No Promos
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {pkg.duration_mins} min ·{" "}
                                {formatPaxRange(pkg.min_pax, pkg.max_pax)} ·{" "}
                                {formatBackdropAllowance(pkg)}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {formatPrintsSummary(pkg)}
                              </p>
                              {pkg.perks_summary && (
                                <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground/90">
                                  {pkg.perks_summary}
                                </p>
                              )}
                            </div>

                            <p className="mt-3 text-base font-bold text-foreground tabular-nums">
                              {formatPrice(pkg.price)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* 2. MULTI-SELECT BACKDROPS */}
                <Card
                  className={cn(
                    "space-y-3 rounded-md border bg-card p-4 shadow-none ring-0 transition-colors",
                    walkInNeedsBackdrop
                      ? "border-status-warning-border"
                      : "border-border"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className={cn(
                          "section-kicker",
                          walkInNeedsBackdrop && "text-status-warning"
                        )}
                      >
                        Backdrop
                      </p>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {selectedPackage
                          ? selectedPackage.included_backdrops_limit !== null
                            ? `${selectedBackdropIds.length} / ${selectedPackage.included_backdrops_limit} included`
                            : `${selectedBackdropIds.length} selected (${formatBackdropAllowance(selectedPackage)})`
                          : linkedParentOrder
                            ? backdropRequirement.unlimitedSolid
                              ? `${selectedBackdropIds.length} new · All solid included`
                              : `${selectedBackdropIds.length} new · ${backdropRequirement.remainingFreeSlots ?? 0} free left`
                            : `${selectedBackdropIds.length} selected (₱100 each)`}
                      </span>
                      {walkInNeedsBackdrop && (
                        <Badge
                          variant="outline"
                          className="rounded border-status-warning-border bg-status-warning-subtle px-1.5 py-0 text-[10px] font-semibold text-status-warning"
                        >
                          Required for walk-in
                        </Badge>
                      )}
                      {selectedPackage &&
                        bookingType === "booking" &&
                        selectedBackdropIds.length === 0 && (
                          <span className="text-[11px] text-muted-foreground">
                            · Optional for advance bookings
                          </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                      {selectedBackdropIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => reconcileBackdropsInCart([])}
                          className="text-xs font-medium text-muted-foreground hover:text-foreground"
                        >
                          Clear
                        </button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setBackdropStockDialogOpen(true)}
                        className="min-h-9 rounded-md border-border text-xs"
                      >
                        <SlidersHorizontal className="size-3.5" />
                        Stock
                      </Button>
                    </div>
                  </div>

                  {/* Solid Backdrops */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {solidBackdrops.map(renderBackdropSwatch)}
                  </div>

                  {/* Themed Backdrops */}
                  {themedBackdrops.length > 0 && (
                    <div className="space-y-2 border-t border-border pt-3">
                      <p className="text-[11px] font-semibold tracking-wider text-brand uppercase">
                        Themed / Seasonal Backdrops
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                        {themedBackdrops.map(renderBackdropSwatch)}
                      </div>
                    </div>
                  )}

                  {/* Linked / Standalone Add-on Backdrop Notices */}
                  {selectedPackage === null &&
                    linkedParentOrder &&
                    backdropRequirement.unlimitedSolid &&
                    selectedBackdropIds.length > 0 && (
                      <div className="flex items-start gap-2 rounded-md border border-border bg-secondary/60 px-3.5 py-2.5 text-xs text-muted-foreground">
                        <Info className="mt-0.5 size-4 shrink-0" />
                        <p>
                          Parent package ({linkedParentOrder.package_name}) already includes all solid backdrops — no extra backdrop fee required.
                        </p>
                      </div>
                    )}

                  {selectedPackage === null &&
                    selectedBackdropIds.length > 0 &&
                    backdropRequirement.extraBackdropsNeeded > 0 && (
                      <div className="flex items-start gap-2 rounded-md border border-status-warning-border bg-status-warning-subtle px-3.5 py-2.5 text-xs text-status-warning">
                        <AlertCircle className="mt-0.5 size-4 shrink-0" />
                        <p>
                          {linkedParentOrder && linkedParentOrder.package_id
                            ? `${linkedParentOrder.package_name ?? "Parent package"} includes ${linkedParentOrder.included_backdrops_limit ?? 0} backdrop${(linkedParentOrder.included_backdrops_limit ?? 0) === 1 ? "" : "s"} (${linkedParentOrder.existing_backdrop_ids.length} already on ${linkedParentOrder.order_no}). `
                            : "Add-on-only orders include 0 free backdrops. "}
                          {selectedBackdropIds.length} new backdrop
                          {selectedBackdropIds.length === 1 ? "" : "s"}{" "}
                          automatically synced{" "}
                          <strong>
                            {backdropRequirement.extraBackdropsNeeded}×{" "}
                            {extraBackdropAddon?.name ??
                              "Additional Backdrop Color"}
                          </strong>
                          .
                        </p>
                      </div>
                    )}

                  {/* Inline extra backdrop prompt (normal package mode) */}
                  {selectedPackage !== null &&
                    backdropRequirement.missingExtraQty > 0 && (
                    <div className="flex flex-col gap-2.5 rounded-md border border-status-warning-border bg-status-warning-subtle px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-2 text-xs text-status-warning">
                        <AlertCircle className="mt-0.5 size-4 shrink-0" />
                        <div>
                          <p className="font-semibold">
                            {backdropRequirement.needsTypeUnlock
                              ? backdropRequirement.typeUnlockReason
                              : `Selected ${selectedBackdropIds.length} backdrops (${selectedPackage?.included_backdrops_limit} included in ${selectedPackage?.name}).`}
                          </p>
                          <p className="mt-0.5 opacity-90">
                            {extraBackdropAddon
                              ? `Add ${backdropRequirement.missingExtraQty}× ${extraBackdropAddon.name} to cover the extra selection.`
                              : "Remove extra backdrop(s) or activate the Additional Backdrop Color add-on in Catalog."}
                          </p>
                        </div>
                      </div>
                      {extraBackdropAddon && (
                        <Button
                          type="button"
                          onClick={handleAddRequiredExtraBackdrops}
                          className="min-h-11 shrink-0 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-[#75171A]"
                        >
                          + Add {extraBackdropAddon.name} (
                          {formatCurrency(
                            extraBackdropAddon.price *
                              backdropRequirement.missingExtraQty
                          )}
                          )
                        </Button>
                      )}
                    </div>
                  )}
                </Card>

                {/* 3. ADD-ONS */}
                <Card className="space-y-3 rounded-md border border-border bg-card p-4 shadow-none ring-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border">
                    <div className="flex items-center gap-4 overflow-x-auto">
                      {ADDON_CATEGORIES.map((cat) => {
                        const active =
                          !normalizedSearch && addonCategoryTab === cat.value;
                        return (
                          <button
                            key={cat.value}
                            type="button"
                            onClick={() => {
                              setSearchQuery("");
                              setAddonCategoryTab(cat.value);
                            }}
                            className={cn(
                              "relative min-h-11 shrink-0 px-1 text-sm transition-colors",
                              active
                                ? "font-semibold text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-primary"
                                : "font-medium text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="section-kicker hidden pb-2 sm:block">Add-ons</p>
                  </div>

                  {filteredAddons.length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted-foreground">
                      No add-ons in this category.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
                      {filteredAddons.map((addon) => {
                        const qty = cartAddons[addon.id] ?? 0;
                        const isExtraBackdrop =
                          extraBackdropAddon?.id === addon.id;
                        const plusCapped =
                          selectedPackage !== null &&
                          isExtraBackdrop &&
                          qty >= backdropRequirement.extraBackdropsNeeded;
                        const capTooltip = plusCapped
                          ? "Select another backdrop color to add more"
                          : undefined;

                        return (
                          <div
                            key={addon.id}
                            className={cn(
                              "flex items-center justify-between gap-3 rounded-md border px-3 py-2.5 transition-colors",
                              qty > 0
                                ? "border-brand bg-brand-subtle/40"
                                : "border-border bg-card"
                            )}
                          >
                            <div className="min-w-0 flex-1 pr-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-sm leading-snug font-medium text-foreground">
                                  {addon.name}
                                </p>
                                {addon.requires_editing && (
                                  <Badge
                                    variant="outline"
                                    className="rounded border-status-warning-border bg-status-warning-subtle px-1 py-0 text-[9px] font-semibold text-status-warning uppercase"
                                  >
                                    Editing
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs font-semibold text-muted-foreground tabular-nums">
                                {formatCurrency(addon.price)}
                              </p>
                              {plusCapped && (
                                <p className="mt-0.5 text-[10px] text-muted-foreground">
                                  Select another backdrop color to add more
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`Remove one ${addon.name}`}
                                disabled={qty === 0}
                                onClick={() => handleAdjustAddon(addon.id, -1)}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-[#E5E5E3] bg-card text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:bg-secondary/50 disabled:text-muted-foreground/70"
                              >
                                <Minus className="size-4" strokeWidth={2} />
                              </button>
                              <span className="w-7 text-center text-sm font-semibold text-foreground tabular-nums">
                                {qty}
                              </span>
                              <button
                                type="button"
                                aria-label={`Add one ${addon.name}`}
                                title={capTooltip}
                                disabled={plusCapped}
                                onClick={() => handleAdjustAddon(addon.id, 1)}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-[#E5E5E3] bg-card text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:bg-secondary/50 disabled:text-muted-foreground/70"
                              >
                                <Plus className="size-4" strokeWidth={2} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {/* 4. PROMOTIONS & VOUCHERS */}
                <Card className="space-y-4 rounded-md border border-border bg-card p-4 shadow-none ring-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Tag className="size-4 text-brand" strokeWidth={1.75} />
                      <p className="section-kicker">Promotions & Vouchers</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void refreshPromotions()}
                      className="h-8 rounded-md text-xs text-muted-foreground"
                    >
                      <RefreshCw className="size-3.5" />
                      Sync quotas
                    </Button>
                  </div>

                  {/* Package / Parent promo-exemption notice */}
                  {promosExempt && (selectedPackage || linkedParentOrder) && (
                    <div className="flex items-start gap-2 rounded-md border border-border bg-secondary/60 px-3.5 py-2.5 text-xs text-muted-foreground">
                      <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <p>
                        {parentExemptFromPromos ? (
                          <>
                            Promotions unavailable — linked parent order (
                            <span className="font-semibold text-foreground">
                              {linkedParentOrder?.package_name ??
                                linkedParentOrder?.order_no}
                            </span>
                            ) is exempt from promos.
                          </>
                        ) : (
                          <>
                            <span className="font-semibold text-foreground">
                              {selectedPackage?.name}
                            </span>{" "}
                            is exempt from discounts and vouchers.
                          </>
                        )}
                      </p>
                    </div>
                  )}

                  {/* Add-on-only notice for per-head promos */}
                  {!promosExempt && selectedPackage === null && (
                    <div className="flex items-start gap-2 rounded-md border border-border bg-background/70 px-3.5 py-2 text-xs text-muted-foreground">
                      <Info className="mt-0.5 size-3.5 shrink-0" />
                      <p>Per-head ID promos (e.g. STU10) apply to packages only.</p>
                    </div>
                  )}

                  {/* Quick Code Apply */}
                  <div className="flex gap-2">
                    <Input
                      value={promoCodeInput}
                      disabled={promosExempt}
                      onChange={(e) => setPromoCodeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleApplyPromoCode();
                        }
                      }}
                      placeholder="Enter promo code (e.g. STU10)"
                      className="h-11 rounded-md font-mono text-xs uppercase disabled:cursor-not-allowed disabled:bg-secondary/50"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={promosExempt}
                      onClick={handleApplyPromoCode}
                      className="min-h-11 shrink-0 rounded-md border-border px-4 font-semibold"
                    >
                      Apply
                    </Button>
                  </div>

                  {/* Monetary Discounts (max 1) */}
                  {monetaryPromos.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Discount (Max 1 per order)
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {monetaryPromos.map((promo) => {
                          const isSelected =
                            selectedMonetaryPromoId === promo.id;
                          const exhausted = isPromoExhausted(promo);
                          const pkgMatch = isPromoApplicableToPackage(
                            promo,
                            selectedPackage
                          );
                          const needsPkg =
                            promo.promo_type === "percent_per_head" &&
                            !selectedPackage;
                          const needsBooking =
                            promo.requires_paid_booking && !isPaidBookingActive;
                          const disabled =
                            promosExempt ||
                            (!isSelected &&
                              (exhausted ||
                                !pkgMatch ||
                                needsPkg ||
                                needsBooking));

                          return (
                            <button
                              key={promo.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => handleToggleMonetaryPromo(promo)}
                              className={cn(
                                "flex min-h-11 flex-col items-start justify-between rounded-md border px-3 py-2.5 text-left transition-colors",
                                isSelected
                                  ? "border-brand bg-brand-subtle ring-1 ring-brand/20"
                                  : disabled
                                    ? "cursor-not-allowed border-border bg-secondary/50 opacity-55"
                                    : "border-border bg-card hover:bg-secondary/40"
                              )}
                            >
                              <div className="flex w-full items-start justify-between gap-2">
                                <span className="text-xs font-semibold text-foreground">
                                  {promo.name}
                                </span>
                                {promo.code && (
                                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                                    {promo.code}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                <span className="font-semibold text-brand tabular-nums">
                                  {promo.promo_type === "percent_per_head"
                                    ? `${promo.discount_value}% / head`
                                    : promo.promo_type === "percent_order"
                                      ? `${promo.discount_value}% off`
                                      : `${formatPrice(promo.discount_value)} off`}
                                </span>
                                {promo.requires_id && (
                                  <span>· Valid ID required</span>
                                )}
                                {promo.max_redemptions !== null && (
                                  <span className="tabular-nums">
                                    · {promo.redemptions_remaining ?? 0}/
                                    {promo.max_redemptions} left
                                  </span>
                                )}
                                {needsPkg && <span>· Packages only</span>}
                                {!promosExempt && !needsPkg && !pkgMatch && (
                                  <span>· Ineligible package</span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Per-Head / Valid ID Verification Panel */}
                  {selectedMonetaryPromo &&
                    (selectedMonetaryPromo.promo_type === "percent_per_head" ||
                      selectedMonetaryPromo.requires_id) && (
                      <div className="space-y-3 rounded-md border border-brand-border bg-brand-subtle/60 p-3">
                        {selectedMonetaryPromo.promo_type ===
                          "percent_per_head" && (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-semibold text-foreground">
                                Eligible Heads (with Valid ID)
                              </p>
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                {selectedMonetaryPromo.discount_value}% × (
                                {clampedEligibleHeads}/{totalPax} pax) of{" "}
                                {formatCurrency(selectedPackage?.price ?? 0)} ={" "}
                                <strong className="text-brand">
                                  −{formatCurrency(promoDiscountPreview)}
                                </strong>
                              </p>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label="Decrease eligible heads"
                                disabled={clampedEligibleHeads <= 1}
                                onClick={() =>
                                  setEligibleHeads(
                                    Math.max(1, clampedEligibleHeads - 1)
                                  )
                                }
                                className="flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border bg-card disabled:opacity-40"
                              >
                                <Minus className="size-4" />
                              </button>
                              <span className="w-8 text-center text-sm font-semibold tabular-nums">
                                {clampedEligibleHeads}
                              </span>
                              <button
                                type="button"
                                aria-label="Increase eligible heads"
                                disabled={clampedEligibleHeads >= totalPax}
                                onClick={() =>
                                  setEligibleHeads(
                                    Math.min(totalPax, clampedEligibleHeads + 1)
                                  )
                                }
                                className="flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border bg-card disabled:opacity-40"
                              >
                                <Plus className="size-4" />
                              </button>
                            </div>
                          </div>
                        )}

                        {selectedMonetaryPromo.requires_id && (
                          <label
                            htmlFor="pos-id-verified"
                            className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border border-brand-border bg-card px-3 py-2 text-xs font-semibold text-foreground"
                          >
                            <Checkbox
                              id="pos-id-verified"
                              checked={idVerified}
                              onCheckedChange={(val) =>
                                setIdVerified(val === true)
                              }
                            />
                            <span>
                              Valid ID Verified{" "}
                              <span className="text-status-danger">*</span>
                            </span>
                            {!idVerified && (
                              <span className="ml-auto text-[11px] font-medium text-status-danger">
                                Required to submit
                              </span>
                            )}
                          </label>
                        )}
                      </div>
                    )}

                  {/* Freebie Vouchers */}
                  {freebiePromos.length > 0 && (
                    <div className="space-y-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        <Gift className="size-3.5" />
                        Freebies & Vouchers
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {freebiePromos.map((promo) => {
                          const isSelected = effectiveFreebiePromoIds.includes(
                            promo.id
                          );
                          const exhausted = isPromoExhausted(promo);
                          const pkgMatch = isPromoApplicableToPackage(
                            promo,
                            selectedPackage
                          );
                          const bookingMet =
                            !promo.requires_paid_booking || isPaidBookingActive;
                          const disabled =
                            promosExempt ||
                            (!isSelected &&
                              (exhausted || !pkgMatch || !bookingMet));

                          return (
                            <button
                              key={promo.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => handleToggleFreebiePromo(promo)}
                              className={cn(
                                "flex min-h-11 items-start justify-between gap-2 rounded-md border px-3 py-2 text-left transition-colors",
                                isSelected
                                  ? "border-brand bg-brand-subtle ring-1 ring-brand/20"
                                  : disabled
                                    ? "cursor-not-allowed border-border bg-secondary/50 opacity-55"
                                    : "border-border bg-card hover:bg-secondary/40"
                              )}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-foreground">
                                  {promo.freebie_label ?? promo.name}
                                </p>
                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                  {promo.requires_paid_booking &&
                                    "Paid booking · "}
                                  {promo.applies_to_categories &&
                                    promo.applies_to_categories.length > 0 &&
                                    `${promo.applies_to_categories.map(getPackageCategoryLabel).join(", ")}`}
                                  {!promo.requires_paid_booking &&
                                    (!promo.applies_to_categories ||
                                      promo.applies_to_categories.length ===
                                        0) &&
                                    promo.name}
                                </p>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1">
                                {promo.max_redemptions !== null && (
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      "rounded px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                                      exhausted
                                        ? "border-status-danger-border bg-status-danger-subtle text-status-danger"
                                        : "border-border bg-card text-foreground"
                                    )}
                                  >
                                    {exhausted
                                      ? "0 left"
                                      : `${promo.redemptions_remaining ?? 0}/${promo.max_redemptions} left`}
                                  </Badge>
                                )}
                                {isSelected && (
                                  <span className="text-[10px] font-semibold text-brand">
                                    Attached
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Collapsible Policy Reminder */}
                  <div className="rounded-md border border-border bg-background/60">
                    <button
                      type="button"
                      onClick={() => setPolicyExpanded((prev) => !prev)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-muted-foreground hover:text-foreground"
                    >
                      <span className="flex items-center gap-1.5 font-medium">
                        <Info className="size-3.5 shrink-0" />
                        Studio Policies Reminder
                      </span>
                      {policyExpanded ? (
                        <ChevronUp className="size-3.5" />
                      ) : (
                        <ChevronDown className="size-3.5" />
                      )}
                    </button>
                    {policyExpanded && (
                      <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                        Kids under 3 years old are free · 1st pet is free if leashed &amp; diapered · Extra companions beyond package limit are charged ₱150 each.
                      </p>
                    )}
                  </div>
                </Card>
              </div>

              {/* RIGHT COLUMN — Sticky Current Order Summary */}
              <aside
                id="pos-order-summary"
                className="self-start lg:sticky lg:top-6"
              >
                <Card className="flex flex-col gap-0 overflow-hidden rounded-md border border-border bg-card p-0 shadow-none ring-0 lg:max-h-[calc(100vh-3rem)]">
                  {/* Pinned Header */}
                  <div className="flex shrink-0 items-baseline justify-between gap-2 border-b border-border px-5 pt-4 pb-3">
                    <h2 className="text-base font-semibold text-foreground">
                      Current Order
                    </h2>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {bookingType === "booking" ? "Booking" : "Walk-in"} ·{" "}
                      {selectedPackage
                        ? `${totalPax} pax`
                        : `${cartItemCount} ${cartItemCount === 1 ? "item" : "items"}`}
                    </span>
                  </div>

                  {/* Scrollable Body */}
                  <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-3.5">
                    {/* Linked parent order banner with context summary */}
                    {linkedParentOrder && (
                      <div className="space-y-1 rounded-md border border-brand-border bg-brand-subtle px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <Link2
                              className="size-3.5 shrink-0 text-brand"
                              strokeWidth={1.75}
                            />
                            <p className="truncate font-medium text-foreground">
                              Linked to{" "}
                              <span className="font-mono font-semibold text-brand tabular-nums">
                                {linkedParentOrder.order_no}
                              </span>{" "}
                              · {linkedParentOrder.customer_name}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleUnlinkParentOrder}
                            className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-brand hover:underline"
                          >
                            <X className="size-3" strokeWidth={2} />
                            Unlink
                          </button>
                        </div>
                        <p className="pl-5 text-[11px] text-muted-foreground tabular-nums">
                          {[
                            linkedParentOrder.package_name ?? "Add-on order",
                            `${linkedParentOrder.total_pax} pax`,
                            linkedParentOrder.package_id
                              ? linkedParentOrder.included_backdrops_limit ===
                                null
                                ? "All solid backdrops included"
                                : `${linkedParentOrder.existing_backdrop_ids.length}/${linkedParentOrder.included_backdrops_limit + linkedParentOrder.existing_extra_backdrop_qty} backdrop${linkedParentOrder.included_backdrops_limit + linkedParentOrder.existing_extra_backdrop_qty === 1 ? "" : "s"} used`
                              : `${linkedParentOrder.existing_backdrop_ids.length} backdrop${linkedParentOrder.existing_backdrop_ids.length === 1 ? "" : "s"} used`,
                          ].join(" · ")}
                        </p>
                      </div>
                    )}

                    {/* Customer Name + Link to Order Popover */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="pos-customer-name" className="text-xs">
                          Customer Name{" "}
                          <span className="text-status-danger">*</span>
                        </Label>

                        <Popover
                          open={linkPopoverOpen}
                          onOpenChange={(nextOpen) => {
                            setLinkPopoverOpen(nextOpen);
                            if (nextOpen) {
                              setLinkSearch("");
                              void loadLinkableOrders();
                            }
                          }}
                        >
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              disabled={!isOnline}
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
                            >
                              <Link2
                                className="size-3 text-muted-foreground"
                                strokeWidth={1.75}
                              />
                              <span>
                                {linkedParentOrder
                                  ? "Change Order"
                                  : "Link to Order"}
                              </span>
                            </button>
                          </PopoverTrigger>
                          <PopoverContent
                            align="end"
                            sideOffset={6}
                            className="w-80 p-2"
                          >
                            <div className="space-y-2">
                              <div className="relative">
                                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                  value={linkSearch}
                                  onChange={(e) =>
                                    setLinkSearch(e.target.value)
                                  }
                                  placeholder="Search ORD-... or customer..."
                                  className="h-9 rounded-md pl-8 text-xs"
                                />
                              </div>

                              <div className="max-h-64 overflow-y-auto">
                                {loadingLinkable ? (
                                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
                                    <Loader2 className="size-3.5 animate-spin" />
                                    Loading orders...
                                  </div>
                                ) : filteredLinkableOrders.length === 0 ? (
                                  <p className="py-6 text-center text-xs text-muted-foreground">
                                    No linkable orders found today.
                                  </p>
                                ) : (
                                  <div className="space-y-1">
                                    {filteredLinkableOrders.map((ord) => {
                                      const isCurrent =
                                        linkedParentOrder?.id === ord.id;
                                      return (
                                        <button
                                          key={ord.id}
                                          type="button"
                                          onClick={() =>
                                            handleLinkParentOrder(ord)
                                          }
                                          className={cn(
                                            "flex w-full flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left text-xs transition-colors",
                                            isCurrent
                                              ? "border-brand-border bg-brand-subtle"
                                              : "border-transparent hover:border-border hover:bg-secondary/60"
                                          )}
                                        >
                                          <div className="flex w-full items-center justify-between gap-2">
                                            <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">
                                              {ord.order_no}
                                            </span>
                                            <span className="text-[10px] font-medium text-muted-foreground tabular-nums">
                                              {ord.payment_status === "deposit"
                                                ? "Deposit · "
                                                : ""}
                                              {formatStudioTime(ord.session_at)}
                                            </span>
                                          </div>
                                          <p className="w-full truncate font-medium text-foreground">
                                            {ord.customer_name}
                                          </p>
                                          {ord.package_name && (
                                            <p className="w-full truncate text-[11px] text-muted-foreground">
                                              {ord.package_name}
                                            </p>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          </PopoverContent>
                        </Popover>
                      </div>

                      <Input
                        id="pos-customer-name"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g. Mika Santos"
                        readOnly={linkedParentOrder !== null}
                        className={cn(
                          "h-10 rounded-md",
                          linkedParentOrder && "bg-secondary/50 text-foreground"
                        )}
                        required
                      />
                    </div>

                    {/* Confirmed Booking Controls */}
                    {bookingType === "booking" && (
                      <div className="space-y-2.5 rounded-md border border-brand-border bg-brand-subtle/40 p-3">
                        <div className="space-y-1">
                          <Label htmlFor="pos-session-at" className="text-xs">
                            Session Schedule
                          </Label>
                          <Input
                            id="pos-session-at"
                            type="datetime-local"
                            value={sessionAtLocal}
                            onChange={(e) => setSessionAtLocal(e.target.value)}
                            className="h-9 rounded-md bg-card text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="grid grid-cols-2 gap-1.5">
                            <Button
                              type="button"
                              variant={
                                bookingPayMode === "deposit" &&
                                Number.isFinite(rawDepositAmount) &&
                                Math.abs(
                                  clampedDepositAmount -
                                    (totalAmountPreview > 0
                                      ? Math.min(
                                          defaultReservationFee,
                                          totalAmountPreview
                                        )
                                      : defaultReservationFee)
                                ) < 0.01
                                  ? "default"
                                  : "outline"
                              }
                              disabled={
                                totalAmountPreview > 0 &&
                                defaultReservationFee >= totalAmountPreview
                              }
                              onClick={() => {
                                if (
                                  totalAmountPreview > 0 &&
                                  defaultReservationFee >= totalAmountPreview
                                ) {
                                  setBookingPayMode("full");
                                  setDepositAmountInput(
                                    totalAmountPreview.toFixed(2)
                                  );
                                } else {
                                  setBookingPayMode("deposit");
                                  const capped =
                                    totalAmountPreview > 0
                                      ? Math.min(
                                          defaultReservationFee,
                                          totalAmountPreview
                                        )
                                      : defaultReservationFee;
                                  setDepositAmountInput(capped.toFixed(2));
                                }
                              }}
                              className="h-9 rounded-md px-2 text-xs font-semibold tabular-nums"
                            >
                              {formatPrice(
                                totalAmountPreview > 0
                                  ? Math.min(
                                      defaultReservationFee,
                                      totalAmountPreview
                                    )
                                  : defaultReservationFee
                              )}{" "}
                              Deposit
                            </Button>
                            <Button
                              type="button"
                              variant={
                                bookingPayMode === "full"
                                  ? "default"
                                  : "outline"
                              }
                              onClick={() => {
                                setBookingPayMode("full");
                                setDepositAmountInput(
                                  totalAmountPreview > 0
                                    ? totalAmountPreview.toFixed(2)
                                    : ""
                                );
                              }}
                              className="h-9 rounded-md px-2 text-xs font-semibold"
                            >
                              Full Payment
                            </Button>
                          </div>

                          {bookingPayMode === "deposit" && (
                            <div>
                              <Label
                                htmlFor="pos-deposit-amount"
                                className="text-[11px] text-muted-foreground"
                              >
                                Deposit Amount (₱)
                              </Label>
                              <Input
                                id="pos-deposit-amount"
                                type="number"
                                step="0.01"
                                min="0"
                                max={
                                  totalAmountPreview > 0
                                    ? totalAmountPreview
                                    : undefined
                                }
                                value={depositAmountInput}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (!val.trim()) {
                                    setDepositAmountInput("");
                                    return;
                                  }
                                  const parsed = Number(val);
                                  if (Number.isFinite(parsed) && parsed < 0) {
                                    setDepositAmountInput("0");
                                    return;
                                  }
                                  if (
                                    Number.isFinite(parsed) &&
                                    totalAmountPreview > 0 &&
                                    parsed > totalAmountPreview
                                  ) {
                                    setDepositAmountInput(
                                      totalAmountPreview.toFixed(2)
                                    );
                                    return;
                                  }
                                  setDepositAmountInput(val);
                                }}
                                className="mt-1 h-9 rounded-md bg-card text-sm font-semibold tabular-nums"
                              />
                              {depositExceedsTotal && (
                                <p className="mt-1 text-[11px] text-status-danger">
                                  Capped at order total (
                                  {formatCurrency(totalAmountPreview)}).
                                </p>
                              )}
                              {totalAmountPreview > 0 &&
                                defaultReservationFee >= totalAmountPreview && (
                                  <p className="mt-1 text-[11px] text-muted-foreground">
                                    Order total is at or below the deposit fee — switch to Full Payment.
                                  </p>
                                )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Line Items & Attached Freebies */}
                    <div className="divide-y divide-border border-y border-border">
                      {cartItemCount === 0 ? (
                        <p className="py-5 text-center text-xs text-muted-foreground">
                          Select a package or add-on to begin.
                        </p>
                      ) : (
                        <>
                          {selectedPackage && (
                            <div className="space-y-2 py-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <p className="min-w-0 truncate text-sm font-medium text-foreground">
                                  {selectedPackage.name}
                                </p>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="text-sm font-semibold text-foreground tabular-nums">
                                    {formatCurrency(selectedPackage.price)}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="Remove package"
                                    onClick={() => applyPackageChange(null)}
                                    className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-status-danger"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Inline package-bounded Base Pax selector */}
                              <div>
                                <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-2.5 py-1.5">
                                  <span className="text-xs font-medium text-muted-foreground">
                                    Paying Heads
                                  </span>

                                  <div className="flex shrink-0 items-center gap-1">
                                    {selectedPackage.min_pax ===
                                    selectedPackage.max_pax ? (
                                      <span className="text-xs font-semibold text-foreground tabular-nums">
                                        {selectedPackage.max_pax} pax
                                      </span>
                                    ) : selectedPackage.max_pax -
                                        selectedPackage.min_pax <=
                                      4 ? (
                                      <div
                                        role="group"
                                        aria-label="Paying heads"
                                        className="inline-flex items-center gap-1"
                                      >
                                        {Array.from(
                                          {
                                            length:
                                              selectedPackage.max_pax -
                                              selectedPackage.min_pax +
                                              1,
                                          },
                                          (_, idx) =>
                                            selectedPackage.min_pax + idx
                                        ).map((paxVal) => {
                                          const active =
                                            effectiveBasePax === paxVal;
                                          const lockedByExtra =
                                            additionalPaxQty > 0 &&
                                            paxVal < selectedPackage.max_pax;
                                          return (
                                            <button
                                              key={paxVal}
                                              type="button"
                                              disabled={lockedByExtra}
                                              title={
                                                lockedByExtra
                                                  ? "Remove Additional Pax first to lower base heads"
                                                  : undefined
                                              }
                                              aria-pressed={active}
                                              onClick={() =>
                                                handleBasePaxChange(paxVal)
                                              }
                                              className={cn(
                                                "inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-semibold tabular-nums transition-colors",
                                                active
                                                  ? "border-primary bg-primary text-primary-foreground"
                                                  : "border-[#E5E5E3] bg-card text-foreground hover:bg-secondary",
                                                lockedByExtra &&
                                                  "cursor-not-allowed bg-secondary/50 text-muted-foreground/60 hover:bg-secondary/50"
                                              )}
                                            >
                                              {paxVal}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          aria-label="Decrease paying heads"
                                          disabled={
                                            effectiveBasePax <=
                                              selectedPackage.min_pax ||
                                            additionalPaxQty > 0
                                          }
                                          title={
                                            additionalPaxQty > 0
                                              ? "Remove Additional Pax first to lower base heads"
                                              : undefined
                                          }
                                          onClick={() =>
                                            handleBasePaxChange(
                                              effectiveBasePax - 1
                                            )
                                          }
                                          className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E5E3] bg-card text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:bg-secondary/50 disabled:text-muted-foreground/70"
                                        >
                                          <Minus className="size-3.5" />
                                        </button>
                                        <span className="w-6 text-center text-xs font-semibold text-foreground tabular-nums">
                                          {effectiveBasePax}
                                        </span>
                                        <button
                                          type="button"
                                          aria-label="Increase paying heads"
                                          disabled={
                                            effectiveBasePax >=
                                            selectedPackage.max_pax
                                          }
                                          onClick={() =>
                                            handleBasePaxChange(
                                              effectiveBasePax + 1
                                            )
                                          }
                                          className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E5E3] bg-card text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:bg-secondary/50 disabled:text-muted-foreground/70"
                                        >
                                          <Plus className="size-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {additionalPaxQty > 0 && (
                                  <p className="mt-1 px-0.5 text-[11px] text-muted-foreground tabular-nums">
                                    Includes {additionalPaxQty} extra pax
                                  </p>
                                )}
                              </div>
                            </div>
                          )}

                          {addonItems.map(({ addon, qty }) => {
                            const isExtraBackdrop =
                              extraBackdropAddon?.id === addon.id;
                            const cartPlusCapped =
                              selectedPackage !== null &&
                              isExtraBackdrop &&
                              qty >= backdropRequirement.extraBackdropsNeeded;

                            return (
                              <div
                                key={addon.id}
                                className="flex items-center justify-between gap-2 py-2.5"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-foreground">
                                    {addon.name}
                                  </p>
                                  <p className="text-xs text-muted-foreground tabular-nums">
                                    {formatCurrency(addon.price * qty)}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Decrease ${addon.name}`}
                                    onClick={() =>
                                      handleAdjustAddon(addon.id, -1)
                                    }
                                    className="flex size-8 items-center justify-center rounded-md border border-[#E5E5E3] bg-card text-foreground hover:bg-secondary"
                                  >
                                    <Minus className="size-3" />
                                  </button>
                                  <span className="w-6 text-center text-xs font-semibold tabular-nums">
                                    {qty}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Increase ${addon.name}`}
                                    title={
                                      cartPlusCapped
                                        ? "Select another backdrop color to add more"
                                        : undefined
                                    }
                                    disabled={cartPlusCapped}
                                    onClick={() =>
                                      handleAdjustAddon(addon.id, 1)
                                    }
                                    className="flex size-8 items-center justify-center rounded-md border border-[#E5E5E3] bg-card text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:bg-secondary/50 disabled:text-muted-foreground/70"
                                  >
                                    <Plus className="size-3" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${addon.name}`}
                                    onClick={() => handleRemoveAddon(addon.id)}
                                    className="ml-0.5 flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-status-danger"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          {attachedFreebies.map((freebie) => (
                            <div
                              key={freebie.id}
                              className="flex items-center justify-between gap-2 py-2 text-xs"
                            >
                              <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                                <Gift
                                  className="size-3.5 shrink-0"
                                  strokeWidth={1.75}
                                />
                                <span className="truncate font-medium text-foreground/85">
                                  {freebie.freebie_label ?? freebie.name}
                                </span>
                              </span>
                              <span className="shrink-0 text-[11px] font-semibold tracking-wide text-brand/90 uppercase">
                                Free
                              </span>
                            </div>
                          ))}
                        </>
                      )}
                    </div>

                    {/* Selected Backdrops chips */}
                    {selectedBackdropIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedBackdropIds.map((id) => {
                          const bd = backdropById.get(id);
                          if (!bd) return null;
                          return (
                            <span
                              key={id}
                              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium"
                            >
                              <span
                                className="size-2.5 rounded-full ring-1 ring-black/15"
                                style={{ backgroundColor: bd.hex_color }}
                              />
                              {bd.name}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {/* Opt-in Notes, Voucher Ref & Admin Manual Discount Chips */}
                    <div className="space-y-2.5">
                      {(!orderNoteVisible ||
                        !voucherRefVisible ||
                        (isAdmin && !manualDiscountVisible)) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!orderNoteVisible && (
                            <button
                              type="button"
                              onClick={() => setShowOrderNote(true)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                            >
                              <Plus className="size-3" strokeWidth={1.75} />
                              Note
                            </button>
                          )}
                          {!voucherRefVisible && (
                            <button
                              type="button"
                              onClick={() => setShowVoucherRef(true)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                            >
                              <Plus className="size-3" strokeWidth={1.75} />
                              Voucher ref
                            </button>
                          )}
                          {isAdmin && !manualDiscountVisible && (
                            <button
                              type="button"
                              onClick={() => setShowManualDiscount(true)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                            >
                              <Plus className="size-3" strokeWidth={1.75} />
                              Manual discount
                            </button>
                          )}
                        </div>
                      )}

                      {orderNoteVisible && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <Label
                              htmlFor="pos-order-notes"
                              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                            >
                              Order / Booking Notes
                            </Label>
                            <button
                              type="button"
                              aria-label="Clear and hide order notes"
                              onClick={() => {
                                setOrderNotes("");
                                setShowOrderNote(false);
                              }}
                              className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                            >
                              <X className="size-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                          <Textarea
                            id="pos-order-notes"
                            value={orderNotes}
                            onChange={(e) => setOrderNotes(e.target.value)}
                            rows={2}
                            className="min-h-14 rounded-md text-xs"
                          />
                        </div>
                      )}

                      {voucherRefVisible && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <Label
                              htmlFor="pos-voucher-ref"
                              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                            >
                              Voucher / Freebie Reference
                            </Label>
                            <button
                              type="button"
                              aria-label="Clear and hide voucher reference"
                              onClick={() => {
                                setVoucherNotes("");
                                setShowVoucherRef(false);
                              }}
                              className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                            >
                              <X className="size-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                          <Input
                            id="pos-voucher-ref"
                            value={voucherNotes}
                            onChange={(e) => setVoucherNotes(e.target.value)}
                            className="h-9 rounded-md text-xs"
                          />
                        </div>
                      )}

                      {manualDiscountVisible && (
                        <div className="space-y-1 rounded-md border border-border bg-background/60 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <Label
                              htmlFor="pos-manual-discount"
                              className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                            >
                              Manual Discount (₱)
                            </Label>
                            <button
                              type="button"
                              aria-label="Clear and hide manual discount"
                              onClick={() => {
                                setManualDiscountInput("");
                                setShowManualDiscount(false);
                              }}
                              className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                            >
                              <X className="size-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                          <Input
                            id="pos-manual-discount"
                            type="number"
                            step="0.01"
                            min="0"
                            max={discountedSubtotalPreview}
                            value={manualDiscountInput}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!val.trim()) {
                                setManualDiscountInput("");
                                return;
                              }
                              const parsed = Number(val);
                              if (Number.isFinite(parsed) && parsed < 0) {
                                setManualDiscountInput("0");
                                return;
                              }
                              setManualDiscountInput(val);
                            }}
                            placeholder="0.00"
                            className="h-9 rounded-md bg-card text-sm font-medium tabular-nums"
                          />
                          {manualDiscountCapped && (
                            <p className="text-[11px] text-status-warning">
                              Clamped to discounted subtotal (
                              {formatCurrency(discountedSubtotalPreview)}).
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Pinned Totals, Payment Method & Submit Footer */}
                  <div className="shrink-0 space-y-3 border-t border-border bg-card px-5 pt-3 pb-4">
                    {/* Totals Breakdown */}
                    <div className="space-y-1.5 text-xs tabular-nums">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Subtotal</span>
                        <span className="font-medium text-foreground">
                          {formatCurrency(subtotalPreview)}
                        </span>
                      </div>
                      {promoDiscountPreview > 0 && (
                        <div className="flex justify-between text-brand">
                          <span className="truncate pr-2">
                            Discount (
                            {selectedMonetaryPromo?.code ??
                              selectedMonetaryPromo?.name}
                            )
                          </span>
                          <span className="shrink-0 font-semibold">
                            −{formatCurrency(promoDiscountPreview)}
                          </span>
                        </div>
                      )}
                      {isAdmin && manualDiscountPreview > 0 && (
                        <div className="flex justify-between text-brand">
                          <span>Manual Discount</span>
                          <span className="font-semibold">
                            −{formatCurrency(manualDiscountPreview)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-baseline justify-between border-t border-border pt-2">
                        <span className="text-sm font-semibold text-foreground">
                          Total
                        </span>
                        <span className="text-2xl font-bold text-foreground tabular-nums">
                          {formatCurrency(totalAmountPreview)}
                        </span>
                      </div>
                      {effectivePaymentStatus === "deposit" && (
                        <div className="flex justify-between rounded-md border border-status-warning-border bg-status-warning-subtle px-2.5 py-1.5 text-xs text-status-warning">
                          <span className="font-medium">
                            Remaining on session day
                          </span>
                          <span className="font-bold">
                            {formatCurrency(remainingBalancePreview)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Payment Method Selector */}
                    <div className="grid grid-cols-2 gap-2">
                      {PAYMENT_METHODS.map((pm) => {
                        const active = paymentMethod === pm.value;
                        return (
                          <button
                            key={pm.value}
                            type="button"
                            onClick={() => setPaymentMethod(pm.value)}
                            className={cn(
                              "min-h-11 rounded-md border px-2 text-xs font-semibold transition-colors",
                              active
                                ? "border-brand bg-brand-subtle text-brand ring-1 ring-brand/20"
                                : "border-border bg-card text-foreground hover:bg-secondary/60"
                            )}
                          >
                            {pm.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Kanban handoff toggle */}
                    <div className="space-y-1 pt-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label
                          htmlFor="pos-create-kanban"
                          className="cursor-pointer text-xs font-medium text-muted-foreground"
                        >
                          Create shoot card on Kanban
                        </Label>
                        <Switch
                          id="pos-create-kanban"
                          checked={createKanbanTask}
                          onCheckedChange={setCreateKanbanTask}
                        />
                      </div>
                      {linkedParentOrder && !createKanbanTask && (
                        <p className="text-[11px] text-muted-foreground">
                          Add-ons will automatically append to{" "}
                          <span className="font-mono font-medium text-foreground tabular-nums">
                            {linkedParentOrder.order_no}
                          </span>
                          &rsquo;s active Kanban card.
                        </p>
                      )}
                    </div>

                    {/* Submit CTA */}
                    <div className="space-y-1.5">
                      <Button
                        type="button"
                        onClick={() => void handleSubmitOrder()}
                        disabled={submitBlocker !== null || submittingOrder}
                        className="min-h-12 w-full rounded-md bg-primary text-sm font-semibold text-primary-foreground hover:bg-[#75171A] disabled:opacity-50"
                      >
                        {submittingOrder ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            Submitting...
                          </>
                        ) : !isOnline ? (
                          <>
                            <WifiOff className="size-4" />
                            Offline — Cannot Submit
                          </>
                        ) : effectivePaymentStatus === "deposit" ? (
                          `Record Deposit · ${formatCurrency(effectivePaidPreview)}`
                        ) : (
                          `Complete Sale · ${formatCurrency(totalAmountPreview)}`
                        )}
                      </Button>
                      {submitBlocker && (
                        <p className="text-center text-[11px] font-medium text-muted-foreground">
                          {submitBlocker}
                        </p>
                      )}
                      <p className="text-center text-[10px] text-muted-foreground">
                        Final totals and promo quotas are verified by Postgres on submit.
                      </p>
                    </div>
                  </div>
                </Card>
              </aside>
            </div>
          )}
        </TabsContent>

        {/* OPEN DEPOSITS TAB */}
        <TabsContent value="deposits" className="mt-0">
          <OpenDepositsTab
            orders={orders}
            loading={loadingOrders}
            staffNameById={staffNameById}
            isOnline={isOnline}
            onPaymentRecorded={handleOrderDataChanged}
            onStartLinkedAddon={handleStartLinkedAddonFromOrder}
          />
        </TabsContent>

        {/* ORDERS HISTORY TAB */}
        <TabsContent value="history" className="mt-0">
          <OrdersHistoryTab
            orders={orders}
            loading={loadingOrders}
            staffNameById={staffNameById}
            isAdmin={isAdmin}
            isOnline={isOnline}
            onOrderVoided={handleOrderDataChanged}
            onStartLinkedAddon={handleStartLinkedAddonFromOrder}
          />
        </TabsContent>
      </Tabs>

      {/* Mobile Sticky Bottom Jump Bar */}
      {posTab === "checkout" && cartItemCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-border bg-card px-4 py-3 lg:hidden">
          <div className="tabular-nums">
            <p className="text-[11px] text-muted-foreground">
              {cartItemCount} {cartItemCount === 1 ? "item" : "items"}
            </p>
            <p className="text-base font-bold text-foreground">
              {formatCurrency(totalAmountPreview)}
            </p>
          </div>
          <Button
            type="button"
            onClick={scrollToSummary}
            className="min-h-11 rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-[#75171A]"
          >
            Review Order
          </Button>
        </div>
      )}

      <BackdropStatusDialog
        open={backdropStockDialogOpen}
        onOpenChange={setBackdropStockDialogOpen}
        backdrops={backdrops}
        isOnline={isOnline}
        onUpdated={handleBackdropStatusUpdated}
      />
    </div>
  );
}
