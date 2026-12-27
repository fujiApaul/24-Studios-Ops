# AGENTS.md — 24 Studios Ops

## Source of Truth
- `SPEC.md` is the authoritative product, database, and phase contract. Read only the sections relevant to the active phase.
- Scoped rules live in `.agents/rules/` and load automatically by path/topic. Follow them strictly.

## Stack Invariants
- **Frontend:** React + Vite + TypeScript (`strict: true`), static SPA (no SSR, no Next.js APIs).
- **UI:** Tailwind CSS v4 (`@tailwindcss/vite`, `@import "tailwindcss";`, `tw-animate-css`) + `shadcn/ui` (Radix primitives, `lucide-react`, `sonner` for toasts).
- **Data / Tables / Charts / DnD:** Supabase JS client (`src/lib/supabase.ts` typed with `src/lib/database.types.ts`), `@tanstack/react-table`, `recharts`, `@dnd-kit/core`.
- **PWA & Hosting:** `vite-plugin-pwa` (`registerType: 'prompt'`), Cloudflare Pages (`dist/` + `public/_redirects`).

## Non-Negotiable Security & Business Rules
1. **No privileged keys on the client:** Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` may exist in frontend code. Never reference `service_role`.
2. **RLS & RPCs are authoritative:** Never rely on UI hiding for RBAC. Never compute authoritative POS totals, promo/per-head discounts, redemption quotas, `clock_in`/`clock_out` timestamps, `work_date`, or payroll figures in React—always call the Postgres RPCs defined in `SPEC.md`.
3. **Soft deletes & snapshots only:** Never hard-delete employees, catalog items, backdrops, promotions, templates, or orders.
4. **Offline safety:** Never cache Supabase API requests in the PWA service worker. POS checkout must block submission when offline.
5. **Locale & Theme:** Currency is PHP (`₱`) formatted via `src/lib/format.ts`; studio timezone is `Asia/Manila` (UTC+8); **Light Mode only** (no dark mode toggle or `dark:` classes). Primary interactive controls (`bg-primary`) use Aperture Crimson `#8F1D21` (hover `#75171A`), primary ink/text stays `#111111`, and destructive actions use `#DC2626`.

## Repo & Workflow Rules
- Organize code by feature under `src/features/<module>/` matching `SPEC.md` §7. Shared primitives go in `src/components/ui/` and `src/lib/`.
- Do not invent database columns or RPC parameters—verify every field against `src/lib/database.types.ts` and `supabase/migrations/`.
- Build **one phase or vertical slice at a time**. Do not refactor unrelated modules.
- Before finishing any task, run `npm run build` (and `npx tsc --noEmit` if not included in `build`) and fix all TypeScript or bundling errors.