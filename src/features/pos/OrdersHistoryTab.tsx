import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Ban,
  CornerDownRight,
  Download,
  Eye,
  Gift,
  Loader2,
  Plus,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  getBookingTypeLabel,
  getPaymentMethodLabel,
  getPaymentStatusLabel,
  roundMoney,
  type OrderItemRow,
  type OrderWithRelations,
} from "@/features/pos/types";
import {
  exportToCsv,
  formatCurrency,
  formatStudioDate,
  formatStudioDateTime,
  getStudioToday,
} from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface OrdersHistoryTabProps {
  orders: OrderWithRelations[];
  loading: boolean;
  staffNameById: Map<string, string>;
  isAdmin: boolean;
  isOnline: boolean;
  onOrderVoided: () => Promise<void>;
  onStartLinkedAddon: (order: OrderWithRelations) => void;
}

function formatCompactPaymentMethod(method: string): string {
  switch (method) {
    case "e_wallet":
      return "GCash";
    case "bank":
      return "Bank";
    case "cash":
      return "Cash";
    case "card":
      return "Card";
    default:
      return getPaymentMethodLabel(method);
  }
}

function formatCompactOrderItems(items: OrderItemRow[]): string {
  const pkg = items.find((i) => i.item_type === "package");
  const addons = items.filter((i) => i.item_type !== "package");
  if (pkg) {
    if (addons.length === 0) return pkg.item_name_snapshot;
    return `${pkg.item_name_snapshot} + ${addons.length} ${addons.length === 1 ? "add-on" : "add-ons"}`;
  }
  return items
    .map((item) =>
      item.quantity > 1
        ? `${item.quantity}× ${item.item_name_snapshot}`
        : item.item_name_snapshot
    )
    .join(", ");
}

function PaymentStatusBadge({ status }: { status: string }) {
  if (status === "paid") {
    return (
      <Badge
        variant="outline"
        className="rounded-md border-status-success-border bg-status-success-subtle px-2 py-0.5 text-[10px] font-semibold text-status-success uppercase"
      >
        Paid
      </Badge>
    );
  }
  if (status === "deposit") {
    return (
      <Badge
        variant="outline"
        className="rounded-md border-status-warning-border bg-status-warning-subtle px-2 py-0.5 text-[10px] font-semibold text-status-warning uppercase"
      >
        Deposit
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="rounded-md border-status-danger-border bg-status-danger-subtle px-2 py-0.5 text-[10px] font-semibold text-status-danger uppercase"
    >
      Voided
    </Badge>
  );
}

export function OrdersHistoryTab({
  orders,
  loading,
  staffNameById,
  isAdmin,
  isOnline,
  onOrderVoided,
  onStartLinkedAddon,
}: OrdersHistoryTabProps) {
  const studioToday = getStudioToday();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [bookingFilter, setBookingFilter] = useState<string>("all");

  const [detailOrder, setDetailOrder] = useState<OrderWithRelations | null>(
    null
  );
  const [voidTarget, setVoidTarget] = useState<OrderWithRelations | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const voidInFlightRef = useRef(false);

  const orderById = useMemo(
    () => new Map(orders.map((order) => [order.id, order])),
    [orders]
  );

  const linkedChildrenByParentId = useMemo(() => {
    const map = new Map<string, OrderWithRelations[]>();
    for (const order of orders) {
      if (!order.parent_order_id || order.payment_status === "voided") continue;
      const existing = map.get(order.parent_order_id) ?? [];
      existing.push(order);
      map.set(order.parent_order_id, existing);
    }
    return map;
  }, [orders]);

  const getMergedBackdrops = (order: OrderWithRelations) => {
    const seen = new Set<string>();
    const merged: { id: string; name: string; hexColor: string }[] = [];
    const appendFrom = (source: OrderWithRelations) => {
      for (const bd of source.order_backdrops) {
        if (seen.has(bd.backdrop_id)) continue;
        seen.add(bd.backdrop_id);
        merged.push({
          id: bd.backdrop_id,
          name: bd.backdrop_name_snapshot,
          hexColor: bd.backdrops?.hex_color ?? "#E5E5E3",
        });
      }
    };
    appendFrom(order);
    const children = linkedChildrenByParentId.get(order.id) ?? [];
    for (const child of children) {
      appendFrom(child);
    }
    return merged;
  };

  const canAddLinkedAddon = (order: OrderWithRelations): boolean => {
    if (order.parent_order_id !== null || order.payment_status === "voided") {
      return false;
    }
    return (
      order.work_date === studioToday || order.payment_status === "deposit"
    );
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== "all" && order.payment_status !== statusFilter) {
        return false;
      }
      if (bookingFilter !== "all" && order.booking_type !== bookingFilter) {
        return false;
      }
      if (!q) return true;
      const inItems = order.order_items.some((item) =>
        item.item_name_snapshot.toLowerCase().includes(q)
      );
      const inPromos = order.order_promotions.some(
        (promo) =>
          promo.promo_name_snapshot.toLowerCase().includes(q) ||
          (promo.freebie_snapshot ?? "").toLowerCase().includes(q)
      );
      return (
        order.order_no.toLowerCase().includes(q) ||
        order.customer_name.toLowerCase().includes(q) ||
        inItems ||
        inPromos
      );
    });
  }, [orders, search, statusFilter, bookingFilter]);

  const handleExportCsv = () => {
    const headers = [
      "Order No",
      "Work Date",
      "Session At",
      "Customer",
      "Booking Type",
      "Pax",
      "Items",
      "Backdrops",
      "Promotions",
      "Subtotal",
      "Discount",
      "Total",
      "Amount Paid",
      "Remaining Balance",
      "Status",
      "Initial Method",
      "Recorded By",
      "Void Reason",
    ];

    const rows = filteredOrders.map((order) => [
      order.order_no,
      order.work_date,
      formatStudioDateTime(order.session_at),
      order.customer_name,
      getBookingTypeLabel(order.booking_type),
      order.total_pax,
      order.order_items
        .map((i) => `${i.quantity}x ${i.item_name_snapshot}`)
        .join("; "),
      order.order_backdrops.map((b) => b.backdrop_name_snapshot).join("; "),
      order.order_promotions
        .map((p) => p.freebie_snapshot ?? p.promo_name_snapshot)
        .join("; "),
      order.subtotal_amount,
      order.discount_amount,
      order.total_amount,
      order.amount_paid,
      order.payment_status === "voided"
        ? 0
        : Math.max(0, roundMoney(order.total_amount - order.amount_paid)),
      getPaymentStatusLabel(order.payment_status),
      getPaymentMethodLabel(order.payment_method),
      staffNameById.get(order.created_by) ?? "",
      order.void_reason ?? "",
    ]);

    exportToCsv(`24-studios-orders-${getStudioToday()}.csv`, headers, rows);
    toast.success(`Exported ${filteredOrders.length} orders to CSV.`);
  };

  const openVoidDialog = (order: OrderWithRelations) => {
    setVoidTarget(order);
    setVoidReason("");
    setVoidError(null);
  };

  const handleVoidSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!voidTarget || voidInFlightRef.current) return;
    setVoidError(null);

    if (!isOnline) {
      setVoidError("You are offline. Reconnect before voiding an order.");
      return;
    }

    const trimmedReason = voidReason.trim();
    if (!trimmedReason) {
      setVoidError("A void reason is required.");
      return;
    }

    voidInFlightRef.current = true;
    setVoiding(true);
    try {
      const { error: rpcError } = await supabase.rpc("void_order", {
        p_order_id: voidTarget.id,
        p_void_reason: trimmedReason,
      });

      if (rpcError) {
        setVoidError(rpcError.message);
        toast.error(`Void failed: ${rpcError.message}`);
        return;
      }

      toast.success(
        `Voided ${voidTarget.order_no}. Promo/freebie redemption slots restored.`
      );
      setVoidTarget(null);
      if (detailOrder?.id === voidTarget.id) {
        setDetailOrder(null);
      }
      await onOrderVoided();
    } finally {
      voidInFlightRef.current = false;
      setVoiding(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, customer, item..."
            className="h-10 rounded-md bg-card pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-10 w-36 rounded-md bg-card text-xs">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="deposit">Deposit</SelectItem>
              <SelectItem value="voided">Voided</SelectItem>
            </SelectContent>
          </Select>

          <Select value={bookingFilter} onValueChange={setBookingFilter}>
            <SelectTrigger className="h-10 w-40 rounded-md bg-card text-xs">
              <SelectValue placeholder="All types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="walk_in">Walk-in</SelectItem>
              <SelectItem value="booking">Confirmed Booking</SelectItem>
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant="outline"
            onClick={handleExportCsv}
            disabled={filteredOrders.length === 0}
            className="min-h-10 rounded-md border-border bg-card text-xs"
          >
            <Download className="size-3.5" strokeWidth={1.75} />
            CSV
          </Button>
        </div>
      </div>

      {loading ? (
        <Card className="flex items-center justify-center rounded-md border border-border bg-card py-14 shadow-none ring-0">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </Card>
      ) : filteredOrders.length === 0 ? (
        <Card className="rounded-md border border-border bg-card px-6 py-12 text-center shadow-none ring-0">
          <p className="text-sm font-medium text-foreground">
            No orders found.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try adjusting your search or filter criteria.
          </p>
        </Card>
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden overflow-hidden rounded-md border border-border bg-card py-0 shadow-none ring-0 lg:block">
            <Table>
              <TableHeader className="bg-secondary/60">
                <TableRow className="border-border hover:bg-transparent">
                  <TableHead className="px-4 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Order
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Customer & Booking
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Items & Backdrops
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Payments
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Total
                  </TableHead>
                  <TableHead className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Status
                  </TableHead>
                  <TableHead className="px-4 py-2.5 text-right text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredOrders.map((order) => {
                  const isVoided = order.payment_status === "voided";
                  const parentOrder = order.parent_order_id
                    ? (orderById.get(order.parent_order_id) ?? null)
                    : null;
                  const linkedChildren =
                    linkedChildrenByParentId.get(order.id) ?? [];
                  const mergedBackdrops = getMergedBackdrops(order);
                  const sortedPayments = [...order.order_payments].sort(
                    (a, b) =>
                      new Date(a.paid_at).getTime() -
                      new Date(b.paid_at).getTime()
                  );
                  return (
                    <TableRow
                      key={order.id}
                      className={cn(
                        "border-border hover:bg-secondary/30",
                        isVoided && "opacity-65"
                      )}
                    >
                      <TableCell className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-foreground tabular-nums">
                          {order.order_no}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatStudioDate(order.work_date)}
                        </p>
                        {order.parent_order_id && (
                          <button
                            type="button"
                            onClick={() => {
                              if (parentOrder) setDetailOrder(parentOrder);
                            }}
                            className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                          >
                            <CornerDownRight className="size-3 shrink-0" strokeWidth={1.75} />
                            <span>
                              Add-on for{" "}
                              <span className="font-mono tabular-nums">
                                {parentOrder?.order_no ?? "parent order"}
                              </span>
                            </span>
                          </button>
                        )}
                        {linkedChildren.length > 0 && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                            +{linkedChildren.length} linked{" "}
                            {linkedChildren.length === 1 ? "add-on" : "add-ons"}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        <p className="font-medium text-foreground">
                          {order.customer_name}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {getBookingTypeLabel(order.booking_type)} ·{" "}
                          {order.total_pax} pax
                        </p>
                      </TableCell>
                      <TableCell className="max-w-[260px] px-3 py-3 whitespace-normal">
                        <p
                          title={order.order_items
                            .map((item) =>
                              item.quantity > 1
                                ? `${item.quantity}× ${item.item_name_snapshot}`
                                : item.item_name_snapshot
                            )
                            .join(", ")}
                          className="line-clamp-1 text-xs font-medium text-foreground"
                        >
                          {formatCompactOrderItems(order.order_items)}
                        </p>
                        {(mergedBackdrops.length > 0 ||
                          order.order_promotions.some(
                            (pr) => pr.freebie_snapshot
                          )) && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
                            {mergedBackdrops.length > 0 && (
                              <span
                                title={mergedBackdrops
                                  .map((bd) => bd.name)
                                  .join(", ")}
                                className="inline-flex items-center gap-1"
                              >
                                {mergedBackdrops.slice(0, 5).map((bd) => (
                                  <span
                                    key={bd.id}
                                    className="size-2.5 shrink-0 rounded-full ring-1 ring-black/15"
                                    style={{
                                      backgroundColor: bd.hexColor,
                                    }}
                                  />
                                ))}
                                {mergedBackdrops.length > 5 && (
                                  <span className="rounded bg-secondary px-1 text-[10px] font-medium text-muted-foreground tabular-nums">
                                    +{mergedBackdrops.length - 5}
                                  </span>
                                )}
                              </span>
                            )}
                            {order.order_promotions
                              .filter((pr) => pr.freebie_snapshot)
                              .map((pr) => (
                                <span
                                  key={pr.id}
                                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
                                >
                                  <Gift
                                    className="size-3 shrink-0"
                                    strokeWidth={1.75}
                                  />
                                  <span className="truncate">
                                    {pr.freebie_snapshot}
                                  </span>
                                </span>
                              ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        {sortedPayments.length === 0 ? (
                          <span className="text-xs text-muted-foreground">
                            No payment yet
                          </span>
                        ) : (
                          <div className="space-y-0.5 text-[11px] tabular-nums">
                            {sortedPayments.map((p) => {
                              const isSplit =
                                sortedPayments.length > 1 ||
                                order.payment_status === "deposit";
                              const kindLabel =
                                p.payment_kind === "initial"
                                  ? "Deposit"
                                  : "Balance";
                              return (
                                <p
                                  key={p.id}
                                  className="whitespace-nowrap text-foreground"
                                >
                                  {formatCurrency(p.amount)}{" "}
                                  <span className="text-muted-foreground">
                                    ·{" "}
                                    {formatCompactPaymentMethod(
                                      p.payment_method
                                    )}
                                    {isSplit ? ` (${kindLabel})` : ""}
                                  </span>
                                </p>
                              );
                            })}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-right tabular-nums">
                        <p
                          className={cn(
                            "text-sm font-semibold text-foreground",
                            isVoided && "line-through"
                          )}
                        >
                          {formatCurrency(order.total_amount)}
                        </p>
                        {order.discount_amount > 0 && (() => {
                          const monetaryPromo = order.order_promotions.find(
                            (pr) =>
                              pr.promo_type_snapshot !== "freebie_voucher" &&
                              pr.discount_applied > 0
                          );
                          const shortLabel =
                            monetaryPromo?.promotions?.code?.trim() ||
                            "Discount";
                          return (
                            <p className="text-[11px] text-brand whitespace-nowrap">
                              {shortLabel} · −
                              {formatCurrency(order.discount_amount)}
                            </p>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        <PaymentStatusBadge status={order.payment_status} />
                      </TableCell>
                      <TableCell className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canAddLinkedAddon(order) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onStartLinkedAddon(order)}
                              disabled={!isOnline}
                              className="min-h-9 rounded-md border-border text-xs"
                            >
                              <Plus className="size-3.5" strokeWidth={1.75} />
                              Add-on
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setDetailOrder(order)}
                            className="min-h-9 rounded-md border-border"
                          >
                            <Eye className="size-3.5" strokeWidth={1.75} />
                            View
                          </Button>
                          {isAdmin && !isVoided && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openVoidDialog(order)}
                              disabled={!isOnline}
                              className="min-h-9 rounded-md border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Ban className="size-3.5" strokeWidth={1.75} />
                              Void
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>

          {/* Mobile/tablet stacked cards */}
          <div className="space-y-3 lg:hidden">
            {filteredOrders.map((order) => {
              const isVoided = order.payment_status === "voided";
              const parentOrder = order.parent_order_id
                ? (orderById.get(order.parent_order_id) ?? null)
                : null;
              const linkedChildren =
                linkedChildrenByParentId.get(order.id) ?? [];
              return (
                <Card
                  key={order.id}
                  className={cn(
                    "rounded-md border border-border bg-card p-4 shadow-none ring-0",
                    isVoided && "opacity-70"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold tabular-nums">
                          {order.order_no}
                        </span>
                        <PaymentStatusBadge status={order.payment_status} />
                      </div>
                      {order.parent_order_id && (
                        <button
                          type="button"
                          onClick={() => {
                            if (parentOrder) setDetailOrder(parentOrder);
                          }}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                        >
                          <CornerDownRight className="size-3 shrink-0" strokeWidth={1.75} />
                          <span>
                            Add-on for{" "}
                            <span className="font-mono tabular-nums">
                              {parentOrder?.order_no ?? "parent order"}
                            </span>
                          </span>
                        </button>
                      )}
                      <p className="mt-1 font-semibold text-foreground">
                        {order.customer_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {getBookingTypeLabel(order.booking_type)} ·{" "}
                        {order.total_pax} pax ·{" "}
                        {formatStudioDate(order.work_date)}
                        {linkedChildren.length > 0 &&
                          ` · +${linkedChildren.length} linked ${linkedChildren.length === 1 ? "add-on" : "add-ons"}`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p
                        className={cn(
                          "text-sm font-semibold text-foreground",
                          isVoided && "line-through"
                        )}
                      >
                        {formatCurrency(order.total_amount)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Paid {formatCurrency(order.amount_paid)}
                      </p>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-foreground">
                    {order.order_items
                      .map((item) =>
                        item.quantity > 1
                          ? `${item.quantity}× ${item.item_name_snapshot}`
                          : item.item_name_snapshot
                      )
                      .join(", ")}
                  </p>
                  {order.order_payments.length > 0 && (
                    <div className="mt-2 space-y-0.5 rounded-md bg-background/70 px-2.5 py-1.5 text-[11px] tabular-nums">
                      {order.order_payments.map((p) => (
                        <div key={p.id} className="flex justify-between gap-2">
                          <span className="text-muted-foreground">
                            {p.payment_kind === "initial" ? "Initial" : "Balance"}{" "}
                            · {getPaymentMethodLabel(p.payment_method)}
                          </span>
                          <span className="font-medium text-foreground">
                            {formatCurrency(p.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    {canAddLinkedAddon(order) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onStartLinkedAddon(order)}
                        disabled={!isOnline}
                        className="min-h-10 rounded-md border-border text-xs"
                      >
                        <Plus className="size-3.5" />
                        Add-on
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDetailOrder(order)}
                      className="min-h-10 flex-1 rounded-md"
                    >
                      <Eye className="size-3.5" />
                      Details
                    </Button>
                    {isAdmin && !isVoided && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openVoidDialog(order)}
                        disabled={!isOnline}
                        className="min-h-10 rounded-md border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Ban className="size-3.5" />
                        Void
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* Order Detail Dialog */}
      <Dialog
        open={detailOrder !== null}
        onOpenChange={(open) => {
          if (!open) setDetailOrder(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-md border border-border bg-card p-5 shadow-xs sm:max-w-xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="font-mono text-base font-semibold tabular-nums">
                {detailOrder?.order_no}
              </DialogTitle>
              {detailOrder && (
                <PaymentStatusBadge status={detailOrder.payment_status} />
              )}
            </div>
            {detailOrder && (
              <DialogDescription>
                {detailOrder.customer_name} ·{" "}
                {getBookingTypeLabel(detailOrder.booking_type)} ·{" "}
                {detailOrder.total_pax} pax
              </DialogDescription>
            )}
          </DialogHeader>

          {detailOrder && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-background/60 p-3 text-xs">
                <div>
                  <p className="text-muted-foreground">Order Date</p>
                  <p className="font-medium text-foreground">
                    {formatStudioDate(detailOrder.work_date)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Session Time</p>
                  <p className="font-medium text-foreground">
                    {formatStudioDateTime(detailOrder.session_at)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Recorded By</p>
                  <p className="font-medium text-foreground">
                    {staffNameById.get(detailOrder.created_by) ?? "Staff"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">ID Verification</p>
                  <p className="font-medium text-foreground">
                    {detailOrder.id_verified
                      ? `Verified (${detailOrder.eligible_heads} eligible)`
                      : "Not required / N/A"}
                  </p>
                </div>
              </div>

              {detailOrder.payment_status === "voided" && (
                <div className="rounded-md border border-status-danger-border bg-status-danger-subtle p-3 text-xs text-status-danger">
                  <p className="font-semibold">Voided Order</p>
                  <p className="mt-0.5">Reason: {detailOrder.void_reason}</p>
                  {detailOrder.voided_at && (
                    <p className="mt-0.5 opacity-80">
                      Voided by{" "}
                      {detailOrder.voided_by
                        ? (staffNameById.get(detailOrder.voided_by) ?? "Admin")
                        : "Admin"}{" "}
                      on {formatStudioDateTime(detailOrder.voided_at)}
                    </p>
                  )}
                </div>
              )}

              {/* Line Items */}
              <div className="space-y-1.5">
                <p className="section-kicker">Line Items</p>
                <div className="divide-y divide-border rounded-md border border-border">
                  {detailOrder.order_items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs tabular-nums"
                    >
                      <div>
                        <p className="font-medium text-foreground">
                          {item.item_name_snapshot}
                        </p>
                        <p className="text-muted-foreground">
                          {item.quantity} ×{" "}
                          {formatCurrency(item.unit_price_snapshot)}
                        </p>
                      </div>
                      <span className="font-semibold text-foreground">
                        {formatCurrency(item.line_total)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Backdrops (merged with non-voided linked add-on orders) */}
              {(() => {
                const detailBackdrops = getMergedBackdrops(detailOrder);
                if (detailBackdrops.length === 0) return null;
                return (
                  <div className="space-y-1.5">
                    <p className="section-kicker">Backdrops</p>
                    <div className="flex flex-wrap gap-1.5">
                      {detailBackdrops.map((bd) => (
                        <span
                          key={bd.id}
                          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium"
                        >
                          <span
                            className="size-3 rounded-full ring-1 ring-black/15"
                            style={{ backgroundColor: bd.hexColor }}
                          />
                          {bd.name}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Promotions */}
              {detailOrder.order_promotions.length > 0 && (
                <div className="space-y-1.5">
                  <p className="section-kicker">Promotions & Freebies</p>
                  <div className="space-y-1">
                    {detailOrder.order_promotions.map((promo) => (
                      <div
                        key={promo.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-brand-border bg-brand-subtle px-3 py-1.5 text-xs"
                      >
                        <span className="font-medium text-brand">
                          {promo.promo_name_snapshot}
                        </span>
                        <span className="font-semibold text-brand tabular-nums">
                          {promo.freebie_snapshot
                            ? promo.freebie_snapshot
                            : `−${formatCurrency(promo.discount_applied)}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Linked Add-On Reference / Children */}
              {detailOrder.parent_order_id && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <CornerDownRight className="size-3.5 shrink-0" />
                    Linked add-on for{" "}
                    <strong className="font-mono text-foreground tabular-nums">
                      {orderById.get(detailOrder.parent_order_id)?.order_no ??
                        "parent order"}
                    </strong>
                  </span>
                  {orderById.get(detailOrder.parent_order_id) && (
                    <button
                      type="button"
                      onClick={() => {
                        const parent = orderById.get(
                          detailOrder.parent_order_id ?? ""
                        );
                        if (parent) setDetailOrder(parent);
                      }}
                      className="font-medium text-brand hover:underline"
                    >
                      View parent
                    </button>
                  )}
                </div>
              )}

              {(linkedChildrenByParentId.get(detailOrder.id) ?? []).length >
                0 && (
                <div className="space-y-1.5">
                  <p className="section-kicker">
                    Linked Add-on Orders (
                    {(linkedChildrenByParentId.get(detailOrder.id) ?? []).length}
                    )
                  </p>
                  <div className="divide-y divide-border rounded-md border border-border">
                    {(linkedChildrenByParentId.get(detailOrder.id) ?? []).map(
                      (child) => (
                        <div
                          key={child.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs tabular-nums"
                        >
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(child)}
                              className="font-mono font-semibold text-foreground hover:text-brand hover:underline"
                            >
                              {child.order_no}
                            </button>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {child.order_items
                                .map((i) =>
                                  i.quantity > 1
                                    ? `${i.quantity}× ${i.item_name_snapshot}`
                                    : i.item_name_snapshot
                                )
                                .join(", ")}
                            </p>
                            {child.order_backdrops.length > 0 && (
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {child.order_backdrops.map((bd) => (
                                  <span
                                    key={bd.id}
                                    className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"
                                  >
                                    <span
                                      className="size-2 shrink-0 rounded-full ring-1 ring-black/15"
                                      style={{
                                        backgroundColor:
                                          bd.backdrops?.hex_color ?? "#E5E5E3",
                                      }}
                                    />
                                    {bd.backdrop_name_snapshot}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <span className="shrink-0 font-semibold text-foreground">
                            {formatCurrency(child.total_amount)}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* Notes */}
              {(detailOrder.voucher_notes || detailOrder.notes) && (
                <div className="space-y-1 rounded-md border border-border bg-background/60 p-3 text-xs">
                  {detailOrder.voucher_notes && (
                    <p>
                      <span className="font-semibold text-foreground">
                        Voucher Note:{" "}
                      </span>
                      <span className="text-muted-foreground">
                        {detailOrder.voucher_notes}
                      </span>
                    </p>
                  )}
                  {detailOrder.notes && (
                    <p>
                      <span className="font-semibold text-foreground">
                        Notes:{" "}
                      </span>
                      <span className="text-muted-foreground">
                        {detailOrder.notes}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {/* Totals */}
              <div className="space-y-1 border-t border-border pt-3 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>{formatCurrency(detailOrder.subtotal_amount)}</span>
                </div>
                {detailOrder.discount_amount > 0 && (
                  <div className="flex justify-between text-brand">
                    <span>Total Discount</span>
                    <span>−{formatCurrency(detailOrder.discount_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1 text-sm font-semibold text-foreground">
                  <span>Total</span>
                  <span>{formatCurrency(detailOrder.total_amount)}</span>
                </div>
                <div className="flex justify-between text-status-success">
                  <span>Total Paid</span>
                  <span>{formatCurrency(detailOrder.amount_paid)}</span>
                </div>
              </div>

              {/* Payment Ledger Rows */}
              <div className="space-y-1.5">
                <p className="section-kicker">
                  Payment Ledger ({detailOrder.order_payments.length})
                </p>
                {detailOrder.order_payments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No payment rows recorded.
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-md border border-border">
                    <Table>
                      <TableHeader className="bg-secondary/60">
                        <TableRow className="border-border hover:bg-transparent">
                          <TableHead className="h-8 px-3 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Date
                          </TableHead>
                          <TableHead className="h-8 px-2 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Kind / Method
                          </TableHead>
                          <TableHead className="h-8 px-2 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            By
                          </TableHead>
                          <TableHead className="h-8 px-3 text-right text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Amount
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {[...detailOrder.order_payments]
                          .sort(
                            (a, b) =>
                              new Date(a.paid_at).getTime() -
                              new Date(b.paid_at).getTime()
                          )
                          .map((p) => (
                            <TableRow key={p.id} className="border-border">
                              <TableCell className="px-3 py-2 text-xs tabular-nums">
                                {formatStudioDate(p.work_date)}
                              </TableCell>
                              <TableCell className="px-2 py-2 text-xs">
                                <span className="capitalize">
                                  {p.payment_kind}
                                </span>{" "}
                                · {getPaymentMethodLabel(p.payment_method)}
                                {p.notes && (
                                  <span className="block text-[10px] text-muted-foreground">
                                    {p.notes}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="px-2 py-2 text-xs text-muted-foreground">
                                {staffNameById.get(p.recorded_by) ?? "Staff"}
                              </TableCell>
                              <TableCell className="px-3 py-2 text-right text-xs font-semibold tabular-nums">
                                {formatCurrency(p.amount)}
                              </TableCell>
                            </TableRow>
                          ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="-mx-5 -mb-5 rounded-b-md border-border bg-secondary/50 px-5 py-3">
            {detailOrder &&
              isAdmin &&
              detailOrder.payment_status !== "voided" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openVoidDialog(detailOrder)}
                  disabled={!isOnline}
                  className="min-h-10 rounded-md border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
                >
                  <Ban className="size-4" />
                  Void Order
                </Button>
              )}
            <Button
              type="button"
              variant="outline"
              onClick={() => setDetailOrder(null)}
              className="min-h-10 rounded-md"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Admin-Only Void Confirmation Dialog */}
      <Dialog
        open={voidTarget !== null}
        onOpenChange={(open) => {
          if (!open) setVoidTarget(null);
        }}
      >
        <DialogContent className="rounded-md border border-border bg-card p-5 shadow-xs sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-status-danger">
              <AlertTriangle className="size-5" />
              Void Order {voidTarget?.order_no}
            </DialogTitle>
            <DialogDescription>
              This marks the order voided, archives any unfinished shoot card on the Kanban board, and restores capped promo/freebie redemption slots.
            </DialogDescription>
          </DialogHeader>

          {voidTarget && (
            <form onSubmit={handleVoidSubmit} className="space-y-4">
              {voidError && (
                <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
                  {voidError}
                </div>
              )}

              <div className="rounded-md border border-border bg-background/70 px-3 py-2.5 text-xs tabular-nums">
                <p className="font-semibold text-foreground">
                  {voidTarget.customer_name}
                </p>
                <p className="text-muted-foreground">
                  Total {formatCurrency(voidTarget.total_amount)} · Paid{" "}
                  {formatCurrency(voidTarget.amount_paid)}
                </p>
              </div>

              {(linkedChildrenByParentId.get(voidTarget.id) ?? []).length >
                0 && (
                <div className="rounded-md border border-status-warning-border bg-status-warning-subtle px-3 py-2.5 text-xs text-status-warning">
                  <p className="font-semibold">
                    {(linkedChildrenByParentId.get(voidTarget.id) ?? []).length}{" "}
                    linked add-on{" "}
                    {(linkedChildrenByParentId.get(voidTarget.id) ?? [])
                      .length === 1
                      ? "order"
                      : "orders"}{" "}
                    exist
                  </p>
                  <p className="mt-0.5 opacity-90">
                    Child add-on orders are separate transactions and will remain active unless voided individually.
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="void-reason">
                  Void Reason <span className="text-status-danger">*</span>
                </Label>
                <Textarea
                  id="void-reason"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="e.g. Duplicate entry, customer cancelled booking..."
                  className="min-h-24"
                  required
                />
              </div>

              <DialogFooter className="-mx-5 -mb-5 rounded-b-md border-border bg-secondary/50 px-5 py-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setVoidTarget(null)}
                  disabled={voiding}
                  className="min-h-10 rounded-md"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={voiding || !isOnline || !voidReason.trim()}
                  className="min-h-10 rounded-md"
                >
                  {voiding && <Loader2 className="size-4 animate-spin" />}
                  Confirm Void
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
