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
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/lib/supabase";
import {
  PACKAGE_CATEGORIES,
  type BackdropRow,
  type PackageCategory,
  type PackageRow,
} from "@/features/pos/types";

interface PackageFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPackage: PackageRow | null;
  backdrops: BackdropRow[];
  onSaved: () => Promise<void>;
}

interface PackageFormState {
  name: string;
  category: PackageCategory;
  price: string;
  duration_mins: string;
  min_pax: string;
  max_pax: string;
  included_pets: string;
  included_backdrops_limit: string;
  allowed_backdrop_ids: string[];
  included_strips: string;
  included_polaroids: string;
  included_postcards: string;
  perks_summary: string;
  badge_label: string;
  available_from: string;
  available_until: string;
  sort_order: string;
  allow_promotions: boolean;
  is_active: boolean;
}

function toInitialState(pkg: PackageRow | null): PackageFormState {
  if (!pkg) {
    return {
      name: "",
      category: "solo_duo",
      price: "",
      duration_mins: "20",
      min_pax: "1",
      max_pax: "2",
      included_pets: "1",
      included_backdrops_limit: "",
      allowed_backdrop_ids: [],
      included_strips: "0",
      included_polaroids: "0",
      included_postcards: "0",
      perks_summary: "",
      badge_label: "",
      available_from: "",
      available_until: "",
      sort_order: "0",
      allow_promotions: true,
      is_active: true,
    };
  }

  return {
    name: pkg.name,
    category: (PACKAGE_CATEGORIES.some((c) => c.value === pkg.category)
      ? pkg.category
      : "solo_duo") as PackageCategory,
    price: String(pkg.price),
    duration_mins: String(pkg.duration_mins),
    min_pax: String(pkg.min_pax),
    max_pax: String(pkg.max_pax),
    included_pets: String(pkg.included_pets),
    included_backdrops_limit:
      pkg.included_backdrops_limit === null
        ? ""
        : String(pkg.included_backdrops_limit),
    allowed_backdrop_ids: pkg.allowed_backdrop_ids ?? [],
    included_strips: String(pkg.included_strips),
    included_polaroids: String(pkg.included_polaroids),
    included_postcards: String(pkg.included_postcards),
    perks_summary: pkg.perks_summary ?? "",
    badge_label: pkg.badge_label ?? "",
    available_from: pkg.available_from ?? "",
    available_until: pkg.available_until ?? "",
    sort_order: String(pkg.sort_order),
    allow_promotions: pkg.allow_promotions,
    is_active: pkg.is_active,
  };
}

export function PackageFormDialog({
  open,
  onOpenChange,
  editingPackage,
  backdrops,
  onSaved,
}: PackageFormDialogProps) {
  const [form, setForm] = useState<PackageFormState>(() =>
    toInitialState(editingPackage)
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(toInitialState(editingPackage));
      setError(null);
    }
  }, [open, editingPackage]);

  const toggleBackdropId = (id: string, checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      allowed_backdrop_ids: checked
        ? Array.from(new Set([...prev.allowed_backdrop_ids, id]))
        : prev.allowed_backdrop_ids.filter((item) => item !== id),
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const name = form.name.trim();
    if (!name) {
      setError("Package name is required.");
      return;
    }

    const price = Number(form.price);
    const durationMins = Number(form.duration_mins);
    const minPax = Number(form.min_pax);
    const maxPax = Number(form.max_pax);
    const includedPets = Number(form.included_pets);
    const includedStrips = Number(form.included_strips);
    const includedPolaroids = Number(form.included_polaroids);
    const includedPostcards = Number(form.included_postcards);
    const sortOrder = Number(form.sort_order || "0");

    if (!Number.isFinite(price) || price < 0) {
      setError("Price must be a valid amount >= 0.");
      return;
    }
    if (!Number.isInteger(durationMins) || durationMins <= 0) {
      setError("Duration must be a positive whole number of minutes.");
      return;
    }
    if (!Number.isInteger(minPax) || minPax <= 0) {
      setError("Min pax must be at least 1.");
      return;
    }
    if (!Number.isInteger(maxPax) || maxPax < minPax) {
      setError("Max pax must be greater than or equal to min pax.");
      return;
    }
    if (!Number.isInteger(includedPets) || includedPets < 0) {
      setError("Included pets cannot be negative.");
      return;
    }
    if (
      !Number.isInteger(includedStrips) ||
      includedStrips < 0 ||
      !Number.isInteger(includedPolaroids) ||
      includedPolaroids < 0 ||
      !Number.isInteger(includedPostcards) ||
      includedPostcards < 0
    ) {
      setError("Print counts must be whole numbers >= 0.");
      return;
    }

    let backdropLimit: number | null = null;
    if (form.included_backdrops_limit.trim() !== "") {
      const parsed = Number(form.included_backdrops_limit);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        setError("Backdrop limit must be a positive integer or left blank for all.");
        return;
      }
      backdropLimit = parsed;
    }

    if (
      form.available_from &&
      form.available_until &&
      form.available_until < form.available_from
    ) {
      setError("End date must be on or after the start date.");
      return;
    }

    const payload = {
      name,
      category: form.category,
      price,
      duration_mins: durationMins,
      min_pax: minPax,
      max_pax: maxPax,
      included_pets: includedPets,
      included_backdrops_limit: backdropLimit,
      allowed_backdrop_ids:
        form.allowed_backdrop_ids.length > 0 ? form.allowed_backdrop_ids : null,
      included_strips: includedStrips,
      included_polaroids: includedPolaroids,
      included_postcards: includedPostcards,
      perks_summary: form.perks_summary.trim() || null,
      badge_label: form.badge_label.trim() || null,
      available_from: form.available_from || null,
      available_until: form.available_until || null,
      sort_order: Number.isInteger(sortOrder) ? sortOrder : 0,
      allow_promotions: form.allow_promotions,
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (editingPackage) {
        const { error: updateError } = await supabase
          .from("packages")
          .update(payload)
          .eq("id", editingPackage.id);
        if (updateError) {
          setError(updateError.message);
          toast.error(`Failed to update package: ${updateError.message}`);
          return;
        }
        toast.success(`Updated package "${name}".`);
      } else {
        const { error: insertError } = await supabase
          .from("packages")
          .insert(payload);
        if (insertError) {
          setError(insertError.message);
          toast.error(`Failed to create package: ${insertError.message}`);
          return;
        }
        toast.success(`Created package "${name}".`);
      }

      await onSaved();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-md border border-border bg-card p-5 shadow-xs sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-foreground">
            {editingPackage ? "Edit Package" : "New Package"}
          </DialogTitle>
          <DialogDescription>
            Configure pricing, pax limits, print inclusions, backdrop rules, and seasonal availability.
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
              <Label htmlFor="pkg-name">Package Name</Label>
              <Input
                id="pkg-name"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Quick Snap, Merry in Velvet"
                className="h-10 rounded-md"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-category">Category</Label>
              <Select
                value={form.category}
                onValueChange={(value) =>
                  setForm((p) => ({ ...p, category: value as PackageCategory }))
                }
              >
                <SelectTrigger id="pkg-category" className="h-10 w-full rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PACKAGE_CATEGORIES.map((cat) => (
                    <SelectItem key={cat.value} value={cat.value}>
                      {cat.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-price">Price (₱)</Label>
              <Input
                id="pkg-price"
                type="number"
                step="0.01"
                min="0"
                value={form.price}
                onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
                placeholder="350"
                className="h-10 rounded-md tabular-nums"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-duration">Duration (mins)</Label>
              <Input
                id="pkg-duration"
                type="number"
                step="1"
                min="1"
                value={form.duration_mins}
                onChange={(e) =>
                  setForm((p) => ({ ...p, duration_mins: e.target.value }))
                }
                className="h-10 rounded-md tabular-nums"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="pkg-min-pax">Min Pax</Label>
                <Input
                  id="pkg-min-pax"
                  type="number"
                  step="1"
                  min="1"
                  value={form.min_pax}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, min_pax: e.target.value }))
                  }
                  className="h-10 rounded-md tabular-nums"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pkg-max-pax">Max Pax</Label>
                <Input
                  id="pkg-max-pax"
                  type="number"
                  step="1"
                  min="1"
                  value={form.max_pax}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, max_pax: e.target.value }))
                  }
                  className="h-10 rounded-md tabular-nums"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-backdrop-limit">Included Backdrop Limit</Label>
              <Input
                id="pkg-backdrop-limit"
                type="number"
                step="1"
                min="1"
                value={form.included_backdrops_limit}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    included_backdrops_limit: e.target.value,
                  }))
                }
                placeholder="Blank = all allowed"
                className="h-10 rounded-md tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-pets">Included Free Pets</Label>
              <Input
                id="pkg-pets"
                type="number"
                step="1"
                min="0"
                value={form.included_pets}
                onChange={(e) =>
                  setForm((p) => ({ ...p, included_pets: e.target.value }))
                }
                className="h-10 rounded-md tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
            <p className="section-kicker">Included Prints</p>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="pkg-strips" className="text-xs">
                  Photo Strips
                </Label>
                <Input
                  id="pkg-strips"
                  type="number"
                  step="1"
                  min="0"
                  value={form.included_strips}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, included_strips: e.target.value }))
                  }
                  className="h-9 rounded-md bg-card tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pkg-polaroids" className="text-xs">
                  Polaroids
                </Label>
                <Input
                  id="pkg-polaroids"
                  type="number"
                  step="1"
                  min="0"
                  value={form.included_polaroids}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, included_polaroids: e.target.value }))
                  }
                  className="h-9 rounded-md bg-card tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pkg-postcards" className="text-xs">
                  Postcards
                </Label>
                <Input
                  id="pkg-postcards"
                  type="number"
                  step="1"
                  min="0"
                  value={form.included_postcards}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, included_postcards: e.target.value }))
                  }
                  className="h-9 rounded-md bg-card tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="section-kicker">
                Restricted Backdrops (Optional)
              </p>
              {form.allowed_backdrop_ids.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setForm((p) => ({ ...p, allowed_backdrop_ids: [] }))
                  }
                  className="text-xs font-medium text-brand hover:underline"
                >
                  Clear (allow all solid)
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Leave unchecked to allow all solid backdrops. Select specific backdrops for themed/seasonal packages.
            </p>
            <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto pt-1 sm:grid-cols-3">
              {backdrops.map((bd) => {
                const checked = form.allowed_backdrop_ids.includes(bd.id);
                return (
                  <label
                    key={bd.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-xs hover:bg-secondary/60"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(val) =>
                        toggleBackdropId(bd.id, val === true)
                      }
                    />
                    <span
                      className="size-3 shrink-0 rounded-full ring-1 ring-black/15"
                      style={{ backgroundColor: bd.hex_color }}
                    />
                    <span className="truncate">{bd.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pkg-perks">Perks Summary</Label>
              <Textarea
                id="pkg-perks"
                value={form.perks_summary}
                onChange={(e) =>
                  setForm((p) => ({ ...p, perks_summary: e.target.value }))
                }
                placeholder="e.g. Unli use of props; All digital copies"
                className="min-h-16"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-badge">Badge Label (Optional)</Label>
              <Input
                id="pkg-badge"
                value={form.badge_label}
                onChange={(e) =>
                  setForm((p) => ({ ...p, badge_label: e.target.value }))
                }
                placeholder="e.g. Christmas Promo"
                className="h-10 rounded-md"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-sort">Sort Order</Label>
              <Input
                id="pkg-sort"
                type="number"
                step="1"
                value={form.sort_order}
                onChange={(e) =>
                  setForm((p) => ({ ...p, sort_order: e.target.value }))
                }
                className="h-10 rounded-md tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-from">Available From (Optional)</Label>
              <Input
                id="pkg-from"
                type="date"
                value={form.available_from}
                onChange={(e) =>
                  setForm((p) => ({ ...p, available_from: e.target.value }))
                }
                className="h-10 rounded-md"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pkg-until">Available Until (Optional)</Label>
              <Input
                id="pkg-until"
                type="date"
                value={form.available_until}
                onChange={(e) =>
                  setForm((p) => ({ ...p, available_until: e.target.value }))
                }
                className="h-10 rounded-md"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2.5">
              <div>
                <Label
                  htmlFor="pkg-allow-promotions"
                  className="text-sm font-medium"
                >
                  Eligible for Discounts &amp; Vouchers
                </Label>
                <p className="text-xs text-muted-foreground">
                  Turn off to exempt this package from promo codes, ID discounts, and freebies. Admin Manual Discount still applies.
                </p>
              </div>
              <Switch
                id="pkg-allow-promotions"
                checked={form.allow_promotions}
                onCheckedChange={(checked) =>
                  setForm((p) => ({ ...p, allow_promotions: checked }))
                }
              />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2.5">
              <div>
                <Label htmlFor="pkg-active" className="text-sm font-medium">
                  Active in POS
                </Label>
                <p className="text-xs text-muted-foreground">
                  Inactive packages are hidden from checkout (never hard-deleted).
                </p>
              </div>
              <Switch
                id="pkg-active"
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
              {editingPackage ? "Save Changes" : "Create Package"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
