import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
  ADDON_CATEGORIES,
  type AddonCategory,
  type AddonRow,
} from "@/features/pos/types";

interface AddonFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingAddon: AddonRow | null;
  onSaved: () => Promise<void>;
}

interface AddonFormState {
  name: string;
  category: AddonCategory;
  price: string;
  requires_editing: boolean;
  available_from: string;
  available_until: string;
  sort_order: string;
  is_active: boolean;
}

function toInitialState(addon: AddonRow | null): AddonFormState {
  if (!addon) {
    return {
      name: "",
      category: "extra_prints",
      price: "",
      requires_editing: false,
      available_from: "",
      available_until: "",
      sort_order: "0",
      is_active: true,
    };
  }

  return {
    name: addon.name,
    category: (ADDON_CATEGORIES.some((c) => c.value === addon.category)
      ? addon.category
      : "others") as AddonCategory,
    price: String(addon.price),
    requires_editing: addon.requires_editing,
    available_from: addon.available_from ?? "",
    available_until: addon.available_until ?? "",
    sort_order: String(addon.sort_order),
    is_active: addon.is_active,
  };
}

export function AddonFormDialog({
  open,
  onOpenChange,
  editingAddon,
  onSaved,
}: AddonFormDialogProps) {
  const [form, setForm] = useState<AddonFormState>(() =>
    toInitialState(editingAddon)
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(toInitialState(editingAddon));
      setError(null);
    }
  }, [open, editingAddon]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const name = form.name.trim();
    if (!name) {
      setError("Add-on name is required.");
      return;
    }

    const price = Number(form.price);
    if (!Number.isFinite(price) || price < 0) {
      setError("Price must be a valid amount >= 0.");
      return;
    }

    if (
      form.available_from &&
      form.available_until &&
      form.available_until < form.available_from
    ) {
      setError("End date must be on or after the start date.");
      return;
    }

    const sortOrder = Number(form.sort_order || "0");
    const payload = {
      name,
      category: form.category,
      price,
      requires_editing: form.requires_editing,
      available_from: form.available_from || null,
      available_until: form.available_until || null,
      sort_order: Number.isInteger(sortOrder) ? sortOrder : 0,
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (editingAddon) {
        const { error: updateError } = await supabase
          .from("addons")
          .update(payload)
          .eq("id", editingAddon.id);
        if (updateError) {
          setError(updateError.message);
          toast.error(`Failed to update add-on: ${updateError.message}`);
          return;
        }
        toast.success(`Updated add-on "${name}".`);
      } else {
        const { error: insertError } = await supabase
          .from("addons")
          .insert(payload);
        if (insertError) {
          setError(insertError.message);
          toast.error(`Failed to create add-on: ${insertError.message}`);
          return;
        }
        toast.success(`Created add-on "${name}".`);
      }

      await onSaved();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-md border border-border bg-card p-5 shadow-xs sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-foreground">
            {editingAddon ? "Edit Add-on" : "New Add-on"}
          </DialogTitle>
          <DialogDescription>
            Manage extra prints, pax/pet charges, session upgrades, and editing add-ons.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="addon-name">Add-on Name</Label>
            <Input
              id="addon-name"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Additional Backdrop Color"
              className="h-10 rounded-md"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="addon-category">Category</Label>
              <Select
                value={form.category}
                onValueChange={(value) =>
                  setForm((p) => ({ ...p, category: value as AddonCategory }))
                }
              >
                <SelectTrigger id="addon-category" className="h-10 w-full rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ADDON_CATEGORIES.map((cat) => (
                    <SelectItem key={cat.value} value={cat.value}>
                      {cat.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="addon-price">Price (₱)</Label>
              <Input
                id="addon-price"
                type="number"
                step="0.01"
                min="0"
                value={form.price}
                onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
                placeholder="100"
                className="h-10 rounded-md tabular-nums"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="addon-from">Available From (Optional)</Label>
              <Input
                id="addon-from"
                type="date"
                value={form.available_from}
                onChange={(e) =>
                  setForm((p) => ({ ...p, available_from: e.target.value }))
                }
                className="h-10 rounded-md"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="addon-until">Available Until (Optional)</Label>
              <Input
                id="addon-until"
                type="date"
                value={form.available_until}
                onChange={(e) =>
                  setForm((p) => ({ ...p, available_until: e.target.value }))
                }
                className="h-10 rounded-md"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="addon-sort">Sort Order</Label>
              <Input
                id="addon-sort"
                type="number"
                step="1"
                value={form.sort_order}
                onChange={(e) =>
                  setForm((p) => ({ ...p, sort_order: e.target.value }))
                }
                className="h-10 rounded-md tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2.5">
              <div>
                <Label htmlFor="addon-editing" className="text-sm font-medium">
                  Requires Editing
                </Label>
                <p className="text-xs text-muted-foreground">
                  Flags orders with an editing tag and urgent priority on Kanban.
                </p>
              </div>
              <Switch
                id="addon-editing"
                checked={form.requires_editing}
                onCheckedChange={(checked) =>
                  setForm((p) => ({ ...p, requires_editing: checked }))
                }
              />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2.5">
              <div>
                <Label htmlFor="addon-active" className="text-sm font-medium">
                  Active in POS
                </Label>
                <p className="text-xs text-muted-foreground">
                  Inactive add-ons remain in historical orders.
                </p>
              </div>
              <Switch
                id="addon-active"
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
              {editingAddon ? "Save Changes" : "Create Add-on"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
