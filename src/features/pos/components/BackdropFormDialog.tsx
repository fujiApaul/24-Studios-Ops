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
  BACKDROP_STATUSES,
  BACKDROP_TYPES,
  HEX_COLOR_PATTERN,
  type BackdropRow,
  type BackdropStatus,
  type BackdropType,
} from "@/features/pos/types";

interface BackdropFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingBackdrop: BackdropRow | null;
  onSaved: () => Promise<void>;
}

interface BackdropFormState {
  name: string;
  backdrop_type: BackdropType;
  hex_color: string;
  status: BackdropStatus;
  available_from: string;
  available_until: string;
  sort_order: string;
  is_active: boolean;
}

function toInitialState(backdrop: BackdropRow | null): BackdropFormState {
  if (!backdrop) {
    return {
      name: "",
      backdrop_type: "solid",
      hex_color: "#E6E6E6",
      status: "available",
      available_from: "",
      available_until: "",
      sort_order: "0",
      is_active: true,
    };
  }

  return {
    name: backdrop.name,
    backdrop_type: (backdrop.backdrop_type === "themed"
      ? "themed"
      : "solid") as BackdropType,
    hex_color: backdrop.hex_color,
    status: (BACKDROP_STATUSES.some((s) => s.value === backdrop.status)
      ? backdrop.status
      : "available") as BackdropStatus,
    available_from: backdrop.available_from ?? "",
    available_until: backdrop.available_until ?? "",
    sort_order: String(backdrop.sort_order),
    is_active: backdrop.is_active,
  };
}

export function BackdropFormDialog({
  open,
  onOpenChange,
  editingBackdrop,
  onSaved,
}: BackdropFormDialogProps) {
  const [form, setForm] = useState<BackdropFormState>(() =>
    toInitialState(editingBackdrop)
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(toInitialState(editingBackdrop));
      setError(null);
    }
  }, [open, editingBackdrop]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const name = form.name.trim();
    if (!name) {
      setError("Backdrop name is required.");
      return;
    }

    const hexColor = form.hex_color.trim().toUpperCase();
    if (!HEX_COLOR_PATTERN.test(hexColor)) {
      setError("Color hex must match #RRGGBB format (e.g. #8F1D21).");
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
      backdrop_type: form.backdrop_type,
      hex_color: hexColor,
      status: form.status,
      available_from: form.available_from || null,
      available_until: form.available_until || null,
      sort_order: Number.isInteger(sortOrder) ? sortOrder : 0,
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (editingBackdrop) {
        const { error: updateError } = await supabase
          .from("backdrops")
          .update(payload)
          .eq("id", editingBackdrop.id);
        if (updateError) {
          setError(updateError.message);
          toast.error(`Failed to update backdrop: ${updateError.message}`);
          return;
        }
        toast.success(`Updated backdrop "${name}".`);
      } else {
        const { error: insertError } = await supabase
          .from("backdrops")
          .insert(payload);
        if (insertError) {
          setError(insertError.message);
          toast.error(`Failed to create backdrop: ${insertError.message}`);
          return;
        }
        toast.success(`Created backdrop "${name}".`);
      }

      await onSaved();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  const validHex = HEX_COLOR_PATTERN.test(form.hex_color.trim())
    ? form.hex_color.trim()
    : "#E6E6E6";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-md border border-border bg-card p-5 shadow-xs sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-foreground">
            {editingBackdrop ? "Edit Backdrop" : "New Backdrop"}
          </DialogTitle>
          <DialogDescription>
            Configure solid or themed backdrop swatches, hex color, stock status, and seasonal windows.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="bd-name">Backdrop Name</Label>
            <Input
              id="bd-name"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Matcha, Merry in Velvet"
              className="h-10 rounded-md"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bd-type">Type</Label>
              <Select
                value={form.backdrop_type}
                onValueChange={(value) =>
                  setForm((p) => ({ ...p, backdrop_type: value as BackdropType }))
                }
              >
                <SelectTrigger id="bd-type" className="h-10 w-full rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BACKDROP_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bd-status">Stock Status</Label>
              <Select
                value={form.status}
                onValueChange={(value) =>
                  setForm((p) => ({ ...p, status: value as BackdropStatus }))
                }
              >
                <SelectTrigger id="bd-status" className="h-10 w-full rounded-md">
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
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="bd-hex">Swatch Color (Hex)</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick backdrop color"
                  value={validHex}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      hex_color: e.target.value.toUpperCase(),
                    }))
                  }
                  className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-border bg-card p-1"
                />
                <Input
                  id="bd-hex"
                  value={form.hex_color}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, hex_color: e.target.value }))
                  }
                  placeholder="#8F1D21"
                  className="h-10 rounded-md font-mono uppercase"
                  maxLength={7}
                  required
                />
                <div
                  aria-hidden="true"
                  className="flex h-10 shrink-0 items-center gap-2 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground"
                >
                  <span
                    className="size-4 rounded-full ring-1 ring-black/15"
                    style={{ backgroundColor: validHex }}
                  />
                  Preview
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bd-from">Available From (Optional)</Label>
              <Input
                id="bd-from"
                type="date"
                value={form.available_from}
                onChange={(e) =>
                  setForm((p) => ({ ...p, available_from: e.target.value }))
                }
                className="h-10 rounded-md"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bd-until">Available Until (Optional)</Label>
              <Input
                id="bd-until"
                type="date"
                value={form.available_until}
                onChange={(e) =>
                  setForm((p) => ({ ...p, available_until: e.target.value }))
                }
                className="h-10 rounded-md"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="bd-sort">Sort Order</Label>
              <Input
                id="bd-sort"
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

          <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2.5">
            <div>
              <Label htmlFor="bd-active" className="text-sm font-medium">
                Active in Catalog
              </Label>
              <p className="text-xs text-muted-foreground">
                Inactive backdrops are hidden from POS (never hard-deleted).
              </p>
            </div>
            <Switch
              id="bd-active"
              checked={form.is_active}
              onCheckedChange={(checked) =>
                setForm((p) => ({ ...p, is_active: checked }))
              }
            />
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
              {editingBackdrop ? "Save Changes" : "Create Backdrop"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
