---
trigger: glob
globs: "src/**/*.{tsx,ts,css}"
description: "24 Studios Ops visual tokens, editorial monochrome + crimson aesthetic, typography, and responsive layout rules."
---

# Design System — 24 Studios Ops

## Visual Direction
- **Theme:** High-contrast editorial monochrome surfaces (paper canvas + jet black `#111111` ink + crisp `1px` grid lines) paired with **Aperture Crimson** (`#8F1D21`) for primary interactive controls and brand accents.
- **Light Mode ONLY:** Do not add dark mode toggles, theme switchers, or `dark:*` utility classes.
- **Flat & Sharp:** Prefer `shadow-none` (or `shadow-xs` only on popovers/dialogs), crisp `border` (`1px`), and `--radius: 0.375rem` (`rounded-md`). Avoid heavy gradients, glassmorphism, or rounded pill-heavy consumer styling.

## Color Usage Rules
- **Surfaces:** Page background `bg-background` (`#F8F8F7`), cards/modals `bg-card` (`#FFFFFF`), secondary chips/table headers `bg-secondary` (`#F1F1EF`).
- **Primary Actions (`bg-primary text-primary-foreground`):** Aperture Crimson (`#8F1D21`, hover `#75171A`) for primary buttons (`Complete Order`, `Clock In`, `Save`, `Finalize Cutoff`), checked switches/checkboxes, active tabs/underlines, focus rings, and key highlights. Keep Jet Black (`#111111`) strictly for headings, body ink, and tabular numerals.
- **Brand Accent (`brand` / `#8F1D21`):** Shares Aperture Crimson with primary controls for active sidebar/bottom-nav indicators, seasonal/promo badges, section kickers, and active tab underlines.
- **Semantic Status Tokens (do not confuse with brand/primary crimson `#8F1D21`):**
  - **Success (`status-success` / emerald):** `Paid`, `Clocked In`, `Available`, `Done`
  - **Warning (`status-warning` / amber):** `Deposit`, `Low Stock`, `Overdue`, `Pending`
  - **Danger (`destructive` / `#DC2626` bright red):** `Voided`, `Out of Stock`, `Offline`, validation errors, and destructive actions like `Void Order`
- **Backdrop Swatches (POS & Kanban):** Always render the exact database `hex_color` inside a swatch tile/dot with a `ring-1 ring-black/15` border so `White` (`#FFFFFF`) and `Light Gray` remain clearly visible on white cards.

## Typography
- **UI & Data (`font-sans`):** `Plus Jakarta Sans` (fallback `Inter`, `system-ui`). Use uppercase `tracking-wider text-[11px] font-semibold text-muted-foreground` for section labels and table headers to echo the studio rate cards.
- **Display Accent (`font-display`):** `Playfair Display` (regular or italic) reserved **strictly** for the Login brand header and top-level `<h1>` page titles. Never use serif inside buttons, POS tiles, Kanban cards, or table cells.
- **Numeric Alignment:** Always apply `tabular-nums` to peso amounts (`₱`), order numbers, elapsed shift timers, worked hours, and payroll columns.

## Responsive & Touch Ergonomics
- **Touch targets:** All POS package tiles, add-on `+/-` steppers, backdrop swatches, clock-in buttons, and mobile Kanban move buttons must be at least `min-h-11` (`44px`).
- **Mobile Portrait (`< 768px`):** Fixed bottom navigation bar (4–5 tabs max), stacked cards, explicit tap-to-move status buttons on Kanban cards (do not rely on touch drag-and-drop).
- **Tablet Landscape (`768px–1279px`):** Collapsible left rail; POS uses a 2-column layout (scrollable catalog tabs left, sticky cart & promo panel right).
- **Desktop (`>= 1280px`):** Persistent left sidebar (`w-60`) with the `24` aperture mark at top; Admin tables and Kanban swimlanes maximize horizontal density without horizontal page overflow.

## Component Conventions
- Use `shadcn/ui` primitives from `src/components/ui/` and `lucide-react` icons (`strokeWidth={1.75}`).
- Use `sonner` (`toast.success`, `toast.error`) for RPC feedback—never `window.alert` or `window.confirm`.
- Show explicit loading skeletons/spinners on async reads and disable submit buttons while an RPC mutation is pending.