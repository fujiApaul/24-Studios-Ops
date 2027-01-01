import type { Database, Tables } from "@/lib/supabase";

export type PackageRow = Tables<"packages">;
export type AddonRow = Tables<"addons">;
export type BackdropRow = Tables<"backdrops">;
export type PromotionRow = Tables<"promotions">;
export type OrderRow = Tables<"orders">;
export type OrderItemRow = Tables<"order_items">;
export type OrderBackdropRow = Tables<"order_backdrops">;
export type OrderPromotionRow = Tables<"order_promotions">;
export type OrderPaymentRow = Tables<"order_payments">;
export type StudioSettingsRow = Tables<"studio_settings">;

export type ActivePromotion =
  Database["public"]["Functions"]["get_active_promotions"]["Returns"][number];

export type LinkablePosOrder =
  Database["public"]["Functions"]["get_linkable_pos_orders"]["Returns"][number];

export const PACKAGE_CATEGORIES = [
  { value: "solo_duo", label: "Solo to Duo" },
  { value: "group", label: "Group" },
  { value: "birthday", label: "Birthday" },
  { value: "seasonal", label: "Seasonal" },
] as const;

export type PackageCategory = (typeof PACKAGE_CATEGORIES)[number]["value"];

export const ADDON_CATEGORIES = [
  { value: "photo_session", label: "Photo Session" },
  { value: "pax", label: "Pax" },
  { value: "extra_prints", label: "Extra Prints" },
  { value: "others", label: "Others" },
] as const;

export type AddonCategory = (typeof ADDON_CATEGORIES)[number]["value"];

export const BACKDROP_TYPES = [
  { value: "solid", label: "Solid" },
  { value: "themed", label: "Themed" },
] as const;

export type BackdropType = (typeof BACKDROP_TYPES)[number]["value"];

export const BACKDROP_STATUSES = [
  { value: "available", label: "Available" },
  { value: "low", label: "Low Stock" },
  { value: "out", label: "Out of Stock" },
] as const;

export type BackdropStatus = (typeof BACKDROP_STATUSES)[number]["value"];

export const PROMO_TYPES = [
  { value: "percent_per_head", label: "Per-Head %" },
  { value: "percent_order", label: "Order %" },
  { value: "fixed_amount", label: "Fixed ₱" },
  { value: "freebie_voucher", label: "Freebie Voucher" },
] as const;

export type PromoType = (typeof PROMO_TYPES)[number]["value"];

export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "e_wallet", label: "GCash / E-Wallet" },
  { value: "bank", label: "Bank Transfer" },
  { value: "card", label: "Card" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

export const PAYMENT_STATUSES = [
  { value: "paid", label: "Paid" },
  { value: "deposit", label: "Deposit" },
  { value: "voided", label: "Voided" },
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]["value"];

export const BOOKING_TYPES = [
  { value: "walk_in", label: "Walk-in" },
  { value: "booking", label: "Confirmed Booking" },
] as const;

export type BookingType = (typeof BOOKING_TYPES)[number]["value"];

export const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export function getPackageCategoryLabel(category: string): string {
  return (
    PACKAGE_CATEGORIES.find((c) => c.value === category)?.label ?? category
  );
}

export function getAddonCategoryLabel(category: string): string {
  return ADDON_CATEGORIES.find((c) => c.value === category)?.label ?? category;
}

export function getBackdropTypeLabel(type: string): string {
  return BACKDROP_TYPES.find((t) => t.value === type)?.label ?? type;
}

export function getBackdropStatusLabel(status: string): string {
  return BACKDROP_STATUSES.find((s) => s.value === status)?.label ?? status;
}

export function getPromoTypeLabel(type: string): string {
  return PROMO_TYPES.find((p) => p.value === type)?.label ?? type;
}

export function getPaymentMethodLabel(method: string): string {
  return PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
}

export function getPaymentStatusLabel(status: string): string {
  return PAYMENT_STATUSES.find((s) => s.value === status)?.label ?? status;
}

export function getBookingTypeLabel(bookingType: string): string {
  return (
    BOOKING_TYPES.find((b) => b.value === bookingType)?.label ?? bookingType
  );
}

export interface OrderWithRelations extends OrderRow {
  order_items: OrderItemRow[];
  order_backdrops: (OrderBackdropRow & {
    backdrops: { hex_color: string; backdrop_type: string } | null;
  })[];
  order_promotions: (OrderPromotionRow & {
    promotions: { code: string | null } | null;
  })[];
  order_payments: OrderPaymentRow[];
}

export interface CreatePosOrderResponse {
  order_id: string;
  order_no: string;
  parent_order_id: string | null;
  subtotal_amount: number;
  discount_amount: number;
  total_amount: number;
  amount_paid: number;
  task_id: string | null;
  parent_task_updated: boolean;
}

export interface RecordOrderPaymentResponse {
  order_id: string;
  amount_paid: number;
  remaining_balance: number;
  payment_status: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function parseCreatePosOrderResponse(
  raw: unknown
): CreatePosOrderResponse | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.order_id !== "string" || typeof raw.order_no !== "string") {
    return null;
  }
  return {
    order_id: raw.order_id,
    order_no: raw.order_no,
    parent_order_id:
      typeof raw.parent_order_id === "string" ? raw.parent_order_id : null,
    subtotal_amount: toFiniteNumber(raw.subtotal_amount),
    discount_amount: toFiniteNumber(raw.discount_amount),
    total_amount: toFiniteNumber(raw.total_amount),
    amount_paid: toFiniteNumber(raw.amount_paid),
    task_id: typeof raw.task_id === "string" ? raw.task_id : null,
    parent_task_updated: raw.parent_task_updated === true,
  };
}

export function parseRecordOrderPaymentResponse(
  raw: unknown
): RecordOrderPaymentResponse | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.order_id !== "string" ||
    typeof raw.payment_status !== "string"
  ) {
    return null;
  }
  return {
    order_id: raw.order_id,
    amount_paid: toFiniteNumber(raw.amount_paid),
    remaining_balance: toFiniteNumber(raw.remaining_balance),
    payment_status: raw.payment_status,
  };
}

/**
 * Matches the SQL predicate inside create_pos_order:
 * v_addon_rec.category = 'photo_session' AND lower(v_addon_rec.name) LIKE '%backdrop%'
 */
export function isExtraBackdropAddon(addon: AddonRow): boolean {
  return (
    addon.category === "photo_session" &&
    addon.name.toLowerCase().includes("backdrop")
  );
}

/**
 * Matches the real "Additional Pax" add-on in the `pax` category.
 */
export function isAdditionalPaxAddon(addon: AddonRow): boolean {
  return (
    addon.category === "pax" && addon.name.toLowerCase().includes("pax")
  );
}

export interface BackdropRequirement {
  limitOverage: number;
  needsTypeUnlock: boolean;
  typeUnlockReason: string;
  extraBackdropsNeeded: number;
  remainingFreeSlots: number | null;
  unlimitedSolid: boolean;
}

/**
 * Computes required "Additional Backdrop Color" units matching `create_pos_order`
 * across all 3 modes: normal package, linked add-on order, and standalone add-on-only.
 */
export function computeExtraBackdropsNeeded(
  pkg: PackageRow | null,
  selectedBackdrops: BackdropRow[],
  linkedParent: LinkablePosOrder | null = null
): BackdropRequirement {
  // Mode 1: Normal package order
  if (pkg !== null) {
    const allowedIds = pkg.allowed_backdrop_ids;
    const hasRestrictedAllowed = Boolean(allowedIds && allowedIds.length > 0);
    const limitOverage =
      pkg.included_backdrops_limit !== null
        ? Math.max(0, selectedBackdrops.length - pkg.included_backdrops_limit)
        : 0;

    let needsTypeUnlock = false;
    let typeUnlockReason = "";

    for (const bd of selectedBackdrops) {
      if (hasRestrictedAllowed && allowedIds) {
        if (!allowedIds.includes(bd.id)) {
          needsTypeUnlock = true;
          typeUnlockReason = `"${bd.name}" is outside ${pkg.name}'s included backdrop(s).`;
          break;
        }
      } else if (bd.backdrop_type === "themed") {
        needsTypeUnlock = true;
        typeUnlockReason = `Themed backdrop "${bd.name}" requires the additional backdrop add-on.`;
        break;
      }
    }

    return {
      limitOverage,
      needsTypeUnlock,
      typeUnlockReason,
      extraBackdropsNeeded: Math.max(limitOverage, needsTypeUnlock ? 1 : 0),
      remainingFreeSlots: pkg.included_backdrops_limit,
      unlimitedSolid:
        pkg.included_backdrops_limit === null && !hasRestrictedAllowed,
    };
  }

  // Mode 2: Linked mid-shoot add-on order
  if (linkedParent !== null) {
    const hasParentPkg = linkedParent.package_id !== null;
    const allowedIds = linkedParent.allowed_backdrop_ids;
    const hasRestrictedAllowed = Boolean(allowedIds && allowedIds.length > 0);
    const isUnlimited =
      hasParentPkg && linkedParent.included_backdrops_limit === null;

    const remainingFreeSlots = isUnlimited
      ? null
      : hasParentPkg
        ? Math.max(
            0,
            (linkedParent.included_backdrops_limit ?? 0) +
              linkedParent.existing_extra_backdrop_qty -
              linkedParent.existing_backdrop_ids.length
          )
        : 0;

    const limitOverage =
      remainingFreeSlots !== null
        ? Math.max(0, selectedBackdrops.length - remainingFreeSlots)
        : 0;

    let needsTypeUnlock = false;
    let typeUnlockReason = "";

    for (const bd of selectedBackdrops) {
      if (hasParentPkg && hasRestrictedAllowed && allowedIds) {
        if (!allowedIds.includes(bd.id)) {
          needsTypeUnlock = true;
          typeUnlockReason = `"${bd.name}" is outside ${linkedParent.package_name ?? "parent package"}'s included backdrop(s).`;
          break;
        }
      } else if (bd.backdrop_type === "themed") {
        needsTypeUnlock = true;
        typeUnlockReason = `Themed backdrop "${bd.name}" requires the additional backdrop add-on.`;
        break;
      }
    }

    return {
      limitOverage,
      needsTypeUnlock,
      typeUnlockReason,
      extraBackdropsNeeded: Math.max(limitOverage, needsTypeUnlock ? 1 : 0),
      remainingFreeSlots,
      unlimitedSolid: isUnlimited && !hasRestrictedAllowed,
    };
  }

  // Mode 3: Standalone add-on-only order (zero free included backdrops)
  const limitOverage = selectedBackdrops.length;
  return {
    limitOverage,
    needsTypeUnlock: false,
    typeUnlockReason: "",
    extraBackdropsNeeded: limitOverage,
    remainingFreeSlots: 0,
    unlimitedSolid: false,
  };
}

export function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Client-side preview matching the exact server-side formula in create_pos_order.
 */
export function computeMonetaryPromoPreview(
  promo: ActivePromotion,
  pkgPrice: number,
  subtotal: number,
  totalPax: number,
  eligibleHeads: number
): number {
  if (promo.promo_type === "percent_per_head") {
    if (pkgPrice <= 0 || totalPax <= 0) return 0;
    const clampedHeads = Math.max(1, Math.min(Math.floor(eligibleHeads), totalPax));
    return roundMoney(
      pkgPrice * (clampedHeads / totalPax) * (promo.discount_value / 100)
    );
  }
  if (promo.promo_type === "percent_order") {
    if (subtotal <= 0) return 0;
    return roundMoney(subtotal * (promo.discount_value / 100));
  }
  if (promo.promo_type === "fixed_amount") {
    return roundMoney(Math.min(promo.discount_value, subtotal));
  }
  return 0;
}

export function formatPrintsSummary(pkg: PackageRow): string {
  const parts: string[] = [];
  if (pkg.included_strips > 0) {
    parts.push(
      `${pkg.included_strips} ${pkg.included_strips === 1 ? "strip" : "strips"}`
    );
  }
  if (pkg.included_polaroids > 0) {
    parts.push(
      `${pkg.included_polaroids} ${pkg.included_polaroids === 1 ? "polaroid" : "polaroids"}`
    );
  }
  if (pkg.included_postcards > 0) {
    parts.push(
      `${pkg.included_postcards} ${pkg.included_postcards === 1 ? "postcard" : "postcards"}`
    );
  }
  return parts.length > 0 ? parts.join(" · ") : "Digital copies only";
}

export function formatBackdropAllowance(pkg: PackageRow): string {
  const isRestricted =
    Array.isArray(pkg.allowed_backdrop_ids) &&
    pkg.allowed_backdrop_ids.length > 0;
  if (pkg.included_backdrops_limit === null) {
    return isRestricted ? "All themed allowed" : "All solid colors";
  }
  if (pkg.included_backdrops_limit === 1) {
    return isRestricted ? "1 themed backdrop" : "1 color";
  }
  return isRestricted
    ? `Up to ${pkg.included_backdrops_limit} themed`
    : `1–${pkg.included_backdrops_limit} colors`;
}

export function formatPaxRange(minPax: number, maxPax: number): string {
  if (minPax === maxPax) return `${minPax} pax`;
  return `${minPax}–${maxPax} pax`;
}

export function isPromoApplicableToPackage(
  promo: Pick<
    ActivePromotion,
    "applies_to_categories" | "applies_to_package_ids"
  >,
  pkg: PackageRow | null
): boolean {
  if (pkg && !pkg.allow_promotions) return false;
  const cats = promo.applies_to_categories;
  if (cats && cats.length > 0) {
    if (!pkg || !cats.includes(pkg.category)) return false;
  }
  const pkgIds = promo.applies_to_package_ids;
  if (pkgIds && pkgIds.length > 0) {
    if (!pkg || !pkgIds.includes(pkg.id)) return false;
  }
  return true;
}

export function isPromoExhausted(
  promo: Pick<ActivePromotion, "max_redemptions" | "redemptions_remaining">
): boolean {
  return (
    promo.max_redemptions !== null &&
    promo.redemptions_remaining !== null &&
    promo.redemptions_remaining <= 0
  );
}
