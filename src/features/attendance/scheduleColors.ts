export type ScheduleColorKey =
  | "slate_blue"
  | "forest_teal"
  | "warm_ochre"
  | "muted_plum"
  | "terracotta"
  | "indigo"
  | "olive_sage"
  | "deep_rose";

export interface ScheduleColorSwatch {
  key: ScheduleColorKey;
  label: string;
  accent: string;
  bg: string;
  border: string;
  text: string;
}

/**
 * Curated 8-color editorial palette for Weekly Shifts.
 * Explicit hex values are shared across DOM cards, Timetable blocks,
 * color pickers, and pure HTML5 <canvas> PNG/PDF exports.
 * Distinct from Danger Red (#DC2626) and Aperture Crimson (#8F1D21).
 */
export const STUDIO_SCHEDULE_PALETTE: readonly ScheduleColorSwatch[] = [
  {
    key: "slate_blue",
    label: "Slate Blue",
    accent: "#2563EB",
    bg: "#EFF6FF",
    border: "#BFDBFE",
    text: "#1E40AF",
  },
  {
    key: "forest_teal",
    label: "Forest Teal",
    accent: "#0D9488",
    bg: "#F0FDFA",
    border: "#99F6E4",
    text: "#115E59",
  },
  {
    key: "warm_ochre",
    label: "Warm Ochre",
    accent: "#D97706",
    bg: "#FFFBEB",
    border: "#FDE68A",
    text: "#92400E",
  },
  {
    key: "muted_plum",
    label: "Muted Plum",
    accent: "#7C3AED",
    bg: "#F5F3FF",
    border: "#DDD6FE",
    text: "#5B21B6",
  },
  {
    key: "terracotta",
    label: "Terracotta",
    accent: "#C2410C",
    bg: "#FFF7ED",
    border: "#FED7AA",
    text: "#9A3412",
  },
  {
    key: "indigo",
    label: "Indigo",
    accent: "#4F46E5",
    bg: "#EEF2FF",
    border: "#C7D2FE",
    text: "#3730A3",
  },
  {
    key: "olive_sage",
    label: "Olive Sage",
    accent: "#4D7C0F",
    bg: "#F7FEE7",
    border: "#D9F99D",
    text: "#3F6212",
  },
  {
    key: "deep_rose",
    label: "Deep Rose",
    accent: "#BE185D",
    bg: "#FDF2F8",
    border: "#FBCFE8",
    text: "#9D174D",
  },
] as const;

export function isScheduleColorKey(
  value: string | null | undefined
): value is ScheduleColorKey {
  if (!value) return false;
  return STUDIO_SCHEDULE_PALETTE.some((swatch) => swatch.key === value);
}

export function getScheduleColorByKey(
  key: ScheduleColorKey
): ScheduleColorSwatch {
  return (
    STUDIO_SCHEDULE_PALETTE.find((swatch) => swatch.key === key) ??
    STUDIO_SCHEDULE_PALETTE[0]
  );
}

/**
 * Deterministic fallback hash from a user UUID into the 8-color palette
 * so Admin Team Schedule and Staff My Schedule always match when NULL.
 */
function hashUserIdToPaletteIndex(userId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < userId.length; i++) {
    hash ^= userId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % STUDIO_SCHEDULE_PALETTE.length;
}

export function resolveStaffScheduleColor(
  userId: string,
  scheduleColor: string | null | undefined
): ScheduleColorSwatch {
  if (isScheduleColorKey(scheduleColor)) {
    return getScheduleColorByKey(scheduleColor);
  }
  return STUDIO_SCHEDULE_PALETTE[hashUserIdToPaletteIndex(userId)];
}
