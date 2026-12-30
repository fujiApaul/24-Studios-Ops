import {
  CalendarDays,
  Clock,
  Columns3,
  FileText,
  Layers,
  LayoutGrid,
  ReceiptText,
  Settings,
  Sun,
  Tag,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "@/lib/supabase";

export type NavSection = "Studio" | "Workspace" | "Team" | "Administration";

export interface AppRouteConfig {
  path: string;
  label: string;
  icon: LucideIcon;
  allowedRoles: readonly UserRole[];
  navRoles: readonly UserRole[];
  sectionByRole: Partial<Record<UserRole, NavSection>>;
  kicker: string;
  title: string;
  subtitle: string;
  phase: string;
  highlights: readonly string[];
}

export const NAV_SECTION_ORDER: Record<UserRole, readonly NavSection[]> = {
  admin: ["Studio", "Team", "Administration"],
  staff: ["Workspace", "Team"],
};

export const APP_ROUTES: readonly AppRouteConfig[] = [
  {
    path: "/dashboard",
    label: "Dashboard",
    icon: LayoutGrid,
    allowedRoles: ["admin"],
    navRoles: ["admin"],
    sectionByRole: { admin: "Studio" },
    kicker: "OVERVIEW",
    title: "Studio Dashboard",
    subtitle: "Revenue, cash collections, shoot output, and labor insights.",
    phase: "Phase 5",
    highlights: [
      "Booked sales vs. collected cash KPIs powered by get_dashboard_summary",
      "Daily revenue trend, booking split, and payment method breakdown",
      "Top packages, add-ons, backdrop usage swatches, and promo redemptions",
      "Staff task output and estimated labor cost vs. revenue",
    ],
  },
  {
    path: "/today",
    label: "Today",
    icon: Sun,
    allowedRoles: ["admin", "staff"],
    navRoles: ["admin", "staff"],
    sectionByRole: { admin: "Studio", staff: "Workspace" },
    kicker: "DAILY BRIEF",
    title: "Today at 24 Studios",
    subtitle: "Your shift clock, assigned studio routines, and active shoots.",
    phase: "Phase 4",
    highlights: [
      "One-tap Clock In / Clock Out card with live elapsed shift timer",
      "Today's scheduled shift details and role assignment",
      "Assigned Today & Overdue daily routines and shoot cards",
      "Quick access to POS checkout and open deposit settlements",
    ],
  },
  {
    path: "/pos",
    label: "POS",
    icon: ReceiptText,
    allowedRoles: ["admin", "staff"],
    navRoles: ["admin", "staff"],
    sectionByRole: { admin: "Studio", staff: "Workspace" },
    kicker: "FRONT DESK",
    title: "Point of Sale",
    subtitle: "Record walk-ins, bookings, deposits, add-ons, and promotions.",
    phase: "Phase 2",
    highlights: [
      "Package tabs (Solo to Duo, Group, Birthday, Seasonal) and add-on steppers",
      "Multi-select solid & themed backdrops with stock status guards",
      "Walk-in vs. Confirmed Booking with ₱300 default reservation fee",
      "Server-verified promos, open deposits tab, and offline submit guard",
    ],
  },
  {
    path: "/kanban",
    label: "Kanban",
    icon: Columns3,
    allowedRoles: ["admin", "staff"],
    navRoles: ["admin", "staff"],
    sectionByRole: { admin: "Studio", staff: "Workspace" },
    kicker: "WORKFLOW",
    title: "Kanban Board",
    subtitle: "Coordinate recurring routines, ops assignments, and shoot orders.",
    phase: "Phase 4",
    highlights: [
      "Active columns (To Do, In Progress, Ready / Review) with status or employee views",
      "Idempotent Load Today's Routines powered by spawn_daily_tasks()",
      "POS-linked shoot cards with backdrop dots, editing badge, and 24h Drive SLA",
      "Desktop drag-and-drop plus mobile tap-to-move buttons and Completed Log",
    ],
  },
  {
    path: "/attendance",
    label: "Attendance",
    icon: Clock,
    allowedRoles: ["admin", "staff"],
    navRoles: ["admin", "staff"],
    sectionByRole: { admin: "Team", staff: "Team" },
    kicker: "TIME & ROSTER",
    title: "Attendance & Clock",
    subtitle: "Server-timestamped punches, history, and daily-rate credits.",
    phase: "Phase 3",
    highlights: [
      "Server-stamped clock_in and clock_out with open-shift guardrails",
      "Split-shift consolidation into a single daily credit per work_date",
      "Personal attendance log history for staff accounts",
      "Admin Attendance Overrides grid for leave, half-day, and holiday multipliers",
    ],
  },
  {
    path: "/shifts",
    label: "Shifts",
    icon: CalendarDays,
    allowedRoles: ["admin", "staff"],
    navRoles: ["admin", "staff"],
    sectionByRole: { admin: "Team", staff: "Team" },
    kicker: "SCHEDULING",
    title: "Weekly Shifts",
    subtitle: "Planned studio coverage and upcoming staff duty rosters.",
    phase: "Phase 3",
    highlights: [
      "Weekly shift schedule grid across active team members",
      "Role tags, shift windows, and coverage notes",
      "Scoped personal shift view for staff accounts",
    ],
  },
  {
    path: "/payroll",
    label: "Payroll",
    icon: Wallet,
    allowedRoles: ["admin"],
    navRoles: ["admin"],
    sectionByRole: { admin: "Team" },
    kicker: "COMPENSATION",
    title: "Daily-Rate Payroll",
    subtitle: "Cutoff previews, adjustments, finalized snapshots, and CSV export.",
    phase: "Phase 5",
    highlights: [
      "Cutoff presets (1st–15th, 16th–End, custom) via compute_payroll_preview",
      "Effective-date bonuses, overtime, commissions, and deductions",
      "Immutable finalized payroll_run_items snapshots blocked on open logs",
      "One-click CSV export for payroll payout records",
    ],
  },
  {
    path: "/payslips",
    label: "My Payslips",
    icon: FileText,
    allowedRoles: ["admin", "staff"],
    navRoles: ["staff"],
    sectionByRole: { staff: "Team" },
    kicker: "COMPENSATION",
    title: "My Payslips",
    subtitle: "Read-only summary of your finalized payroll cutoffs.",
    phase: "Phase 5",
    highlights: [
      "View finalized cutoff periods, paid days, and rate snapshots",
      "Breakdown of base pay, additions, deductions, and estimated net pay",
      "Protected by RLS so staff only see their own finalized payslips",
    ],
  },
  {
    path: "/catalog",
    label: "Catalog & Backdrops",
    icon: Layers,
    allowedRoles: ["admin"],
    navRoles: ["admin"],
    sectionByRole: { admin: "Administration" },
    kicker: "MENU & INVENTORY",
    title: "Catalog & Backdrops",
    subtitle: "Manage packages, add-ons, solid/themed backdrops, and availability.",
    phase: "Phase 2",
    highlights: [
      "Configure studio packages, print inclusions, duration, and pax limits",
      "Organize add-ons across photo session, pax, extra prints, and others",
      "Track solid and themed backdrop swatches with live stock statuses",
      "Seasonal date windows with soft-delete (is_active) controls only",
    ],
  },
  {
    path: "/promotions",
    label: "Promotions",
    icon: Tag,
    allowedRoles: ["admin"],
    navRoles: ["admin"],
    sectionByRole: { admin: "Administration" },
    kicker: "DISCOUNTS & PERKS",
    title: "Promotions & Vouchers",
    subtitle: "Configure per-head discounts, fixed promos, and capped freebies.",
    phase: "Phase 2",
    highlights: [
      "Create percent_per_head, percent_order, fixed_amount, and freebie vouchers",
      "Set ID verification and paid-booking eligibility flags",
      "Enforce redemption caps with live remaining counts from orders",
    ],
  },
  {
    path: "/admin/staff",
    label: "Staff & Access",
    icon: Users,
    allowedRoles: ["admin"],
    navRoles: ["admin"],
    sectionByRole: { admin: "Administration" },
    kicker: "ADMINISTRATION",
    title: "Staff & Access",
    subtitle: "Activate invited staff accounts, manage roles, and set daily rates.",
    phase: "Phase 1 — Admin Setup",
    highlights: [
      "Activate or deactivate staff profiles created via Supabase Auth",
      "Assign admin or staff roles with RLS-enforced privilege boundaries",
      "Maintain daily_rate figures used in payroll cutoff previews",
    ],
  },
  {
    path: "/admin/settings",
    label: "Settings",
    icon: Settings,
    allowedRoles: ["admin"],
    navRoles: ["admin"],
    sectionByRole: { admin: "Administration" },
    kicker: "STUDIO CONFIG",
    title: "Studio Settings",
    subtitle: "Default booking fees, delivery SLA, and attendance thresholds.",
    phase: "Phase 1 — Admin Setup",
    highlights: [
      "Studio identity, Asia/Manila timezone, and PHP currency defaults",
      "Default ₱300 reservation deposit and 24-hour digital delivery SLA",
      "Half-day / full-day hour thresholds and POS Kanban auto-create toggle",
    ],
  },
];

export function getNavGroupsForRole(role: UserRole): {
  section: NavSection;
  items: AppRouteConfig[];
}[] {
  const sections = NAV_SECTION_ORDER[role];

  return sections
    .map((section) => ({
      section,
      items: APP_ROUTES.filter(
        (route) =>
          route.navRoles.includes(role) && route.sectionByRole[role] === section
      ),
    }))
    .filter((group) => group.items.length > 0);
}
