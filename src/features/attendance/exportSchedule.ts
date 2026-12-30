import {
  resolveStaffScheduleColor,
  type ScheduleColorSwatch,
} from "@/features/attendance/scheduleColors";
import {
  computeTimetableBounds,
  formatHourTick,
  layoutDayShifts,
} from "@/features/attendance/scheduleLayout";
import type { ShiftRow } from "@/features/attendance/types";
import {
  formatHours,
  formatSqlTime,
  formatStudioDate,
  formatStudioDateTime,
  formatStudioShortDay,
} from "@/lib/format";

export interface ScheduleExportLegendItem {
  id: string;
  fullName: string;
  color: ScheduleColorSwatch;
  totalHours: number;
}

export interface ScheduleExportOptions {
  title: string;
  weekStart: string;
  weekEnd: string;
  weekDates: string[];
  shifts: ShiftRow[];
  staffLegend: ScheduleExportLegendItem[];
  filenamePrefix?: string;
}

const CANVAS_WIDTH = 1600;
const CANVAS_HEIGHT = 1040;
const DPR = 2;

const PAD_X = 48;
const HEADER_TOP = 30;
const HEADER_BOTTOM = 112;
const DAY_HEADER_HEIGHT = 46;
const TIME_GUTTER_WIDTH = 86;
const FOOTER_HEIGHT = 96;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low <= 0 ? "" : text.slice(0, low) + ellipsis;
}

export async function renderWeeklyScheduleCanvas(
  options: ScheduleExportOptions
): Promise<HTMLCanvasElement> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH * DPR;
  canvas.height = CANVAS_HEIGHT * DPR;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize canvas 2D context.");
  }

  ctx.scale(DPR, DPR);

  const sansFont = `"Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif`;
  const displayFont = `"Playfair Display", Georgia, "Times New Roman", serif`;

  // 1. Sheet background + top crimson bar
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.fillStyle = "#8F1D21";
  ctx.fillRect(0, 0, CANVAS_WIDTH, 5);

  // 2. Header band
  ctx.textBaseline = "top";
  ctx.fillStyle = "#8F1D21";
  ctx.font = `700 11px ${sansFont}`;
  ctx.fillText("24 STUDIOS  ·  STAFF OPERATIONS", PAD_X, HEADER_TOP);

  ctx.fillStyle = "#111111";
  ctx.font = `600 32px ${displayFont}`;
  ctx.fillText(options.title, PAD_X, HEADER_TOP + 20);

  const rangeText = `${formatStudioDate(options.weekStart)} – ${formatStudioDate(options.weekEnd)}`;
  ctx.textAlign = "right";
  ctx.fillStyle = "#111111";
  ctx.font = `600 15px ${sansFont}`;
  ctx.fillText(rangeText, CANVAS_WIDTH - PAD_X, HEADER_TOP + 28);

  ctx.fillStyle = "#6B7280";
  ctx.font = `500 12px ${sansFont}`;
  ctx.fillText("Asia/Manila (GMT+8)", CANVAS_WIDTH - PAD_X, HEADER_TOP + 52);
  ctx.textAlign = "left";

  // 3. Timetable Frame
  const gridLeft = PAD_X;
  const gridTop = HEADER_BOTTOM;
  const gridWidth = CANVAS_WIDTH - PAD_X * 2;
  const gridHeight = CANVAS_HEIGHT - HEADER_BOTTOM - FOOTER_HEIGHT;
  const bodyTop = gridTop + DAY_HEADER_HEIGHT;
  const bodyHeight = gridHeight - DAY_HEADER_HEIGHT;
  const dayAreaLeft = gridLeft + TIME_GUTTER_WIDTH;
  const dayAreaWidth = gridWidth - TIME_GUTTER_WIDTH;
  const dayColWidth = dayAreaWidth / 7;

  // Outer card fill & header fill
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(gridLeft, gridTop, gridWidth, gridHeight);

  ctx.fillStyle = "#F8F8F7";
  ctx.fillRect(gridLeft, gridTop, gridWidth, DAY_HEADER_HEIGHT);
  ctx.fillRect(gridLeft, bodyTop, TIME_GUTTER_WIDTH, bodyHeight);

  // Day column headers
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#6B7280";
  ctx.font = `600 11px ${sansFont}`;
  ctx.textAlign = "right";
  ctx.fillText(
    "PHT",
    gridLeft + TIME_GUTTER_WIDTH - 12,
    gridTop + DAY_HEADER_HEIGHT / 2
  );
  ctx.textAlign = "left";

  for (let i = 0; i < 7; i++) {
    const date = options.weekDates[i] ?? options.weekStart;
    const short = formatStudioShortDay(date);
    const x = dayAreaLeft + i * dayColWidth;

    ctx.fillStyle = "#6B7280";
    ctx.font = `700 11px ${sansFont}`;
    const label = `${short.weekday.toUpperCase()}  ·  `;
    ctx.fillText(label, x + 12, gridTop + DAY_HEADER_HEIGHT / 2);

    const offset = ctx.measureText(label).width;
    ctx.fillStyle = "#111111";
    ctx.font = `600 13px ${sansFont}`;
    ctx.fillText(short.monthDay, x + 12 + offset, gridTop + DAY_HEADER_HEIGHT / 2);
  }

  // Horizontal hour gridlines & half-hour hairlines
  const { startHour, endHour } = computeTimetableBounds(options.shifts);
  const totalHours = endHour - startHour;
  const hourHeight = bodyHeight / totalHours;

  for (let h = 0; h <= totalHours; h++) {
    const y = bodyTop + h * hourHeight;
    if (h < totalHours) {
      const halfY = y + hourHeight / 2;
      ctx.strokeStyle = "#F1F1EF";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(dayAreaLeft, halfY);
      ctx.lineTo(gridLeft + gridWidth, halfY);
      ctx.stroke();

      ctx.textBaseline = "top";
      ctx.textAlign = "right";
      ctx.fillStyle = "#6B7280";
      ctx.font = `500 11px ${sansFont}`;
      ctx.fillText(
        formatHourTick(startHour + h),
        gridLeft + TIME_GUTTER_WIDTH - 12,
        y + 6
      );
      ctx.textAlign = "left";
    }

    ctx.strokeStyle = "#E5E5E3";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gridLeft, y);
    ctx.lineTo(gridLeft + gridWidth, y);
    ctx.stroke();
  }

  // Vertical column dividers
  ctx.strokeStyle = "#E5E5E3";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(dayAreaLeft, gridTop);
  ctx.lineTo(dayAreaLeft, gridTop + gridHeight);
  for (let i = 1; i < 7; i++) {
    const x = dayAreaLeft + i * dayColWidth;
    ctx.moveTo(x, gridTop);
    ctx.lineTo(x, gridTop + gridHeight);
  }
  ctx.stroke();

  // Draw shift blocks
  const staffMap = new Map<string, ScheduleExportLegendItem>();
  for (const item of options.staffLegend) staffMap.set(item.id, item);

  const shiftsByDate = new Map<string, ShiftRow[]>();
  for (const shift of options.shifts) {
    const list = shiftsByDate.get(shift.shift_date) ?? [];
    list.push(shift);
    shiftsByDate.set(shift.shift_date, list);
  }

  const startMins = startHour * 60;
  for (let i = 0; i < 7; i++) {
    const date = options.weekDates[i];
    if (!date) continue;
    const positioned = layoutDayShifts(shiftsByDate.get(date) ?? []);
    const colX = dayAreaLeft + i * dayColWidth;

    for (const item of positioned) {
      const staff = staffMap.get(item.shift.user_id);
      const color =
        staff?.color ?? resolveStaffScheduleColor(item.shift.user_id, null);
      const staffName = staff?.fullName ?? "Staff Member";

      const laneW = dayColWidth / item.totalCols;
      const x = colX + item.colIndex * laneW + 3;
      const w = Math.max(24, laneW - 6);
      const y = bodyTop + ((item.startMins - startMins) / 60) * hourHeight + 1.5;
      const h = Math.max(
        24,
        ((item.endMins - item.startMins) / 60) * hourHeight - 3
      );

      // Block background & border
      drawRoundedRect(ctx, x, y, w, h, 4);
      ctx.fillStyle = color.bg;
      ctx.fill();
      ctx.strokeStyle = color.border;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Solid 3px left accent bar clipped to block
      ctx.save();
      drawRoundedRect(ctx, x, y, w, h, 4);
      ctx.clip();
      ctx.fillStyle = color.accent;
      ctx.fillRect(x, y, 4, h);

      const textX = x + 10;
      const textMaxW = w - 15;
      ctx.textBaseline = "top";

      const nameSize = item.totalCols >= 3 ? 10 : 12;
      ctx.fillStyle = "#111111";
      ctx.font = `700 ${nameSize}px ${sansFont}`;
      ctx.fillText(fitText(ctx, staffName, textMaxW), textX, y + 6);

      if (h >= 34) {
        const timeRange = `${formatSqlTime(item.shift.start_time)}–${formatSqlTime(item.shift.end_time)}`;
        ctx.fillStyle = "#111111";
        ctx.font = `500 ${item.totalCols >= 3 ? 9 : 11}px ${sansFont}`;
        ctx.fillText(
          fitText(ctx, timeRange, textMaxW),
          textX,
          y + (item.totalCols >= 3 ? 20 : 23)
        );
      }

      if (h >= 54) {
        ctx.fillStyle = color.text;
        ctx.font = `600 ${item.totalCols >= 3 ? 9 : 11}px ${sansFont}`;
        ctx.fillText(
          fitText(ctx, item.shift.role_label, textMaxW),
          textX,
          y + (item.totalCols >= 3 ? 33 : 40)
        );
      }

      ctx.restore();
    }
  }

  // Outer border on top of everything
  ctx.strokeStyle = "#E5E5E3";
  ctx.lineWidth = 1;
  ctx.strokeRect(gridLeft, gridTop, gridWidth, gridHeight);

  // 4. Footer Legend + Generated Timestamp
  const footerTop = gridTop + gridHeight + 18;
  let lx = PAD_X;
  let ly = footerTop;
  const maxLegendX = CANVAS_WIDTH - PAD_X - 280;

  ctx.textBaseline = "middle";
  ctx.fillStyle = "#6B7280";
  ctx.font = `700 10px ${sansFont}`;
  ctx.fillText("LEGEND", lx, ly + 12);
  lx += 58;

  for (const entry of options.staffLegend) {
    const nameText = entry.fullName;
    const hrsText = `  ${formatHours(entry.totalHours)}`;
    ctx.font = `600 12px ${sansFont}`;
    const nameW = ctx.measureText(nameText).width;
    ctx.font = `500 11px ${sansFont}`;
    const hrsW = ctx.measureText(hrsText).width;
    const chipW = 12 + 8 + nameW + hrsW + 22;

    if (lx + chipW > maxLegendX && lx > PAD_X + 60) {
      lx = PAD_X + 58;
      ly += 28;
    }

    drawRoundedRect(ctx, lx, ly, chipW - 8, 24, 4);
    ctx.fillStyle = "#F8F8F7";
    ctx.fill();
    ctx.strokeStyle = "#E5E5E3";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lx + 11, ly + 12, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = entry.color.accent;
    ctx.fill();

    ctx.fillStyle = "#111111";
    ctx.font = `600 12px ${sansFont}`;
    ctx.fillText(nameText, lx + 21, ly + 12);

    ctx.fillStyle = "#6B7280";
    ctx.font = `500 11px ${sansFont}`;
    ctx.fillText(hrsText, lx + 21 + nameW, ly + 12);

    lx += chipW;
  }

  // Right-aligned generated timestamp
  ctx.textAlign = "right";
  ctx.fillStyle = "#6B7280";
  ctx.font = `500 11px ${sansFont}`;
  ctx.fillText(
    `Generated ${formatStudioDateTime(new Date().toISOString())} PHT`,
    CANVAS_WIDTH - PAD_X,
    footerTop + 12
  );
  ctx.fillText("24 Studios Ops · Official Schedule Export", CANVAS_WIDTH - PAD_X, footerTop + 30);
  ctx.textAlign = "left";

  return canvas;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Exports the weekly hourly schedule as a crisp 2x PNG download.
 */
export async function exportWeeklySchedulePng(
  options: ScheduleExportOptions
): Promise<string> {
  const canvas = await renderWeeklyScheduleCanvas(options);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("Failed to encode PNG image."));
    }, "image/png");
  });

  const prefix = options.filenamePrefix ?? "24-studios-schedule";
  const filename = `${prefix}-${options.weekStart}.png`;
  triggerBlobDownload(blob, filename);
  return filename;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildSingleImagePdf(
  jpegBytes: Uint8Array,
  pixelWidth: number,
  pixelHeight: number
): Blob {
  // US Letter Landscape in points: 792 x 612 (11 in x 8.5 in)
  const pageWidth = 792;
  const pageHeight = 612;
  const margin = 16;
  const maxW = pageWidth - margin * 2;
  const maxH = pageHeight - margin * 2;
  const scale = Math.min(maxW / pixelWidth, maxH / pixelHeight);
  const drawW = pixelWidth * scale;
  const drawH = pixelHeight * scale;
  const offsetX = (pageWidth - drawW) / 2;
  const offsetY = (pageHeight - drawH) / 2;

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let bytePos = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    bytePos += bytes.byteLength;
  };
  const pushStr = (text: string) => {
    pushBytes(encoder.encode(text));
  };

  pushStr("%PDF-1.4\n");

  // Obj 1: Catalog
  offsets.push(bytePos);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // Obj 2: Pages
  offsets.push(bytePos);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // Obj 3: Page
  offsets.push(bytePos);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // Obj 4: JPEG Image XObject
  offsets.push(bytePos);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  // Obj 5: Content stream placing image centered
  const contentStream = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${offsetX.toFixed(2)} ${offsetY.toFixed(2)} cm\n/Im0 Do\nQ\n`;
  offsets.push(bytePos);
  pushStr(
    `5 0 obj\n<< /Length ${encoder.encode(contentStream).byteLength} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  // XRef table
  const xrefPos = bytePos;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
  );

  const merged = new Uint8Array(bytePos);
  let cursor = 0;
  for (const chunk of chunks) {
    merged.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return new Blob([merged], { type: "application/pdf" });
}

/**
 * Exports the weekly hourly schedule as a single-page Letter Landscape PDF download.
 */
export async function exportWeeklySchedulePdf(
  options: ScheduleExportOptions
): Promise<string> {
  const canvas = await renderWeeklyScheduleCanvas(options);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.95);
  const base64 = dataUrl.split(",")[1] ?? "";
  const jpegBytes = base64ToBytes(base64);
  const pdfBlob = buildSingleImagePdf(jpegBytes, canvas.width, canvas.height);

  const prefix = options.filenamePrefix ?? "24-studios-schedule";
  const filename = `${prefix}-${options.weekStart}.pdf`;
  triggerBlobDownload(pdfBlob, filename);
  return filename;
}
