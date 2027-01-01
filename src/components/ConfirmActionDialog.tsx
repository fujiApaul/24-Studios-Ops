import { useRef, useState, type ReactNode } from "react";
import { Loader2, WifiOff } from "lucide-react";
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
import { useOnlineStatus } from "@/lib/offline";
import { cn } from "@/lib/utils";

interface ConfirmActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "primary" | "destructive";
  requireOnline?: boolean;
  onConfirm: () => Promise<void> | void;
  children?: ReactNode;
}

export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "primary",
  requireOnline = true,
  onConfirm,
  children,
}: ConfirmActionDialogProps) {
  const isOnline = useOnlineStatus();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const isOfflineBlocked = requireOnline && !isOnline;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && (isSubmitting || submitLockRef.current)) return;
    onOpenChange(nextOpen);
  };

  const handleConfirm = async () => {
    if (submitLockRef.current || isOfflineBlocked) return;

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Action failed. Please try again.";
      toast.error(message);
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={!isSubmitting}
        onInteractOutside={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
        className="rounded-md border border-[#E5E5E3] bg-card p-5 text-foreground shadow-xs sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="font-display text-lg font-semibold text-foreground">
            {title}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2.5 text-sm leading-relaxed text-muted-foreground">
              {description}
            </div>
          </DialogDescription>
        </DialogHeader>

        {children && <div className="space-y-2">{children}</div>}

        {isOfflineBlocked && (
          <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-3 py-2 text-xs font-medium text-status-danger">
            <WifiOff
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>You are offline. Reconnect before confirming.</span>
          </div>
        )}

        <DialogFooter className="-mx-5 -mb-5 mt-1 gap-2 rounded-b-md border-t border-[#E5E5E3] bg-secondary/40 px-5 py-3">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => handleOpenChange(false)}
            className="min-h-11 rounded-md border-[#E5E5E3] bg-card px-4 text-sm font-medium text-foreground hover:bg-secondary"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            disabled={isSubmitting || isOfflineBlocked}
            onClick={() => void handleConfirm()}
            className={cn(
              "min-h-11 rounded-md px-4 text-sm font-semibold",
              tone === "destructive"
                ? "bg-[#DC2626] text-white hover:bg-[#B91C1C]"
                : "bg-primary text-primary-foreground hover:bg-[#75171A]"
            )}
          >
            {isSubmitting && (
              <Loader2
                className="size-4 animate-spin"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
