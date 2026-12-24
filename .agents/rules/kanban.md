---
trigger: glob
globs: "src/features/kanban/**,src/features/today/**"
description: "Hybrid Daily + Shoot Kanban board columns, shoot_stage sync, recurring routines, Completed Log, and mobile ergonomics."
---

# Hybrid Kanban & Staff Today Rules — 24 Studios Ops

## Board Model (`tasks` & `task_templates`)
- One shared active board for `daily`, `ops`, and `shoot` tasks with three active columns:
  - `todo` (To Do) -> `in_progress` (In Progress) -> `ready_review` (Ready / Review).
- Completed tasks (`status = 'done'`) do **not** render in active columns; display them in `CompletedTasksLogPage` (`status = 'done' ORDER BY completed_at DESC`, paginated 25/page) alongside a **Daily Progress Strip** (e.g., `Alex: 5/6 daily · 3 shoots`).
- View toggle: **By Employee** (swimlanes — default on desktop/tablet) or **By Status** (columns).
- Top filter strips:
  - **Schedule:** `Today` (default: `scheduled_date <= studio_today()`, flagging past dates with an amber `Overdue` badge) | `Upcoming` | `All Active`.
  - **Type:** `All` | `Daily / Ops` | `Shoots`.
  - **Assignee:** `All` | each active staff member | `Unassigned`.

## Shoot Stage Sync vs. Daily/Ops Cards
- Only `task_type = 'shoot'` may carry a non-null `shoot_stage` (`queued`, `shooting`, `editing`, `printing_qa`, `ready_pickup`). Always pass `p_shoot_stage: null` for `daily`/`ops` tasks.
- When updating a `shoot` card's stage via `move_task_status`, column sync is server-enforced:
  - `queued` -> `todo`
  - `shooting` | `editing` | `printing_qa` -> `in_progress`
  - `ready_pickup` -> `ready_review`
  - Moving to `done` sets `completed_at = now()` while preserving the last `shoot_stage`.
- Shoot cards must display: `ORD-...` badge, backdrop color dots (`ring-1 ring-black/15`), print/perk summary, editing badge (when an add-on has `requires_editing = true`), 24h Google Drive `due_at` countdown, and a one-tap `shoot_stage` stepper.

## Recurring Routines & Claiming
- Header actions: **Load Today's Routines** (calls `spawn_daily_tasks()`, idempotent via `uniq_template_scheduled_date`, available to all active users), **Manage Routines** (Admin-only `TaskTemplatesDialog`), and **New Task** (Admin-only in V1).
- Staff may claim unassigned active cards via `claim_unassigned_task(p_task_id)` and move their own assigned cards via `move_task_status(...)`. Staff cannot edit, reassign, archive, or move another employee's card.

## Mobile & Staff Today Ergonomics
- Desktop supports `@dnd-kit/core` drag-and-drop; **mobile must always render explicit `>= 44px` tap-to-move buttons** (`Claim`, `Start`, `For Review`, `Done`) and a tap-to-advance `shoot_stage` pill.
- `src/features/today/` (`Staff Today` home) combines the employee's `ClockCard`, today's shift, and a compact list of their assigned `Today + Overdue` tasks with one-tap status actions.