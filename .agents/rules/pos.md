---
trigger: glob
globs: "src/features/pos/**"
description: "24 Studios POS catalog tabs, multi-backdrop rules, bookings/deposits, per-head discounts, capped freebies, and checkout RPC rules."
---

# POS Module Rules — 24 Studios Ops

## Catalog Organization & Date Windows
- **Package tabs:** `solo_duo` (Solo to Duo) | `group` (Group) | `birthday` (Birthday) | `seasonal` (Seasonal). Hide the `Seasonal` tab when zero seasonal packages are active for `studio_today()`.
- **Add-on tabs:** `photo_session` (Photo Session) | `pax` (Pax) | `extra_prints` (Extra Prints) | `others` (Others), using `>= 44px` `+/-` quantity steppers.
- Filter active POS items (`packages`, `addons`, `backdrops`, `promotions`) by `is_active = true` AND studio date within `[available_from, available_until]` (or `[starts_at, ends_at]`).
- Each package tile displays price (`₱`), duration, pax range, backdrop allowance (`1 color`, `1–2 colors`, `All colors`, or themed), print counts (strips / polaroids / postcards), and `perks_summary`.

## Multi-Backdrop Selection (`order_backdrops`)
- Support selecting **multiple** backdrops per order (`solid` and `themed` types).
- Render exact `hex_color` swatches with `ring-1 ring-black/15`. Show an amber badge for `low` and disable `out` backdrops. Staff may toggle backdrop status via `update_backdrop_status`.
- If a package defines `allowed_backdrop_ids`, restrict selection to those backdrops unless the `Additional Backdrop Color` add-on is in the cart.
- If selected backdrops exceed `included_backdrops_limit` (when non-null), show an inline helper button: **"+ Add Additional Backdrop Color (₱100)"**.

## Bookings, Deposits & Studio Policies
- Support `booking_type`: `walk_in` (default, `session_at = now()`) vs. `booking` (shows `session_at` date/time picker and a one-tap `₱300 Reservation Fee` preset from `studio_settings.default_reservation_fee`).
- Include a `Total Pax` stepper and a compact collapsible policy reminder (*kids < 3 free · 1st pet free if leashed & diapered · extra companions charged ₱150*).
- Open `deposit` orders appear in `OpenDepositsTab` and settle remaining balances strictly through `record_order_payment`.
- Voids are **Admin-only**, require a non-empty `void_reason`, and call `void_order` (which frees any capped freebie slot).

## Promotions, Per-Head Discounts & Vouchers
- Allow **at most 1 monetary promo** (`percent_per_head`, `percent_order`, `fixed_amount`) per order, plus **any number** of `freebie_voucher` promos.
- For `percent_per_head` or any promo with `requires_id = true`: reveal `Eligible Heads` (`1..total_pax`) and require the `Valid ID Verified` checkbox. Preview formula: `ROUND(package_price * (eligible_heads / total_pax) * (discount_value / 100), 2)`.
- Display live remaining slots on capped `freebie_voucher` promos (e.g., `18/30 left`) and disable when exhausted or when `requires_paid_booking` isn't met.
- Provide a free-text `voucher_notes` input for variable/one-off vouchers.
- Expose `manual_discount_amount` **only** when `role === 'admin'`.

## Checkout Guardrails & Kanban Handoff
- Client-side totals are **display previews only**. Submit strictly via `create_pos_order` RPC and trust the returned totals.
- Default `Create Kanban task` from `studio_settings.auto_create_kanban_on_order`; server sets `scheduled_date` from `session_at` and `due_at` to `session_at + digital_delivery_sla_hours` (24h).
- Monitor online state via `src/lib/offline.ts`: show a red offline banner and disable Submit when offline.