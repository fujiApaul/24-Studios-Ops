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

function parseYmdParts(ymd: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) {
    const today = getStudioToday();
    const fallback = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
    return [
      Number(fallback?.[1] ?? 2026),
      Number(fallback?.[2] ?? 1),
      Number(fallback?.[3] ?? 1),
    ];
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function formatUtcDateToYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Adds a signed integer number of calendar days to a YYYY-MM-DD date string
 * using pure UTC calendar math (never affected by browser local timezone).
 */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = parseYmdParts(ymd);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return formatUtcDateToYmd(dt);
}

/**
 * Returns the ISO weekday (1 = Monday ... 7 = Sunday) for a YYYY-MM-DD calendar date.
 */
export function getStudioIsoWeekday(ymd: string): number {
  const [y, m, d] = parseYmdParts(ymd);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

/**
 * Enumerates YYYY-MM-DD dates inclusively from startYmd to endYmd (capped at maxDays).
 */
export function enumerateDatesYmd(
  startYmd: string,
  endYmd: string,
  maxDays: number = 62
): string[] {
  if (!startYmd || !endYmd || startYmd > endYmd) return [];
  const dates: string[] = [];
  let cursor = startYmd;
  while (cursor <= endYmd && dates.length < maxDays) {
    dates.push(cursor);
    cursor = addDaysYmd(cursor, 1);
  }
  return dates;
}

/**
 * Returns the Monday–Sunday week range containing anchorYmd.
 */
export function getStudioWeekRange(anchorYmd: string): {
  start: string;
  end: string;
  dates: string[];
} {
  const isoDay = getStudioIsoWeekday(anchorYmd);
  const start = addDaysYmd(anchorYmd, -(isoDay - 1));
  const end = addDaysYmd(start, 6);
  return {
    start,
    end,
    dates: enumerateDatesYmd(start, end, 7),
  };
}

/**
 * Returns the semi-monthly cutoff pay period containing anchorYmd (1st–15th or 16th–End).
 */
export function getStudioPayPeriodRange(anchorYmd: string): {
  start: string;
  end: string;
  label: string;
} {
  const [y, m, d] = parseYmdParts(anchorYmd);
  const mm = String(m).padStart(2, "0");
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthLabel = new Intl.DateTimeFormat("en-PH", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, 1)));

  if (d <= 15) {
    return {
      start: `${y}-${mm}-01`,
      end: `${y}-${mm}-15`,
      label: `1st–15th ${monthLabel}`,
    };
  }
  return {
    start: `${y}-${mm}-16`,
    end: `${y}-${mm}-${String(lastDay).padStart(2, "0")}`,
    label: `16th–${lastDay} ${monthLabel}`,
  };
}

/**
 * Returns the full calendar month range containing anchorYmd.
 */
export function getStudioMonthRange(anchorYmd: string): {
  start: string;
  end: string;
} {
  const [y, m] = parseYmdParts(anchorYmd);
  const mm = String(m).padStart(2, "0");
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${y}-${mm}-01`,
    end: `${y}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

/**
 * Returns either the 1st–15th or 16th–End cutoff range in the anchor month.
 */
export function getStudioMonthCutoffRange(
  anchorYmd: string,
  half: "first" | "second"
): {
  start: string;
  end: string;
  label: string;
} {
  const [y, m] = parseYmdParts(anchorYmd);
  const mm = String(m).padStart(2, "0");
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthLabel = new Intl.DateTimeFormat("en-PH", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, 1)));

  if (half === "first") {
    return {
      start: `${y}-${mm}-01`,
      end: `${y}-${mm}-15`,
      label: `1st–15th ${monthLabel}`,
    };
  }
  return {
    start: `${y}-${mm}-16`,
    end: `${y}-${mm}-${String(lastDay).padStart(2, "0")}`,
    label: `16th–${lastDay} ${monthLabel}`,
  };
}

/**
 * Formats a duration in minutes concisely (e.g. "45m", "1h 25m", "—").
 */
export function formatMinutesAsDuration(
  minutes: number | null | undefined
): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return "—";
  }
  const rounded = Math.max(0, Math.round(minutes));
  if (rounded < 60) return `${rounded}m`;
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

/**
 * Formats peso amounts compactly for chart axes (e.g. "₱0", "₱850", "₱14.9k").
 */
export function formatCompactPeso(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    const val = abs / 1_000_000;
    return `${sign}₱${val >= 10 ? val.toFixed(0) : val.toFixed(1)}M`;
  }
  if (abs >= 1000) {
    const val = abs / 1000;
    return `${sign}₱${val >= 100 ? val.toFixed(0) : val.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return `${sign}₱${Math.round(abs)}`;
}

/**
 * Formats an ISO timestamp as a Manila wall-clock time (e.g. "9:05 AM").
 */
export function formatStudioTime(
  iso: string,
  tz: string = STUDIO_TIMEZONE
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Formats a YYYY-MM-DD calendar date into compact weekday & date labels in Asia/Manila.
 */
export function formatStudioShortDay(
  ymd: string,
  tz: string = STUDIO_TIMEZONE
): { weekday: string; monthDay: string; shortDate: string } {
  const date = parseStudioDateInput(ymd);
  if (Number.isNaN(date.getTime())) {
    return { weekday: "", monthDay: ymd, shortDate: ymd };
  }
  const weekday = new Intl.DateTimeFormat("en-PH", {
    timeZone: tz,
    weekday: "short",
  }).format(date);
  const monthDay = new Intl.DateTimeFormat("en-PH", {
    timeZone: tz,
    month: "short",
    day: "numeric",
  }).format(date);
  return {
    weekday,
    monthDay,
    shortDate: `${weekday}, ${monthDay}`,
  };
}

/**
 * Formats a Postgres TIME string ("09:00:00" or "09:00") into 12-hour format ("9:00 AM").
 */
export function formatSqlTime(timeStr: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!match) return timeStr;
  const hour24 = Number(match[1]);
  const mins = match[2];
  if (!Number.isFinite(hour24) || hour24 < 0 || hour24 > 23) return timeStr;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${mins} ${suffix}`;
}

/**
 * Normalizes a Postgres TIME string ("09:00:00") to HTML input[type="time"] value ("09:00").
 */
export function normalizeTimeToInput(timeStr: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!match) return "";
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

/**
 * Computes shift duration in decimal hours purely from "HH:MM(:SS)" strings.
 */
export function computeShiftDurationHours(
  startTime: string,
  endTime: string
): number {
  const startMatch = /^(\d{1,2}):(\d{2})/.exec(startTime.trim());
  const endMatch = /^(\d{1,2}):(\d{2})/.exec(endTime.trim());
  if (!startMatch || !endMatch) return 0;
  const startMins = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const endMins = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  if (endMins <= startMins) return 0;
  return Math.round(((endMins - startMins) / 60) * 100) / 100;
}

/**
 * Formats elapsed duration in seconds as "HH:MM:SS" (clamped >= 0).
 */
export function formatElapsedTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(seconds).padStart(2, "0"),
  ].join(":");
}

/**
 * Formats a day credit numeric value with 2 decimals (e.g. "1.00", "0.50", "1.30").
 */
export function formatDayCredit(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toFixed(2);
}

/**
 * Formats worked or planned hours concisely (e.g. "6.50h").
 */
export function formatHours(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(2)}h`;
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
