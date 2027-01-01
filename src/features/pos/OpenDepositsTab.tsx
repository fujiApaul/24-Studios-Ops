import { useMemo, useState, type FormEvent } from "react";
import { CalendarClock, Loader2, Plus, Wallet, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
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
  PAYMENT_METHODS,
  getPaymentMethodLabel,
  parseRecordOrderPaymentResponse,
  roundMoney,
  type OrderWithRelations,
  type PaymentMethod,
} from "@/features/pos/types";
import { formatCurrency, formatStudioDate, formatStudioDateTime } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface OpenDepositsTabProps {
  orders: OrderWithRelations[];
  loading: boolean;
  staffNameById: Map<string, string>;
  isOnline: boolean;
  onPaymentRecorded: () => Promise<void>;
  onStartLinkedAddon: (order: OrderWithRelations) => void;
}

export function OpenDepositsTab({
  orders,
  loading,
  staffNameById,
  isOnline,
  onPaymentRecorded,
  onStartLinkedAddon,
}: OpenDepositsTabProps) {
  const [selectedOrder, setSelectedOrder] =
    useState<OrderWithRelations | null>(null);
  const [amountInput, setAmountInput] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmSettleOpen, setConfirmSettleOpen] = useState(false);

  const openDeposits = useMemo(() => {
    return orders
      .filter((order) => order.payment_status === "deposit")
      .sort(
        (a, b) =>
          new Date(a.session_at).getTime() - new Date(b.session_at).getTime()
      );
  }, [orders]);

  const totalRemaining = useMemo(() => {
    return openDeposits.reduce(
      (sum, order) =>
        sum + Math.max(0, roundMoney(order.total_amount - order.amount_paid)),
      0
    );
  }, [openDeposits]);

  const openSettleDialog = (order: OrderWithRelations) => {
    const remaining = Math.max(0, roundMoney(order.total_amount - order.amount_paid));
    setSelectedOrder(order);
    setAmountInput(remaining.toFixed(2));
    setMethod("cash");
    setNotes("");
    setError(null);
  };

  const handleSettleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setError(null);

    if (!isOnline) {
      setError("You are offline. Reconnect before recording a payment.");
      return;
    }

    const remaining = Math.max(
      0,
      roundMoney(selectedOrder.total_amount - selectedOrder.amount_paid)
    );
    const parsedAmount = Number(amountInput);

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Payment amount must be greater than zero.");
      return;
    }
    if (parsedAmount > remaining + 0.001) {
      setError(
        `Amount exceeds remaining balance (${formatCurrency(remaining)}).`
      );
      return;
    }

    setConfirmSettleOpen(true);
  };

  const handleConfirmSettle = async () => {
    if (!selectedOrder) return;
    setError(null);

    if (!isOnline) {
      throw new Error("You are offline. Reconnect before recording a payment.");
    }

    const remaining = Math.max(
      0,
      roundMoney(selectedOrder.total_amount - selectedOrder.amount_paid)
    );
    const parsedAmount = roundMoney(Number(amountInput));

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      throw new Error("Payment amount must be greater than zero.");
    }
    if (parsedAmount > remaining + 0.001) {
      throw new Error(
        `Amount exceeds remaining balance (${formatCurrency(remaining)}).`
      );
    }

    const { data, error: rpcError } = await supabase.rpc(
      "record_order_payment",
      {
        p_order_id: selectedOrder.id,
        p_additional_amount: parsedAmount,
        p_payment_method: method,
        p_notes: notes.trim() || undefined,
      }
    );

    if (rpcError) {
      setError(rpcError.message);
      throw new Error(`Payment failed: ${rpcError.message}`);
    }

    const result = parseRecordOrderPaymentResponse(data);
    const statusLabel =
      result?.payment_status === "paid"
        ? "Marked Paid"
        : `Remaining ${formatCurrency(result?.remaining_balance ?? Math.max(0, remaining - parsedAmount))}`;

    toast.success(
      `${selectedOrder.order_no}: Recorded ${formatCurrency(parsedAmount)} via ${getPaymentMethodLabel(method)} · ${statusLabel}`
    );
    setSelectedOrder(null);
    await onPaymentRecorded();
  };

  const activeRemaining = selectedOrder
    ? Math.max(0, roundMoney(selectedOrder.total_amount - selectedOrder.amount_paid))
    : 0;
  const parsedSettleAmount = Number(amountInput);
  const roundedSettleAmount =
    Number.isFinite(parsedSettleAmount) && parsedSettleAmount > 0
      ? roundMoney(parsedSettleAmount)
      : 0;
  const projectedRemaining = Math.max(
    0,
    roundMoney(activeRemaining - roundedSettleAmount)
  );

  return (
    <div className="space-y-4">
      {/* Summary strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card className="flex-row items-center justify-between rounded-md border border-border bg-card px-4 py-3.5 shadow-none ring-0">
          <div>
            <p className="section-kicker">Open Deposit Orders</p>
            <p className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
              {openDeposits.length}
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-md border border-status-warning-border bg-status-warning-subtle text-status-warning">
            <CalendarClock className="size-5" strokeWidth={1.75} />
          </div>
        </Card>

        <Card className="flex-row items-center justify-between rounded-md border border-border bg-card px-4 py-3.5 shadow-none ring-0">
          <div>
            <p className="section-kicker">Remaining Balance Receivable</p>
            <p className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
              {formatCurrency(totalRemaining)}
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-md border border-border bg-secondary text-foreground">
            <Wallet className="size-5" strokeWidth={1.75} />
          </div>
        </Card>
      </div>

      {loading ? (
        <Card className="flex items-center justify-center rounded-md border border-border bg-card py-14 shadow-none ring-0">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </Card>
      ) : openDeposits.length === 0 ? (
        <Card className="rounded-md border border-border bg-card px-6 py-12 text-center shadow-none ring-0">
          <p className="text-sm font-medium text-foreground">
            All deposits are settled.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Confirmed bookings recorded with a partial payment or ₱300 reservation fee will appear here.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {openDeposits.map((order) => {
            const remaining = Math.max(
              0,
              roundMoney(order.total_amount - order.amount_paid)
            );
            const paidPct =
              order.total_amount > 0
                ? Math.min(100, Math.round((order.amount_paid / order.total_amount) * 100))
                : 0;
            const sortedPayments = [...order.order_payments].sort(
              (a, b) =>
                new Date(a.paid_at).getTime() - new Date(b.paid_at).getTime()
            );

            return (
              <Card
                key={order.id}
                className="flex flex-col justify-between gap-3 rounded-md border border-border bg-card p-4 shadow-none ring-0"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                          {order.order_no}
                        </span>
                        <Badge
                          variant="outline"
                          className="rounded-md border-status-warning-border bg-status-warning-subtle px-2 py-0 text-[10px] font-semibold text-status-warning uppercase"
                        >
                          Deposit
                        </Badge>
                      </div>
                      <p className="mt-1 text-base font-semibold text-foreground">
                        {order.customer_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Shoot: {formatStudioDateTime(order.session_at)} ·{" "}
                        {order.total_pax} pax
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-[11px] font-semibold tracking-wider text-status-warning uppercase">
                        Balance Due
                      </p>
                      <p className="text-lg font-semibold text-foreground tabular-nums">
                        {formatCurrency(remaining)}
                      </p>
                    </div>
                  </div>

                  {/* Items & Backdrops */}
                  <div className="space-y-1.5 rounded-md border border-border bg-background/60 p-2.5 text-xs">
                    <p className="text-foreground">
                      {order.order_items
                        .map((item) =>
                          item.quantity > 1
                            ? `${item.quantity}× ${item.item_name_snapshot}`
                            : item.item_name_snapshot
                        )
                        .join(", ")}
                    </p>
                    {order.order_backdrops.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {order.order_backdrops.map((bd) => (
                          <span
                            key={bd.id}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-1.5 py-0.5 text-[11px]"
                          >
                            <span
                              className="size-2.5 rounded-full ring-1 ring-black/15"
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
                    {order.order_promotions.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {order.order_promotions.map((pr) => (
                          <Badge
                            key={pr.id}
                            variant="outline"
                            className="rounded-md border-brand-border bg-brand-subtle px-1.5 py-0 text-[10px] font-medium text-brand"
                          >
                            {pr.freebie_snapshot ?? pr.promo_name_snapshot}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Progress & Payment Rows */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-muted-foreground">
                        Paid{" "}
                        <strong className="text-foreground">
                          {formatCurrency(order.amount_paid)}
                        </strong>{" "}
                        of {formatCurrency(order.total_amount)}
                      </span>
                      <span className="font-medium text-muted-foreground">
                        {paidPct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full bg-status-warning transition-all"
                        style={{ width: `${paidPct}%` }}
                      />
                    </div>
                  </div>

                  {sortedPayments.length > 0 && (
                    <div className="space-y-1 text-[11px] text-muted-foreground">
                      {sortedPayments.map((payment) => {
                        const recorder =
                          staffNameById.get(payment.recorded_by) ?? "Staff";
                        return (
                          <div
                            key={payment.id}
                            className="flex items-center justify-between gap-2 tabular-nums"
                          >
                            <span className="truncate">
                              {payment.payment_kind === "initial"
                                ? "Initial"
                                : "Balance"}{" "}
                              · {getPaymentMethodLabel(payment.payment_method)} ·{" "}
                              {formatStudioDate(payment.work_date)} ({recorder})
                            </span>
                            <span className="shrink-0 font-medium text-foreground">
                              {formatCurrency(payment.amount)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                  {order.parent_order_id === null && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => onStartLinkedAddon(order)}
                      disabled={!isOnline}
                      className="min-h-11 shrink-0 rounded-md border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-secondary"
                    >
                      <Plus className="size-3.5" strokeWidth={1.75} />
                      Add-on
                    </Button>
                  )}
                  <Button
                    type="button"
                    onClick={() => openSettleDialog(order)}
                    disabled={!isOnline}
                    className="min-h-11 flex-1 rounded-md bg-primary text-primary-foreground hover:bg-[#75171A]"
                  >
                    {!isOnline ? (
                      <>
                        <WifiOff className="size-4" />
                        Offline — Reconnect to Settle
                      </>
                    ) : (
                      `Settle Balance · ${formatCurrency(remaining)}`
                    )}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Settle Balance Dialog */}
      <Dialog
        open={selectedOrder !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedOrder(null);
        }}
      >
        <DialogContent className="rounded-md border border-border bg-card p-5 shadow-xs sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">
              Settle Remaining Balance
            </DialogTitle>
            {selectedOrder && (
              <DialogDescription>
                {selectedOrder.order_no} — {selectedOrder.customer_name}. Records a new payment row in the cash-flow ledger for today.
              </DialogDescription>
            )}
          </DialogHeader>

          {selectedOrder && (
            <form onSubmit={handleSettleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-background/70 p-3 text-xs tabular-nums">
                <div>
                  <p className="text-muted-foreground">Total</p>
                  <p className="mt-0.5 font-semibold text-foreground">
                    {formatCurrency(selectedOrder.total_amount)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Paid</p>
                  <p className="mt-0.5 font-semibold text-status-success">
                    {formatCurrency(selectedOrder.amount_paid)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Remaining</p>
                  <p className="mt-0.5 font-semibold text-status-warning">
                    {formatCurrency(activeRemaining)}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="settle-amount">Payment Amount (₱)</Label>
                  <button
                    type="button"
                    onClick={() => setAmountInput(activeRemaining.toFixed(2))}
                    className="text-xs font-medium text-brand hover:underline"
                  >
                    Fill remaining
                  </button>
                </div>
                <Input
                  id="settle-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={activeRemaining}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="h-11 rounded-md text-base font-semibold tabular-nums"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label>Payment Method</Label>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_METHODS.map((pm) => {
                    const active = method === pm.value;
                    return (
                      <button
                        key={pm.value}
                        type="button"
                        onClick={() => setMethod(pm.value)}
                        className={cn(
                          "min-h-11 rounded-md border px-3 text-xs font-semibold transition-colors",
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
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="settle-notes">Reference / Notes (Optional)</Label>
                <Input
                  id="settle-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. GCash Ref #123456"
                  className="h-10 rounded-md"
                />
              </div>

              <DialogFooter className="-mx-5 -mb-5 rounded-b-md border-border bg-secondary/50 px-5 py-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelectedOrder(null)}
                  className="min-h-11 rounded-md"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={!isOnline}
                  className="min-h-11 rounded-md bg-primary text-primary-foreground hover:bg-[#75171A]"
                >
                  Record Payment
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={confirmSettleOpen && selectedOrder !== null}
        onOpenChange={setConfirmSettleOpen}
        title="Confirm Balance Payment"
        confirmLabel="Record Payment"
        tone="primary"
        onConfirm={handleConfirmSettle}
        description={
          selectedOrder ? (
            <>
              <div className="space-y-1.5 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2.5 text-xs tabular-nums">
                <p className="font-semibold text-foreground">
                  <span className="font-mono">{selectedOrder.order_no}</span> —{" "}
                  {selectedOrder.customer_name}
                </p>
                <div className="flex items-center justify-between gap-2 border-t border-[#E5E5E3] pt-1.5">
                  <span className="text-muted-foreground">Amount</span>
                  <span className="font-semibold text-foreground">
                    {formatCurrency(roundedSettleAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Method</span>
                  <span className="font-medium text-foreground">
                    {getPaymentMethodLabel(method)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Result</span>
                  <span className="font-medium text-foreground">
                    {projectedRemaining <= 0.001
                      ? "Marked Paid"
                      : `Remaining ${formatCurrency(projectedRemaining)}`}
                  </span>
                </div>
                {notes.trim().length > 0 && (
                  <p className="border-t border-[#E5E5E3] pt-1.5 text-muted-foreground">
                    Ref: {notes.trim()}
                  </p>
                )}
              </div>
              <p>
                This appends a payment entry to today&rsquo;s cash-flow ledger.
              </p>
            </>
          ) : null
        }
      />
    </div>
  );
}
