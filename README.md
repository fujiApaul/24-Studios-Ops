# 24 Studios Ops

Internal operations management application for **24 Studios**, a self-photo studio in Santa Maria, Bulacan, Philippines. Designed as a single responsive web app for desktop, tablet, Android, and iOS—covering front-desk sales, bookings, studio tasks, inventory, payroll, and staff access.

> **Status:** Phase 0 (Foundation) complete · Private internal repository

## Core Modules

Planned across structured implementation phases:

- **Dashboard:** Daily sales KPIs, completed sessions, open/urgent tasks, low-stock alerts, revenue trends, payment method breakdown, and recent transactions.
- **Point of Sale (POS):** Catalog selection across packages, add-ons, backdrops, and promo codes; quantity steppers; Cash, GCash, and Bank Transfer checkout; voiding via audited RPC (`void_order`).
- **Bookings:** Session tracking and walk-in vs. scheduled order workflows.
- **Kanban & Daily Routines:** Four-column studio task board (`To Do`, `In Progress`, `Waiting / Review`, `Done`) paired with checkable opening and closing studio checklists.
- **Inventory:** Stock tracking and low-stock alert thresholds for studio consumables and supplies.
- **Payroll:** Daily-rate staff payroll calculations tied to active staff profiles.
- **Staff & Access:** Role-based access control (`admin` / `staff`) and activation gate (`PendingActivationPage`) for newly created accounts.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite 8 (`@/` path alias via `import.meta.dirname`) |
| Styling & UI | Tailwind CSS v4, shadcn/ui (Radix-based, `Nova` preset), Lucide icons |
| Routing | `react-router-dom` with SPA fallback on Cloudflare Pages |
| Backend & Database | Supabase (PostgreSQL, Auth, Row-Level Security, RPC functions) |
| Mobile / Installability | Responsive mobile-first layout; `vite-plugin-pwa` planned for Phase 6 |
| Hosting | Cloudflare Pages (deployed from private GitHub repo) |

## Design System

Minimal editorial aesthetic built around high contrast, flat bordered cards, and tabular numerals for Philippine Peso (`₱`) values:

- **Canvas Background:** `#F8F8F7` (paper neutral)
- **Card Surface:** `#FFFFFF` with `1px` `#E5E5E3` border and `6px` border radius
- **Primary Action & Accent:** `#8F1D21` (*Aperture Crimson*, hover `#75171A`) for primary buttons, active tabs/underlines, switches, checkboxes, focus rings, section kickers, and active indicators
- **Primary Ink:** `#111111` for headings, body text, and tabular numerals
- **Destructive / Danger:** `#DC2626` for destructive actions (e.g., `Void Order`) and validation errors
- **Typography:** *Playfair Display* for page headings; *Plus Jakarta Sans* for UI copy, metadata, and tabular numerals
- **Brand & App Icons:** `logo-mark.svg`, `logo-lockup.svg`, and RealFaviconGenerator favicon/PWA suite in `public/icons/`

## Project Structure

```text
24-Studios-Ops/
├── .agents/
│   └── rules/                   # Project & Supabase RLS rules (incl. supabase-rls.md)
├── docs/
│   └── mockups/                 # Reference UI screenshots (pos.png, kanban.png, dashboard.png)
├── public/
│   ├── _redirects               # Cloudflare Pages SPA fallback rule
│   └── icons/                   # App favicons, touch icons, logo-mark.svg, logo-lockup.svg
├── src/
│   ├── lib/
│   │   ├── database.types.ts    # Generated Supabase TypeScript definitions
│   │   └── supabase.ts          # Typed Supabase client (Phase 1)
│   ├── App.tsx
│   └── index.css                # Tailwind v4 theme tokens & base layers
├── supabase/
│   ├── migrations/
│   │   └── 0001_init.sql        # Schema, RLS policies, triggers, and RPC functions
│   └── seed.sql                 # Initial studio catalog & routine seed data
├── AGENTS.md                    # Agent workflow guidelines
├── BUILD_CHECKLIST.md           # Phase-by-phase delivery checklist
├── SPEC.md                      # Full product specification
├── index.html
├── vite.config.ts
├── tsconfig.json
└── tsconfig.app.json
```

## Local Setup

### Prerequisites

- Node.js (LTS) and npm
- Access to the private `24-Studios-Ops` repository and the **24 Studios Internal** Supabase project

### 1. Install Dependencies

```powershell
npm install
```

### 2. Configure Environment Variables

Create `.env.local` in the project root (ignored by Git via `*.local`):

```env
VITE_SUPABASE_URL=[https://uzbaunhykamtjtpasuxv.supabase.co](https://uzbaunhykamtjtpasuxv.supabase.co)
VITE_SUPABASE_ANON_KEY=your-supabase-publishable-or-anon-key
```

> **Note:** Supabase's Connect modal labels newer public keys as `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`). Keep the `sb_publishable_...` value on the right side, and name the variable `VITE_SUPABASE_ANON_KEY` to match `SPEC.md`, `AGENTS.md`, and `.agents/rules/supabase-rls.md`. Never commit `.env.local` or use a `service_role` / secret key in the frontend.

### 3. Run the Dev Server

```powershell
npm run dev
```

Open `http://localhost:5173`.

## Supabase Setup & Type Generation

- **Project:** `24 Studios Internal`
- **Project Ref:** `uzbaunhykamtjtpasuxv`
- **Schema (`supabase/migrations/0001_init.sql`):** 19 tables, Row-Level Security (RLS) policies, profile trigger, and 14 RPC functions (including patched `void_order`).
- **Seed Data (`supabase/seed.sql`):** 15 packages, 13 add-ons, 17 backdrops, 5 promos, and 5 routines.

### Auth & User Activation

1. **Public sign-ups are disabled** in Supabase Authentication settings.
2. Accounts are created manually under **Authentication → Users** (with **Auto Confirm User** checked when skipping email verification).
3. On user creation, a trigger inserts a `public.profiles` row with `role = 'staff'`, `daily_rate = 0`, and `is_active = false`.
4. RLS policies check `is_active_user()`, blocking unactivated accounts from reading studio data until an Admin activates them in **Staff & Access** (or bootstraps the first Admin via SQL Editor):

```sql
UPDATE public.profiles
SET role = 'admin', is_active = true
WHERE email = 'your-admin-email@example.com';
```

### Regenerating Database Types

Whenever you apply a migration in Supabase, regenerate `src/lib/database.types.ts` (use `-Encoding utf8` on Windows PowerShell so Vite parses the file cleanly):

```powershell
npx supabase login
npx supabase gen types typescript --remote=uzbaunhykamtjtpasuxv | Set-Content -Path src/lib/database.types.ts -Encoding utf8
```

## Scripts

```powershell
npm run dev       # Start local Vite dev server
npm run build     # Type-check (tsc -b) and build production bundle to dist/
npm run preview   # Preview the production dist/ build locally
```

## Deployment (Cloudflare Pages)

- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Environment variables:** Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the Cloudflare Pages project settings.
- **SPA Routing:** `public/_redirects` is copied into `dist/_redirects` during builds so deep links and refreshes resolve to `index.html`:

```text
/* /index.html 200
```

## Mobile Access (PWA)

The app is delivered over HTTPS from Cloudflare Pages rather than an app store listing:

- **Android (Chrome / Samsung Internet):** Supports home-screen installation via browser install prompt / menu.
- **iOS / iPadOS (Safari):** Install via **Share → Add to Home Screen** for full-screen launch with the 24 Studios icon.

*(Offline caching, service worker, and manifest generation via `vite-plugin-pwa` are scheduled for Phase 6.)*

## Development Guidelines

- Consult `SPEC.md`, `AGENTS.md`, `.agents/rules/`, and `BUILD_CHECKLIST.md` before starting each build phase.
- Use `src/lib/database.types.ts` and the project's RPC functions for mutations rather than bypassing RLS or duplicating business logic in the client.
- Verify `git status` and run `npm run build` before committing; confirm `.env.local` never appears as staged or untracked.

## Roadmap

- [x] **Phase 0:** Vite/React/TS scaffold, Tailwind v4 tokens, shadcn/ui (`Nova`), favicons & SVG logos, Supabase schema/seed/auth/types, `public/_redirects`.
- [x] **Design References:** Save `pos.png`, `kanban.png`, and `dashboard.png` mockups in `docs/mockups/`.
- [ ] **Phase 1+:** Core app shell, authentication flow, `PendingActivationPage`, and operational modules.
- [ ] **Phase 6:** PWA manifest & service worker integration (`vite-plugin-pwa`).