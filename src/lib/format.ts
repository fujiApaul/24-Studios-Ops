export const STUDIO_TIMEZONE = "Asia/Manila";

const phpCurrencyFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const phpWholeFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

function normalizePeso(formatted: string): string {
  return formatted.replace(/^PHP\s?/i, "₱");
}

/**
 * Formats a numeric peso amount with 2 decimal places (e.g. "₱1,250.00").
 */
export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return normalizePeso(phpCurrencyFormatter.format(safe));
}

/**
 * Formats a numeric peso amount cleanly for catalog tiles (e.g. "₱350", "₱350.50").
 */
export function formatPrice(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isWhole = Math.abs(safe - Math.round(safe)) < 0.001;
  return normalizePeso(
    isWhole ? phpWholeFormatter.format(safe) : phpCurrencyFormatter.format(safe)
  );
}

/**
 * Returns today's YYYY-MM-DD date string in the studio timezone (Asia/Manila).
 */
export function getStudioToday(tz: string = STUDIO_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Checks whether today's YYYY-MM-DD falls inclusively within [from, until].
 */
export function isWithinDateWindow(
  todayYmd: string,
  from: string | null | undefined,
  until: string | null | undefined
): boolean {
  if (from && from > todayYmd) return false;
  if (until && until < todayYmd) return false;
  return true;
}

function parseStudioDateInput(ymdOrIso: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(ymdOrIso)) {
    return new Date(`${ymdOrIso}T00:00:00+08:00`);
  }
  return new Date(ymdOrIso);
}

/**
 * Formats a YYYY-MM-DD or ISO timestamp as a readable date in Asia/Manila (e.g. "Dec 25, 2026").
 */
export function formatStudioDate(
  ymdOrIso: string,
  tz: string = STUDIO_TIMEZONE
): string {
  const date = parseStudioDateInput(ymdOrIso);
  if (Number.isNaN(date.getTime())) return ymdOrIso;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

/**
 * Formats an ISO timestamp as date + time in Asia/Manila (e.g. "Dec 25, 2026, 2:30 PM").
 */
export function formatStudioDateTime(
  iso: string,
  tz: string = STUDIO_TIMEZONE
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Formats a Date into "YYYY-MM-DDTHH:mm" in Asia/Manila for datetime-local inputs.
 */
export function toStudioDateTimeLocalValue(
  date: Date,
  tz: string = STUDIO_TIMEZONE
): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const hour = map.hour === "24" ? "00" : (map.hour ?? "00");
  return `${map.year ?? "2026"}-${map.month ?? "01"}-${map.day ?? "01"}T${hour}:${map.minute ?? "00"}`;
}

/**
 * Converts a datetime-local value ("YYYY-MM-DDTHH:mm") representing Asia/Manila time
 * into an explicit UTC+8 ISO timestamptz string for Postgres.
 */
export function studioDateTimeLocalToIso(localValue: string): string {
  const trimmed = localValue.trim();
  if (!trimmed) return new Date().toISOString();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+08:00`;
  }
  return trimmed;
}

/**
 * Formats a nullable date range window concisely.
 */
export function formatDateWindow(
  from: string | null | undefined,
  until: string | null | undefined
): string {
  if (!from && !until) return "Always active";
  if (from && until) return `${formatStudioDate(from)} – ${formatStudioDate(until)}`;
  if (from) return `From ${formatStudioDate(from)}`;
  return `Until ${formatStudioDate(until ?? "")}`;
}

function escapeCsvCell(
  value: string | number | boolean | null | undefined
): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Triggers a browser CSV file download with RFC-4180 escaping.
 */
export function exportToCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][]
): void {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  const csvContent = `\uFEFF${lines.join("\r\n")}`;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
