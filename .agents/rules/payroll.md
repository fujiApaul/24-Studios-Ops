---
trigger: glob
globs: "src/features/attendance/**,src/features/payroll/**"
description: "Server-timestamped clock-in/out, daily-rate attendance credit rules, overrides, cutoff finalization, and RBAC."
---

# Attendance & Daily-Rate Payroll Rules — 24 Studios Ops

## Time Clock Integrity (`time_logs`)
- Staff clock in/out **strictly** via `clock_in(p_source)` and `clock_out(p_break_mins)` RPCs. Never send client timestamps (`new Date()`) as authoritative punch times.
- `uniq_open_time_log` enforces at most one open shift per employee.
- If an employee has an unclosed `time_logs` row from a prior `work_date`, display a prominent warning banner instructing Admin to close it—never silently hide or auto-close it.
- Admin edits to `time_logs` must preserve an audit trail in `admin_note`, `edited_by`, and `edited_at`.

## Daily-Rate Credit Calculation
- Payroll is **daily-rate**, never hourly billing.
- **Split-shift protection:** `get_daily_attendance_summary` groups all logs by `(user_id, work_date)` and sums closed durations minus `break_mins` (clamped `>= 0`). Two punches on the same date count toward **one** day credit, never two.
- Credit precedence per `(user_id, work_date)`:
  1. `attendance_overrides` row (`day_credit`, `multiplier`, `status`) if present.
  2. Worked minutes `>= studio_settings.full_day_min_hours * 60` -> `1.00` day (`multiplier = 1.00`).
  3. Worked minutes `>= studio_settings.half_day_min_hours * 60` -> `0.50` day (`multiplier = 1.00`).
  4. Otherwise -> `0.00` day.

## Payroll Preview, Adjustments & Finalization
- Always source cutoff figures from `compute_payroll_preview(p_start, p_end)` and persist snapshots via `finalize_payroll_run(p_start, p_end, p_notes)`.
- Cutoff UI presets: `1st–15th`, `16th–End`, `Last 7 Days`, and custom date range.
- In `payroll_adjustments`, `amount` is always strictly positive (`> 0`); `type` determines sign:
  - **Additions:** `bonus`, `overtime`, `commission`, `holiday_premium`.
  - **Deductions:** `late_deduction`, `cash_advance`, `other_deduction`.
- **Finalization block:** Disable `Finalize Cutoff` (and expect RPC rejection) whenever `open_logs_count > 0` in `[period_start, period_end]`.
- Finalized `payroll_run_items` freeze `daily_rate_snapshot`; never recompute finalized runs from current `profiles.daily_rate`.
- Provide one-click CSV export on Attendance and Payroll runs using `src/lib/format.ts` with `tabular-nums` alignment in tables.

## RBAC Boundaries
- **Staff:** View own clock history, own `shifts`, own `attendance_overrides`, own `payroll_adjustments`, and own **finalized** `payroll_run_items` (`MyPayslipsPage`). Never query or display other employees' rates or pay.
- **Admin:** Full Weekly Shift Grid, Attendance Overrides Grid, Adjustments Dialog, Draft Preview, Finalization, and CSV Export.