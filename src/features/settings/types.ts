import type { StudioSettings } from "@/lib/supabase";

export interface SettingsFormState {
  studioName: string;
  defaultReservationFee: string;
  digitalDeliverySlaHours: string;
  autoCreateKanbanOnOrder: boolean;
  halfDayMinHours: string;
  fullDayMinHours: string;
}

export interface ParsedSettingsPayload {
  studioName: string;
  defaultReservationFee: number;
  digitalDeliverySlaHours: number;
  autoCreateKanbanOnOrder: boolean;
  halfDayMinHours: number;
  fullDayMinHours: number;
}

export type SettingsValidationResult =
  | { valid: true; parsed: ParsedSettingsPayload }
  | { valid: false; error: string };

export function toSettingsFormState(row: StudioSettings): SettingsFormState {
  return {
    studioName: row.studio_name,
    defaultReservationFee: Number(row.default_reservation_fee).toFixed(2),
    digitalDeliverySlaHours: String(row.digital_delivery_sla_hours),
    autoCreateKanbanOnOrder: row.auto_create_kanban_on_order,
    halfDayMinHours: Number(row.half_day_min_hours).toFixed(2),
    fullDayMinHours: Number(row.full_day_min_hours).toFixed(2),
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function validateSettingsForm(
  form: SettingsFormState
): SettingsValidationResult {
  const studioName = form.studioName.trim();
  if (studioName.length === 0) {
    return { valid: false, error: "Studio name cannot be blank." };
  }

  const fee = Number(form.defaultReservationFee);
  if (
    form.defaultReservationFee.trim().length === 0 ||
    !Number.isFinite(fee) ||
    fee < 0
  ) {
    return {
      valid: false,
      error: "Default reservation deposit must be ₱0.00 or higher.",
    };
  }

  const slaRaw = Number(form.digitalDeliverySlaHours);
  if (
    form.digitalDeliverySlaHours.trim().length === 0 ||
    !Number.isFinite(slaRaw) ||
    !Number.isInteger(slaRaw) ||
    slaRaw < 1 ||
    slaRaw > 168
  ) {
    return {
      valid: false,
      error: "Digital delivery SLA must be a whole number between 1 and 168 hours.",
    };
  }

  const half = Number(form.halfDayMinHours);
  const full = Number(form.fullDayMinHours);
  if (
    form.halfDayMinHours.trim().length === 0 ||
    !Number.isFinite(half) ||
    half <= 0
  ) {
    return {
      valid: false,
      error: "Half-day minimum hours must be greater than 0.",
    };
  }

  if (
    form.fullDayMinHours.trim().length === 0 ||
    !Number.isFinite(full) ||
    full <= half ||
    full > 24
  ) {
    return {
      valid: false,
      error:
        "Full-day minimum hours must be greater than half-day hours and at most 24.",
    };
  }

  return {
    valid: true,
    parsed: {
      studioName,
      defaultReservationFee: round2(fee),
      digitalDeliverySlaHours: slaRaw,
      autoCreateKanbanOnOrder: form.autoCreateKanbanOnOrder,
      halfDayMinHours: round2(half),
      fullDayMinHours: round2(full),
    },
  };
}

export function isSettingsDirty(
  form: SettingsFormState,
  saved: StudioSettings
): boolean {
  if (form.studioName.trim() !== saved.studio_name.trim()) return true;
  if (form.autoCreateKanbanOnOrder !== saved.auto_create_kanban_on_order) {
    return true;
  }

  const fee = Number(form.defaultReservationFee);
  if (
    form.defaultReservationFee.trim().length === 0 ||
    !Number.isFinite(fee) ||
    round2(fee) !== round2(Number(saved.default_reservation_fee))
  ) {
    return true;
  }

  const sla = Number(form.digitalDeliverySlaHours);
  if (
    form.digitalDeliverySlaHours.trim().length === 0 ||
    !Number.isFinite(sla) ||
    sla !== saved.digital_delivery_sla_hours
  ) {
    return true;
  }

  const half = Number(form.halfDayMinHours);
  if (
    form.halfDayMinHours.trim().length === 0 ||
    !Number.isFinite(half) ||
    round2(half) !== round2(Number(saved.half_day_min_hours))
  ) {
    return true;
  }

  const full = Number(form.fullDayMinHours);
  if (
    form.fullDayMinHours.trim().length === 0 ||
    !Number.isFinite(full) ||
    round2(full) !== round2(Number(saved.full_day_min_hours))
  ) {
    return true;
  }

  return false;
}

export function formatSettingsError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.trim().length > 0
  ) {
    return error.message;
  }
  return "Unable to save studio settings. Please try again.";
}
