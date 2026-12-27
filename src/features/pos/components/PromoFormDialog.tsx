import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/lib/supabase";
import {
  PACKAGE_CATEGORIES,
  PROMO_TYPES,
  getPackageCategoryLabel,
  type PackageRow,
  type PromoType,
  type PromotionRow,
} from "@/features/pos/types";

interface PromoFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPromo: PromotionRow | null;
  packages: PackageRow[];
  onSaved: () => Promise<void>;
}

interface PromoFormState {
  name: string;
  code: string;
  promo_type: PromoType;
  discount_value: string;
  freebie_label: string;
  applies_to_categories: string[];
  applies_to_package_ids: string[];
  requires_id: boolean;
  requires_paid_booking: boolean;
  max_redemptions: string;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
}

function toInitialState(promo: PromotionRow | null): PromoFormState {
  if (!promo) {
    return {
      name: "",
      code: "",
      promo_type: "percent_order",
      discount_value: "",
      freebie_label: "",
      applies_to_categories: [],
      applies_to_package_ids: [],
      requires_id: false,
      requires_paid_booking: false,
      max_redemptions: "",
      starts_at: "",
      ends_at: "",
      is_active: true,
    };
  }

  return {
    name: promo.name,
    code: promo.code ?? "",
    promo_type: (PROMO_TYPES.some((t) => t.value === promo.promo_type)
      ? promo.promo_type
      : "percent_order") as PromoType,
    discount_value:
      promo.promo_type === "freebie_voucher"
        ? "0"
        : String(promo.discount_value),
    freebie_label: promo.freebie_label ?? "",
    applies_to_categories: promo.applies_to_categories ?? [],
    applies_to_package_ids: promo.applies_to_package_ids ?? [],
    requires_id: promo.requires_id,
    requires_paid_booking: promo.requires_paid_booking,
    max_redemptions:
      promo.max_redemptions === null ? "" : String(promo.max_redemptions),
    starts_at: promo.starts_at ?? "",
    ends_at: promo.ends_at ?? "",
    is_active: promo.is_active,
  };
}

export function PromoFormDialog({
  open,
  onOpenChange,
  editingPromo,
  packages,
  onSaved,
}: PromoFormDialogProps) {
  const [form, setForm] = useState<PromoFormState>(() =>
    toInitialState(editingPromo)
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(toInitialState(editingPromo));
      setError(null);
    }
  }, [open, editingPromo]);

  const toggleCategory = (cat: string, checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      applies_to_categories: checked
        ? Array.from(new Set([...prev.applies_to_categories, cat]))
        : prev.applies_to_categories.filter((c) => c !== cat),
    }));
  };

  const togglePackageId = (id: string, checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      applies_to_package_ids: checked
        ? Array.from(new Set([...prev.applies_to_package_ids, id]))
        : prev.applies_to_package_ids.filter((p) => p !== id),
    }));
  };

  const handlePromoTypeChange = (nextType: PromoType) => {
    setForm((prev) => ({
      ...prev,
      promo_type: nextType,
      discount_value:
        nextType === "freebie_voucher"
          ? "0"
          : prev.discount_value === "0"
            ? ""
            : prev.discount_value,
      freebie_label: nextType === "freebie_voucher" ? prev.freebie_label : "",
      requires_id: nextType === "percent_per_head" ? true : prev.requires_id,
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const name = form.name.trim();
    if (!name) {
      setError("Promotion name is required.");
      return;
    }

    let discountValue = 0;
    let freebieLabel: string | null = null;

    if (form.promo_type === "freebie_voucher") {
      discountValue = 0;
      const trimmedFreebie = form.freebie_label.trim();
      if (!trimmedFreebie) {
        setError("Freebie label is required for freebie vouchers.");
        return;
      }
      freebieLabel = trimmedFreebie;
    } else if (
      form.promo_type === "percent_per_head" ||
      form.promo_type === "percent_order"
    ) {
      discountValue = Number(form.discount_value);
      if (!Number.isFinite(discountValue) || discountValue <= 0 || discountValue > 100) {
        setError("Percentage discount must be greater than 0 and at most 100.");
        return;
      }
    } else {
      discountValue = Number(form.discount_value);
      if (!Number.isFinite(discountValue) || discountValue <= 0) {
        setError("Fixed discount amount must be greater than 0.");
        return;
      }
    }

    let maxRedemptions: number | null = null;
    if (form.max_redemptions.trim() !== "") {
      const parsed = Number(form.max_redemptions);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        setError("Max redemptions must be a positive whole number or blank for unlimited.");
        return;
      }
      maxRedemptions = parsed;
    }

    if (form.starts_at && form.ends_at && form.ends_at < form.starts_at) {
      setError("End date must be on or after the start date.");
      return;
    }

    const payload = {
      name,
      code: form.code.trim() ? form.code.trim().toUpperCase() : null,
      promo_type: form.promo_type,
      discount_value: discountValue,
      freebie_label: freebieLabel,
      applies_to_categories:
        form.applies_to_categories.length > 0
          ? form.applies_to_categories
          : null,
      applies_to_package_ids:
        form.applies_to_package_ids.length > 0
          ? form.applies_to_package_ids
          : null,
      requires_id: form.requires_id,
      requires_paid_booking: form.requires_paid_booking,
      max_redemptions: maxRedemptions,
      starts_at: form.starts_at || null,
      ends_at: form.ends_at || null,
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (editingPromo) {
        const { error: updateError } = await supabase
          .from("promotions")
          .update(payload)
          .eq("id", editingPromo.id);
        if (updateError) {
          setError(updateError.message);
          toast.error(`Failed to update promotion: ${updateError.message}`);
          return;
        }
        toast.success(`Updated promotion "${name}".`);
      } else {
        const { error: insertError } = await supabase
          .from("promotions")
          .insert(payload);
        if (insertError) {
          setError(insertError.message);
          toast.error(`Failed to create promotion: ${insertError.message}`);
          return;
        }
        toast.success(`Created promotion "${name}".`);
      }

      await onSaved();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  const isFreebie = form.promo_type === "freebie_voucher";
  const isPercent =
    form.promo_type === "percent_per_head" ||
    form.promo_type === "percent_order";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-md border border-border bg-card p-5 shadow-xs sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-foreground">
            {editingPromo ? "Edit Promotion" : "New Promotion"}
          </DialogTitle>
          <DialogDescription>
            Configure discounts, capped freebie vouchers, eligibility rules, and promo date windows.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="promo-name">Promotion Name</Label>
              <Input
                id="promo-name"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Student ID Per-Head Discount (10%)"
                className="h-10 rounded-md"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="promo-code">Short Code (Optional)</Label>
              <Input
                id="promo-code"
                value={form.code}
                onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                placeholder="e.g. STU10, EARLYPURSE"
                className="h-10 rounded-md font-mono uppercase"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="promo-type">Promotion Type</Label>
              <Select
                value={form.promo_type}
                onValueChange={(value) =>
                  handlePromoTypeChange(value as PromoType)
                }
              >
                <SelectTrigger id="promo-type" className="h-10 w-full rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROMO_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isFreebie ? (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="promo-freebie">Freebie / Voucher Label</Label>
                <Input
                  id="promo-freebie"
                  value={form.freebie_label}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, freebie_label: e.target.value }))
                  }
                  placeholder="e.g. FREE Coin Purse"
                  className="h-10 rounded-md"
                  required
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="promo-value">
                  {isPercent ? "Discount Percentage (%)" : "Discount Amount (₱)"}
                </Label>
                <Input
                  id="promo-value"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={isPercent ? "100" : undefined}
                  value={form.discount_value}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, discount_value: e.target.value }))
                  }
                  placeholder={isPercent ? "20" : "100"}
                  className="h-10 rounded-md tabular-nums"
                  required
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="promo-max">Max Redemptions (Optional)</Label>
              <Input
                id="promo-max"
                type="number"
                step="1"
                min="1"
                value={form.max_redemptions}
                onChange={(e) =>
                  setForm((p) => ({ ...p, max_redemptions: e.target.value }))
                }
                placeholder="Blank = unlimited"
                className="h-10 rounded-md tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="promo-start">Starts At (Optional)</Label>
              <Input
                id="promo-start"
                type="date"
                value={form.starts_at}
                onChange={(e) =>
                  setForm((p) => ({ ...p, starts_at: e.target.value }))
                }
                className="h-10 rounded-md"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="promo-end">Ends At (Optional)</Label>
              <Input
                id="promo-end"
                type="date"
                value={form.ends_at}
                onChange={(e) =>
                  setForm((p) => ({ ...p, ends_at: e.target.value }))
                }
                className="h-10 rounded-md"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="section-kicker">Eligible Categories (Optional)</p>
              {form.applies_to_categories.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setForm((p) => ({ ...p, applies_to_categories: [] }))
                  }
                  className="text-xs font-medium text-brand hover:underline"
                >
                  Clear (all)
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {PACKAGE_CATEGORIES.map((cat) => (
                <label
                  key={cat.value}
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-card px-2.5 py-2 text-xs hover:bg-secondary/60"
                >
                  <Checkbox
                    checked={form.applies_to_categories.includes(cat.value)}
                    onCheckedChange={(val) =>
                      toggleCategory(cat.value, val === true)
                    }
                  />
                  <span>{cat.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="section-kicker">
                Specific Eligible Packages (Optional)
              </p>
              {form.applies_to_package_ids.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setForm((p) => ({ ...p, applies_to_package_ids: [] }))
                  }
                  className="text-xs font-medium text-brand hover:underline"
                >
                  Clear (all)
                </button>
              )}
            </div>
            <div className="grid max-h-36 grid-cols-1 gap-1.5 overflow-y-auto pt-1 sm:grid-cols-2">
              {packages.map((pkg) => (
                <label
                  key={pkg.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs hover:bg-secondary/60"
                >
                  <Checkbox
                    checked={form.applies_to_package_ids.includes(pkg.id)}
                    onCheckedChange={(val) =>
                      togglePackageId(pkg.id, val === true)
                    }
                  />
                  <span className="truncate font-medium">{pkg.name}</span>
                  <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                    {getPackageCategoryLabel(pkg.category)}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2.5">
              <div>
                <Label htmlFor="promo-req-id" className="text-sm font-medium">
                  Valid ID Required
                </Label>
                <p className="text-xs text-muted-foreground">
                  Staff must check &ldquo;Valid ID Verified&rdquo; before checkout.
                </p>
              </div>
              <Switch
                id="promo-req-id"
                checked={form.requires_id}
                onCheckedChange={(checked) =>
                  setForm((p) => ({ ...p, requires_id: checked }))
                }
              />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2.5">
              <div>
                <Label htmlFor="promo-req-booking" className="text-sm font-medium">
                  Requires Confirmed Paid Booking
                </Label>
                <p className="text-xs text-muted-foreground">
                  Only eligible for bookings with a recorded deposit or full payment.
                </p>
              </div>
              <Switch
                id="promo-req-booking"
                checked={form.requires_paid_booking}
                onCheckedChange={(checked) =>
                  setForm((p) => ({ ...p, requires_paid_booking: checked }))
                }
              />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2.5">
              <div>
                <Label htmlFor="promo-active" className="text-sm font-medium">
                  Active Promotion
                </Label>
                <p className="text-xs text-muted-foreground">
                  Inactive promos are hidden from POS (historical usage preserved).
                </p>
              </div>
              <Switch
                id="promo-active"
                checked={form.is_active}
                onCheckedChange={(checked) =>
                  setForm((p) => ({ ...p, is_active: checked }))
                }
              />
            </div>
          </div>

          <DialogFooter className="-mx-5 -mb-5 rounded-b-md border-border bg-secondary/50 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="min-h-10 rounded-md"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="min-h-10 rounded-md bg-primary text-primary-foreground hover:bg-[#75171A]"
            >
              {saving && <Loader2 className="size-4 animate-spin" />}
              {editingPromo ? "Save Changes" : "Create Promotion"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
