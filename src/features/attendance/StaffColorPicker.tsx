import { useRef, useState } from "react";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  STUDIO_SCHEDULE_PALETTE,
  type ScheduleColorKey,
  type ScheduleColorSwatch,
} from "@/features/attendance/scheduleColors";
import { formatAttendanceRpcError } from "@/features/attendance/types";
import { useOnlineStatus } from "@/lib/offline";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface StaffColorPickerProps {
  userId: string;
  fullName: string;
  persistedColor: string | null;
  resolvedColor: ScheduleColorSwatch;
  onSaved: (colorKey: ScheduleColorKey | null) => Promise<void> | void;
  size?: "sm" | "md";
}

export function StaffColorPicker({
  userId,
  fullName,
  persistedColor,
  resolvedColor,
  onSaved,
  size = "md",
}: StaffColorPickerProps) {
  const isOnline = useOnlineStatus();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const lockRef = useRef(false);

  const handlePick = async (nextColor: ScheduleColorKey | null) => {
    if (lockRef.current) return;
    if (!isOnline) {
      toast.error("You are offline. Reconnect before changing schedule colors.");
      return;
    }

    lockRef.current = true;
    setSaving(true);

    try {
      const { error } = await supabase.rpc("update_staff_schedule_color", {
        p_user_id: userId,
        p_color: nextColor,
      });

      if (error) {
        toast.error(formatAttendanceRpcError(error));
        return;
      }

      await onSaved(nextColor);
      toast.success(
        nextColor
          ? `${fullName}'s color updated.`
          : `${fullName}'s color reset to automatic.`
      );
      setOpen(false);
    } catch {
      toast.error("Failed to save schedule color. Please try again.");
    } finally {
      lockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Change schedule color for ${fullName}`}
          title={`${fullName} color: ${resolvedColor.label} (click to change)`}
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-md transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            size === "sm" ? "size-6" : "size-7"
          )}
        >
          <span
            className={cn(
              "rounded-full ring-1 ring-black/15",
              size === "sm" ? "size-3" : "size-3.5"
            )}
            style={{ backgroundColor: resolvedColor.accent }}
          />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-64 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              Schedule Color
            </p>
            <p className="truncate text-xs font-semibold text-foreground">
              {fullName}
            </p>
          </div>
          {saving && (
            <Loader2
              className="size-3.5 shrink-0 animate-spin text-muted-foreground"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_SCHEDULE_PALETTE.map((swatch) => {
            const isSelected = resolvedColor.key === swatch.key;
            return (
              <button
                key={swatch.key}
                type="button"
                disabled={saving || !isOnline}
                onClick={() => void handlePick(swatch.key)}
                className={cn(
                  "flex min-h-9 items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
                  isSelected
                    ? "border-primary bg-brand-subtle/40 text-foreground"
                    : "border-[#E5E5E3] bg-card text-foreground hover:bg-secondary"
                )}
              >
                <span
                  className="size-3 shrink-0 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: swatch.accent }}
                />
                <span className="min-w-0 flex-1 truncate">{swatch.label}</span>
                {isSelected && (
                  <Check
                    className="size-3 shrink-0 text-primary"
                    strokeWidth={2.25}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {persistedColor !== null && (
          <button
            type="button"
            disabled={saving || !isOnline}
            onClick={() => void handlePick(null)}
            className="mt-2 flex min-h-8 w-full items-center justify-center gap-1.5 rounded-md border border-[#E5E5E3] bg-secondary/40 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="size-3" strokeWidth={1.75} aria-hidden="true" />
            Reset to Auto
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
