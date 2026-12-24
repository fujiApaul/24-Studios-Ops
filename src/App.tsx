import { Button } from "@/components/ui/button";

export function App() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-md border bg-card p-6">
        <p className="section-kicker text-brand">24 Studios</p>
        <h1 className="font-display mt-1 text-2xl font-semibold">
          Studio Ops Ready
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Tailwind v4, editorial tokens, and shadcn/ui are wired up.
        </p>
        <Button className="mt-4">Phase 0 Verified</Button>
      </div>
    </main>
  );
}

export default App;