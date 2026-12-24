import { Loader2 } from "lucide-react";

export function AuthLoadingScreen() {
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-background px-4">
      <div className="flex flex-col items-center gap-4 text-center">
        <img
          src="/icons/logo-mark.svg"
          alt="24 Studios"
          className="size-12 object-contain"
        />
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2
            className="size-4 animate-spin text-brand"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="text-[11px] font-semibold tracking-[0.14em] uppercase">
            Loading Studio Ops
          </span>
        </div>
      </div>
    </main>
  );
}
