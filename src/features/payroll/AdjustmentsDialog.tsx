import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Ban, Loader2, Lock, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  ADJUSTMENT_TYPE_OPTIONS,
  formatPayrollRpcError,
  getAdjustmentTypeMeta,
  getStaffInitials,
  isAdditionType,
  type PayrollAdjustmentRow,
  type PayrollAdjustmentType,
} from "@/features/payroll/types";
import { formatCurrency, formatStudioDate, getStudioToday } from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface AdjustmentsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | null;
  fullName: string;
  scheduleColor: string | null;
  periodStart: string;
  periodEnd: string;
  isPeriodFinalized: boolean;
  onMutated: () => void;
}

function clampDateToRange(date: string, start: string, end: string): string {
  if (date < start) return start;
  if (date > end) return end;
  return date;
}

interface AdjustmentsDialogBodyProps {
  userId: string;
  fullName: string;
  scheduleColor: string | null;
  periodStart: string;
  periodEnd: string;
  isPeriodFinalized: boolean;
  onMutated: () => void;
}

function AdjustmentsDialogBody({
  userId,
  fullName,
  scheduleColor,
  periodStart,
  periodEnd,
  isPeriodFinalized,
  onMutated,
}: AdjustmentsDialogBodyProps) {
  const isOnline = useOnlineStatus();
  const swatch = resolveStaffScheduleColor(userId, scheduleColor);

  const [rows, setRows] = useState<PayrollAdjustmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [effectiveDate, setEffectiveDate] = useState<string>(() =>
    clampDateToRange(getStudioToday(), periodStart, periodEnd)
  );
  const [adjType, setAdjType] = useState<PayrollAdjustmentType>("bonus");
  const [amountInput, setAmountInput] = useState("");
  const [reasonInput, setReasonInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [voidTarget, setVoidTarget] = useState<PayrollAdjustmentRow | null>(
    null
  );
  const [voidReason, setVoidReason] = useState("");

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data, error } = await supabase
        .from("payroll_adjustments")
        .select("*")
        .eq("user_id", userId)
        .gte("effective_date", periodStart)
        .lte("effective_date", periodEnd)
        .order("effective_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (!active) return;

      if (error) {
        const msg = formatPayrollRpcError(error);
        setLoadError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      setLoadError(null);
      setRows(data ?? []);
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [userId, periodStart, periodEnd, reloadNonce]);

  const activeTotal = rows.reduce((sum, row) => {
    if (!row.is_active) return sum;
    return isAdditionType(row.type)
      ? sum + Number(row.amount)
      : sum - Number(row.amount);
  }, 0);

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (submitLockRef.current || isPeriodFinalized) return;

    if (!isOnline) {
      setFormError("You are offline. Reconnect to add an adjustment.");
      return;
    }

    if (!effectiveDate || effectiveDate < periodStart || effectiveDate > periodEnd) {
      setFormError(
        `Effective date must be between ${formatStudioDate(periodStart)} and ${formatStudioDate(periodEnd)}.`
      );
      return;
    }

    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError("Enter a positive peso amount greater than 0.");
      return;
    }

    const trimmedReason = reasonInput.trim();
    if (trimmedReason.length === 0) {
      setFormError("Please enter a short note explaining this adjustment.");
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setFormError(null);

    try {
      const { error } = await supabase.rpc("create_payroll_adjustment", {
        p_user_id: userId,
        p_effective_date: effectiveDate,
        p_type: adjType,
        p_amount: Math.round(parsedAmount * 100) / 100,
        p_reason: trimmedReason,
      });

      if (error) {
        const msg = formatPayrollRpcError(error);
        setFormError(msg);
        toast.error(msg);
        return;
      }

      toast.success("Payroll adjustment added.");
      setAmountInput("");
      setReasonInput("");
      setLoading(true);
      setReloadNonce((n) => n + 1);
      onMutated();
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget || isPeriodFinalized) return;

    if (!isOnline) {
      throw new Error("You are offline. Reconnect to void an adjustment.");
    }

    const { error } = await supabase.rpc("void_payroll_adjustment", {
      p_adjustment_id: voidTarget.id,
      p_void_reason: voidReason.trim() || undefined,
    });

    if (error) {
      throw new Error(formatPayrollRpcError(error));
    }

    toast.success("Adjustment voided.");
    setVoidTarget(null);
    setVoidReason("");
    setLoading(true);
    setReloadNonce((n) => n + 1);
    onMutated();
  };

  const voidTargetMeta = voidTarget
    ? getAdjustmentTypeMeta(voidTarget.type)
    : null;
  const voidTargetIsAdd = voidTargetMeta?.direction === "addition";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2.5">
        <div className="flex items-center gap-2.5">
          <span
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border text-xs font-semibold"
            style={{
              backgroundColor: swatch.bg,
              borderColor: swatch.border,
              color: swatch.text,
            }}
          >
            {getStaffInitials(fullName)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">
              {fullName}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatStudioDate(periodStart)} – {formatStudioDate(periodEnd)}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
            Net Active Adj.
          </p>
          <p
            className={cn(
              "text-sm font-semibold tabular-nums",
              activeTotal > 0
                ? "text-status-success"
                : activeTotal < 0
                  ? "text-status-danger"
                  : "text-foreground"
            )}
          >
            {activeTotal > 0 ? "+" : ""}
            {formatCurrency(activeTotal)}
          </p>
        </div>
      </div>

      {isPeriodFinalized ? (
        <div className="flex items-start gap-2.5 rounded-md border border-status-warning-border bg-status-warning-subtle px-3 py-2.5 text-xs text-status-warning">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <p>
            This cutoff overlaps a finalized payroll run. Adjustments inside
            finalized dates are locked and read-only.
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleAdd}
          className="space-y-3 rounded-md border border-[#E5E5E3] bg-card p-3.5"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            <Plus className="size-3.5" />
            Add Adjustment
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="adj-date" className="text-xs font-medium">
                Effective Date (Manila)
              </Label>
              <Input
                id="adj-date"
                type="date"
                min={periodStart}
                max={periodEnd}
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                disabled={submitting || !isOnline}
                className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="adj-type" className="text-xs font-medium">
                Type
              </Label>
              <Select
                value={adjType}
                onValueChange={(value) =>
                  setAdjType(value as PayrollAdjustmentType)
                }
                disabled={submitting || !isOnline}
              >
                <SelectTrigger
                  id="adj-type"
                  className="min-h-11 w-full rounded-md border-[#E5E5E3]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ADJUSTMENT_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <span className="flex items-center gap-2">
                        <span>{opt.label}</span>
                        <span
                          className={cn(
                            "text-[10px] font-semibold uppercase",
                            opt.direction === "addition"
                              ? "text-status-success"
                              : "text-status-danger"
                          )}
                        >
                          {opt.direction === "addition" ? "+ Add" : "− Ded"}
                        </span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-1">
              <Label htmlFor="adj-amount" className="text-xs font-medium">
                Amount (₱)
              </Label>
              <Input
                id="adj-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                disabled={submitting || !isOnline}
                className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="adj-reason" className="text-xs font-medium">
                Note / Reason
              </Label>
              <Input
                id="adj-reason"
                type="text"
                maxLength={240}
                placeholder="e.g. Overtime shoot extension or transport reimbursement"
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                disabled={submitting || !isOnline}
                className="min-h-11 rounded-md border-[#E5E5E3]"
              />
            </div>
          </div>

          {formError && (
            <div className="flex items-start gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs text-status-danger">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={submitting || !isOnline}
              className="min-h-11 rounded-md bg-primary px-4 text-primary-foreground hover:bg-[#75171A]"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Plus className="size-4" />
                  Add Adjustment
                </>
              )}
            </Button>
          </div>
        </form>
      )}

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Entries in Cutoff ({rows.length})
          </h3>
          {loading && (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
          )}
        </div>

        {loadError ? (
          <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2.5 text-xs text-status-danger">
            {loadError}
          </div>
        ) : !loading && rows.length === 0 ? (
          <div className="rounded-md border border-dashed border-[#E5E5E3] px-4 py-6 text-center text-xs text-muted-foreground">
            No bonuses, reimbursements, or deductions recorded in this cutoff
            yet.
          </div>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
            {rows.map((row) => {
              const meta = getAdjustmentTypeMeta(row.type);
              const isAdd = meta.direction === "addition";

              return (
                <div
                  key={row.id}
                  className={cn(
                    "rounded-md border border-[#E5E5E3] bg-card p-3",
                    !row.is_active && "bg-[#F8F8F7] opacity-75"
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "rounded-md px-1.5 py-0 text-[10px] font-semibold uppercase",
                            !row.is_active
                              ? "border-[#E5E5E3] bg-secondary text-muted-foreground"
                              : isAdd
                                ? "border-status-success-border bg-status-success-subtle text-status-success"
                                : "border-status-danger-border bg-status-danger-subtle text-status-danger"
                          )}
                        >
                          {meta.label}
                        </Badge>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {formatStudioDate(row.effective_date)}
                        </span>
                        {!row.is_active && (
                          <Badge
                            variant="outline"
                            className="rounded-md border-[#E5E5E3] bg-secondary px-1.5 py-0 text-[10px] font-semibold text-muted-foreground uppercase"
                          >
                            Voided
                          </Badge>
                        )}
                      </div>
                      <p
                        className={cn(
                          "text-sm text-foreground",
                          !row.is_active && "text-muted-foreground line-through"
                        )}
                      >
                        {row.reason}
                      </p>
                      {!row.is_active && row.void_reason && (
                        <p className="text-xs text-muted-foreground">
                          Void reason: {row.void_reason}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          !row.is_active
                            ? "text-muted-foreground line-through"
                            : isAdd
                              ? "text-status-success"
                              : "text-status-danger"
                        )}
                      >
                        {isAdd ? "+" : "−"}
                        {formatCurrency(Number(row.amount))}
                      </span>

                      {row.is_active && !isPeriodFinalized && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!isOnline}
                          onClick={() => {
                            setVoidTarget(row);
                            setVoidReason("");
                          }}
                          className="min-h-11 rounded-md border-[#E5E5E3] px-3 text-xs text-status-danger hover:border-status-danger-border hover:bg-status-danger-subtle hover:text-status-danger"
                        >
                          <Ban className="size-3.5" />
                          Void
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmActionDialog
        open={voidTarget !== null && !isPeriodFinalized}
        onOpenChange={(open) => {
          if (!open) {
            setVoidTarget(null);
            setVoidReason("");
          }
        }}
        title="Void Payroll Adjustment"
        confirmLabel="Void Adjustment"
        tone="destructive"
        onConfirm={handleConfirmVoid}
        description={
          voidTarget && voidTargetMeta ? (
            <>
              <div className="space-y-1 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    {fullName}
                  </span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      voidTargetIsAdd
                        ? "text-status-success"
                        : "text-status-danger"
                    )}
                  >
                    {voidTargetIsAdd ? "+" : "−"}
                    {formatCurrency(Number(voidTarget.amount))}
                  </span>
                </div>
                <p className="text-muted-foreground tabular-nums">
                  {voidTargetMeta.label} ·{" "}
                  {formatStudioDate(voidTarget.effective_date)}
                </p>
                <p className="text-foreground">{voidTarget.reason}</p>
              </div>
              <p>
                Voided adjustments are excluded from payroll totals and retained
                for audit.
              </p>
            </>
          ) : null
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor="confirm-void-reason" className="text-xs font-medium">
            Optional void reason
          </Label>
          <Input
            id="confirm-void-reason"
            type="text"
            placeholder="e.g. Entered on wrong staff profile"
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            className="min-h-11 rounded-md border-[#E5E5E3]"
          />
        </div>
      </ConfirmActionDialog>
    </div>
  );
}

export function AdjustmentsDialog({
  open,
  onOpenChange,
  userId,
  fullName,
  scheduleColor,
  periodStart,
  periodEnd,
  isPeriodFinalized,
  onMutated,
}: AdjustmentsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-md border border-[#E5E5E3] bg-card p-5 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-foreground">
            Manage Payroll Adjustments
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Record bonuses, overtime, commissions, reimbursements, or deductions
            by Manila effective date. Voided entries are retained for audit.
          </DialogDescription>
        </DialogHeader>

        {open && userId && (
          <AdjustmentsDialogBody
            key={`${userId}-${periodStart}-${periodEnd}`}
            userId={userId}
            fullName={fullName}
            scheduleColor={scheduleColor}
            periodStart={periodStart}
            periodEnd={periodEnd}
            isPeriodFinalized={isPeriodFinalized}
            onMutated={onMutated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
