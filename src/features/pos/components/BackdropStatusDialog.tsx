import { useState } from "react";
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
import {
  BACKDROP_STATUSES,
  getBackdropStatusLabel,
  getBackdropTypeLabel,
  type BackdropRow,
  type BackdropStatus,
} from "@/features/pos/types";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface BackdropStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  backdrops: BackdropRow[];
  isOnline: boolean;
  onUpdated: (backdropId: string, status: BackdropStatus) => void;
}

export function BackdropStatusDialog({
  open,
  onOpenChange,
  backdrops,
  isOnline,
  onUpdated,
}: BackdropStatusDialogProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleSetStatus = async (bd: BackdropRow, status: BackdropStatus) => {
    if (bd.status === status || !isOnline) return;
    setBusyId(bd.id);
    try {
      const { error } = await supabase.rpc("update_backdrop_status", {
        p_backdrop_id: bd.id,
        p_status: status,
      });
      if (error) {
        toast.error(`Failed to update backdrop: ${error.message}`);
        return;
      }
      onUpdated(bd.id, status);
      toast.success(`${bd.name} set to ${getBackdropStatusLabel(status)}.`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto rounded-md border border-border bg-card p-5 shadow-xs sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-foreground">
            Backdrop Stock Status
          </DialogTitle>
          <DialogDescription>
            Quickly flag backdrops that are running low or out of stock. Out-of-stock backdrops cannot be selected in POS.
          </DialogDescription>
        </DialogHeader>

        <div className="divide-y divide-border rounded-md border border-border">
          {backdrops.map((bd) => {
            const isBusy = busyId === bd.id;
            return (
              <div
                key={bd.id}
                className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="size-5 shrink-0 rounded-full ring-1 ring-black/15"
                    style={{ backgroundColor: bd.hex_color }}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {bd.name}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {getBackdropTypeLabel(bd.backdrop_type)}
                    </p>
                  </div>
                  {isBusy && (
                    <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {BACKDROP_STATUSES.map((s) => {
                    const active = bd.status === s.value;
                    return (
                      <button
                        key={s.value}
                        type="button"
                        disabled={isBusy || !isOnline}
                        onClick={() => void handleSetStatus(bd, s.value)}
                        className={cn(
                          "min-h-9 rounded-md border px-2 text-[11px] font-semibold transition-colors disabled:opacity-50",
                          active && s.value === "available"
                            ? "border-status-success-border bg-status-success-subtle text-status-success"
                            : active && s.value === "low"
                              ? "border-status-warning-border bg-status-warning-subtle text-status-warning"
                              : active && s.value === "out"
                                ? "border-status-danger-border bg-status-danger-subtle text-status-danger"
                                : "border-border bg-card text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                        )}
                      >
                        {s.value === "available"
                          ? "OK"
                          : s.value === "low"
                            ? "Low"
                            : "Out"}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <DialogFooter className="-mx-5 -mb-5 rounded-b-md border-border bg-secondary/50 px-5 py-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="min-h-10 rounded-md"
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
