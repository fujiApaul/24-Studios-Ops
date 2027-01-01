import type { Json } from "@/lib/database.types";

export interface DashboardKpis {
  totalBookedSales: number;
  totalCollected: number;
  outstandingBalance: number;
  orderCount: number;
  linkedAddonOrderCount: number;
  aov: number;
  totalDiscounts: number;
  estimatedLaborCost: number;
  laborPctOfSales: number;
  voidedCount: number;
}

export interface DailyTrendPoint {
  date: string;
  booked: number;
  collected: number;
  orders: number;
  addonOrders: number;
}

export interface BookingSplitRow {
  bookingType: string;
  orders: number;
  revenue: number;
}

export interface TopPackageRow {
  name: string;
  category: string;
  qty: number;
  revenue: number;
}

export interface TopAddonRow {
  name: string;
  qty: number;
  revenue: number;
}

export interface BackdropStatRow {
  name: string;
  backdropType: string;
  hexColor: string;
  status: string;
  count: number;
}

export interface PromoStatRow {
  name: string;
  promoType: string;
  redemptions: number;
  lifetimeRedemptions: number;
  maxRedemptions: number | null;
  totalDiscount: number;
}

export interface PaymentSplitRow {
  method: string;
  collected: number;
  count: number;
}

export interface StaffStatRow {
  userId: string;
  fullName: string;
  scheduleColor: string | null;
  paidDays: number;
  completedDailyOpsTasks: number;
  completedShootTasks: number;
  avgTurnaroundMins: number | null;
}

export interface DashboardSummary {
  kpis: DashboardKpis;
  dailyTrend: DailyTrendPoint[];
  bookingSplit: BookingSplitRow[];
  topPackages: TopPackageRow[];
  topAddons: TopAddonRow[];
  backdropStats: BackdropStatRow[];
  promoStats: PromoStatRow[];
  paymentSplit: PaymentSplitRow[];
  staffStats: StaffStatRow[];
}

function isRecord(
  value: Json | undefined
): value is Record<string, Json | undefined> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNumber(value: Json | undefined, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toNullableNumber(value: Json | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toString(value: Json | undefined, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function toNullableString(value: Json | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function parseDashboardSummary(raw: Json): DashboardSummary {
  if (!isRecord(raw)) {
    throw new Error("Invalid dashboard summary payload returned from server.");
  }

  const kpisRaw = isRecord(raw.kpis) ? raw.kpis : {};
  const kpis: DashboardKpis = {
    totalBookedSales: toNumber(kpisRaw.total_booked_sales),
    totalCollected: toNumber(kpisRaw.total_collected),
    outstandingBalance: toNumber(kpisRaw.outstanding_balance),
    orderCount: Math.trunc(toNumber(kpisRaw.order_count)),
    linkedAddonOrderCount: Math.trunc(
      toNumber(kpisRaw.linked_addon_order_count)
    ),
    aov: toNumber(kpisRaw.aov),
    totalDiscounts: toNumber(kpisRaw.total_discounts),
    estimatedLaborCost: toNumber(kpisRaw.estimated_labor_cost),
    laborPctOfSales: toNumber(kpisRaw.labor_pct_of_sales),
    voidedCount: Math.trunc(toNumber(kpisRaw.voided_count)),
  };

  const dailyTrend: DailyTrendPoint[] = (
    Array.isArray(raw.daily_trend) ? raw.daily_trend : []
  )
    .filter(isRecord)
    .map((entry) => ({
      date: toString(entry.date),
      booked: toNumber(entry.booked),
      collected: toNumber(entry.collected),
      orders: Math.trunc(toNumber(entry.orders)),
      addonOrders: Math.trunc(toNumber(entry.addon_orders)),
    }));

  const bookingSplit: BookingSplitRow[] = (
    Array.isArray(raw.booking_split) ? raw.booking_split : []
  )
    .filter(isRecord)
    .map((entry) => ({
      bookingType: toString(entry.booking_type, "walk_in"),
      orders: Math.trunc(toNumber(entry.orders)),
      revenue: toNumber(entry.revenue),
    }));

  const topPackages: TopPackageRow[] = (
    Array.isArray(raw.top_packages) ? raw.top_packages : []
  )
    .filter(isRecord)
    .map((entry) => ({
      name: toString(entry.name, "Unknown Package"),
      category: toString(entry.category, "other"),
      qty: Math.trunc(toNumber(entry.qty)),
      revenue: toNumber(entry.revenue),
    }));

  const topAddons: TopAddonRow[] = (
    Array.isArray(raw.top_addons) ? raw.top_addons : []
  )
    .filter(isRecord)
    .map((entry) => ({
      name: toString(entry.name, "Unknown Add-on"),
      qty: Math.trunc(toNumber(entry.qty)),
      revenue: toNumber(entry.revenue),
    }));

  const backdropStats: BackdropStatRow[] = (
    Array.isArray(raw.backdrop_stats) ? raw.backdrop_stats : []
  )
    .filter(isRecord)
    .map((entry) => ({
      name: toString(entry.name, "Backdrop"),
      backdropType: toString(entry.backdrop_type, "solid"),
      hexColor: toString(entry.hex_color, "#CCCCCC"),
      status: toString(entry.status, "available"),
      count: Math.trunc(toNumber(entry.count)),
    }));

  const promoStats: PromoStatRow[] = (
    Array.isArray(raw.promo_stats) ? raw.promo_stats : []
  )
    .filter(isRecord)
    .map((entry) => {
      const redemptions = Math.trunc(toNumber(entry.redemptions));
      const maxRedRaw = toNullableNumber(entry.max_redemptions);
      return {
        name: toString(entry.name, "Promotion"),
        promoType: toString(entry.promo_type, "fixed_amount"),
        redemptions,
        lifetimeRedemptions: Math.trunc(
          toNumber(entry.lifetime_redemptions, redemptions)
        ),
        maxRedemptions: maxRedRaw !== null ? Math.trunc(maxRedRaw) : null,
        totalDiscount: toNumber(entry.total_discount),
      };
    });

  const paymentSplit: PaymentSplitRow[] = (
    Array.isArray(raw.payment_split) ? raw.payment_split : []
  )
    .filter(isRecord)
    .map((entry) => ({
      method: toString(entry.method, "cash"),
      collected: toNumber(entry.collected),
      count: Math.trunc(toNumber(entry.count)),
    }));

  const staffStats: StaffStatRow[] = (
    Array.isArray(raw.staff_stats) ? raw.staff_stats : []
  )
    .filter(isRecord)
    .map((entry) => ({
      userId: toString(entry.user_id),
      fullName: toString(entry.full_name, "Unknown Staff"),
      scheduleColor: toNullableString(entry.schedule_color),
      paidDays: toNumber(entry.paid_days),
      completedDailyOpsTasks: Math.trunc(
        toNumber(entry.completed_daily_ops_tasks)
      ),
      completedShootTasks: Math.trunc(toNumber(entry.completed_shoot_tasks)),
      avgTurnaroundMins: toNullableNumber(entry.avg_turnaround_mins),
    }));

  return {
    kpis,
    dailyTrend,
    bookingSplit,
    topPackages,
    topAddons,
    backdropStats,
    promoStats,
    paymentSplit,
    staffStats,
  };
}

export function getPaymentMethodDisplayLabel(method: string): string {
  switch (method) {
    case "e_wallet":
      return "GCash / E-Wallet";
    case "bank":
      return "Bank Transfer";
    case "cash":
      return "Cash";
    case "card":
      return "Card";
    default:
      return method.replace(/_/g, " ");
  }
}

export function getBookingTypeDisplayLabel(bookingType: string): string {
  return bookingType === "booking" ? "Confirmed Booking" : "Walk-in";
}

export function getPackageCategoryLabel(category: string): string {
  switch (category) {
    case "solo_duo":
      return "Solo to Duo";
    case "group":
      return "Group";
    case "birthday":
      return "Birthday";
    case "seasonal":
      return "Seasonal";
    default:
      return "Package";
  }
}

export function getPromoTypeLabel(promoType: string): string {
  switch (promoType) {
    case "percent_per_head":
      return "Per-Head %";
    case "percent_order":
      return "Order %";
    case "fixed_amount":
      return "Fixed ₱";
    case "freebie_voucher":
      return "Freebie";
    default:
      return promoType.replace(/_/g, " ");
  }
}

export function formatDashboardRpcError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.trim().length > 0
  ) {
    return error.message;
  }
  return "Unable to load studio dashboard metrics. Please try again.";
}
