import {
  resolveStaffScheduleColor,
  type ScheduleColorSwatch,
} from "@/features/attendance/scheduleColors";
import {
  computeTimetableBounds,
  formatHourTick,
  formatShiftBarLabel,
  parseTimeToMinutes,
} from "@/features/attendance/scheduleLayout";
import type { ShiftRow } from "@/features/attendance/types";
import { getStaffInitials } from "@/features/payroll/types";
import {
  computeShiftDurationHours,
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
  viewMode: "matrix" | "timeline";
  weekStart: string;
  weekEnd: string;
  weekDates: string[];
  studioToday?: string;
  filterLabel?: string;
  shifts: ShiftRow[];
  staffLegend: ScheduleExportLegendItem[];
  filenamePrefix?: string;
}

const CANVAS_WIDTH = 1600;
const DPR = 2;

const PAD_X = 48;
const HEADER_TOP = 26;
const LEGEND_TOP = HEADER_TOP + 68;
const LEGEND_HEIGHT = 44;
const BODY_TOP = LEGEND_TOP + LEGEND_HEIGHT;
const FOOTER_HEIGHT = 48;

// Matrix content-driven constants
const MATRIX_NAME_COL_W = 224;
const MATRIX_HRS_COL_W = 94;
const MATRIX_HEADER_H = 50;
const MATRIX_CELL_PAD_Y = 13;
const MATRIX_CARD_H = 56;
const MATRIX_CARD_GAP = 8;
const MATRIX_MIN_ROW_H = 84;

// Timeline content-driven constants
const TL_LEFT_COL_W = 248;
const TL_AXIS_HEADER_H = 36;
const TL_DAY_HEADER_H = 26;
const TL_SHIFT_ROW_H = 40;
const TL_EMPTY_ROW_H = 34;

const SANS_FONT = `"Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif`;
const DISPLAY_FONT = `"Playfair Display", Georgia, "Times New Roman", serif`;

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

interface MatrixLayout {
  cellMap: Map<string, ShiftRow[]>;
  rowHeights: number[];
  totalGridHeight: number;
  canvasHeight: number;
}

function measureMatrixLayout(options: ScheduleExportOptions): MatrixLayout {
  const cellMap = new Map<string, ShiftRow[]>();
  for (const shift of options.shifts) {
    const key = `${shift.user_id}::${shift.shift_date}`;
    const list = cellMap.get(key) ?? [];
    list.push(shift);
    cellMap.set(key, list);
  }
  for (const [, list] of cellMap) {
    list.sort(
      (a, b) =>
        parseTimeToMinutes(a.start_time) - parseTimeToMinutes(b.start_time)
    );
  }

  const rowHeights = options.staffLegend.map((staff) => {
    let maxShifts = 0;
    for (const date of options.weekDates) {
      const count = (cellMap.get(`${staff.id}::${date}`) ?? []).length;
      if (count > maxShifts) maxShifts = count;
    }
    if (maxShifts === 0) return MATRIX_MIN_ROW_H;
    const needed =
      MATRIX_CELL_PAD_Y * 2 +
      maxShifts * MATRIX_CARD_H +
      (maxShifts - 1) * MATRIX_CARD_GAP;
    return Math.max(MATRIX_MIN_ROW_H, needed);
  });

  const bodyRowsHeight =
    rowHeights.length > 0
      ? rowHeights.reduce((sum, h) => sum + h, 0)
      : MATRIX_MIN_ROW_H;
  const totalGridHeight = MATRIX_HEADER_H + bodyRowsHeight;
  const canvasHeight = BODY_TOP + totalGridHeight + FOOTER_HEIGHT;

  return { cellMap, rowHeights, totalGridHeight, canvasHeight };
}

interface TimelineLayout {
  staffMap: Map<string, ScheduleExportLegendItem>;
  shiftsByDate: Map<string, ShiftRow[]>;
  bandHeights: number[];
  totalGridHeight: number;
  canvasHeight: number;
}

function measureTimelineLayout(options: ScheduleExportOptions): TimelineLayout {
  const staffMap = new Map<string, ScheduleExportLegendItem>();
  for (const item of options.staffLegend) staffMap.set(item.id, item);

  const shiftsByDate = new Map<string, ShiftRow[]>();
  for (const shift of options.shifts) {
    const list = shiftsByDate.get(shift.shift_date) ?? [];
    list.push(shift);
    shiftsByDate.set(shift.shift_date, list);
  }
  for (const [, list] of shiftsByDate) {
    list.sort((a, b) => {
      const startDiff =
        parseTimeToMinutes(a.start_time) - parseTimeToMinutes(b.start_time);
      if (startDiff !== 0) return startDiff;
      const nameA = staffMap.get(a.user_id)?.fullName ?? "";
      const nameB = staffMap.get(b.user_id)?.fullName ?? "";
      return nameA.localeCompare(nameB);
    });
  }

  const bandHeights = options.weekDates.map((date) => {
    const count = (shiftsByDate.get(date) ?? []).length;
    const rowsH = count === 0 ? TL_EMPTY_ROW_H : count * TL_SHIFT_ROW_H;
    return TL_DAY_HEADER_H + rowsH;
  });

  const totalGridHeight =
    TL_AXIS_HEADER_H + bandHeights.reduce((sum, h) => sum + h, 0);
  const canvasHeight = BODY_TOP + totalGridHeight + FOOTER_HEIGHT;

  return { staffMap, shiftsByDate, bandHeights, totalGridHeight, canvasHeight };
}

function drawSheetChrome(
  ctx: CanvasRenderingContext2D,
  options: ScheduleExportOptions,
  canvasHeight: number
): void {
  // Crisp white sheet & top crimson rule
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, CANVAS_WIDTH, canvasHeight);
  ctx.fillStyle = "#8F1D21";
  ctx.fillRect(0, 0, CANVAS_WIDTH, 5);

  // Header band
  ctx.textBaseline = "top";
  ctx.fillStyle = "#8F1D21";
  ctx.font = `700 11px ${SANS_FONT}`;
  ctx.fillText("24 STUDIOS  ·  STAFF OPERATIONS", PAD_X, HEADER_TOP);

  ctx.fillStyle = "#111111";
  ctx.font = `600 30px ${DISPLAY_FONT}`;
  ctx.fillText(options.title, PAD_X, HEADER_TOP + 18);

  const rangeText = `${formatStudioDate(options.weekStart)} – ${formatStudioDate(options.weekEnd)}`;
  ctx.textAlign = "right";
  ctx.fillStyle = "#111111";
  ctx.font = `600 15px ${SANS_FONT}`;
  ctx.fillText(rangeText, CANVAS_WIDTH - PAD_X, HEADER_TOP + 22);

  const subMeta = options.filterLabel
    ? `${options.filterLabel}  ·  Asia/Manila (GMT+8)`
    : `${options.viewMode === "timeline" ? "Horizontal Timeline" : "Weekly Matrix"}  ·  Asia/Manila (GMT+8)`;
  ctx.fillStyle = "#6B7280";
  ctx.font = `500 12px ${SANS_FONT}`;
  ctx.fillText(subMeta, CANVAS_WIDTH - PAD_X, HEADER_TOP + 45);
  ctx.textAlign = "left";

  // Compact Legend strip directly under header
  let lx = PAD_X;
  const maxLegendX = CANVAS_WIDTH - PAD_X;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#6B7280";
  ctx.font = `700 10px ${SANS_FONT}`;
  ctx.fillText("LEGEND", lx, LEGEND_TOP + 13);
  lx += 56;

  for (const entry of options.staffLegend) {
    const hrsText = `  ${formatHours(entry.totalHours)}`;
    ctx.font = `600 12px ${SANS_FONT}`;
    const nameW = ctx.measureText(entry.fullName).width;
    ctx.font = `500 11px ${SANS_FONT}`;
    const hrsW = ctx.measureText(hrsText).width;
    const chipW = 22 + nameW + hrsW + 14;
    if (lx + chipW > maxLegendX) break;

    drawRoundedRect(ctx, lx, LEGEND_TOP + 1, chipW, 24, 5);
    ctx.fillStyle = "#F8F8F7";
    ctx.fill();
    ctx.strokeStyle = "#E5E5E3";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lx + 11, LEGEND_TOP + 13, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = entry.color.accent;
    ctx.fill();

    ctx.fillStyle = "#111111";
    ctx.font = `600 12px ${SANS_FONT}`;
    ctx.fillText(entry.fullName, lx + 21, LEGEND_TOP + 13);

    ctx.fillStyle = "#6B7280";
    ctx.font = `500 11px ${SANS_FONT}`;
    ctx.fillText(hrsText, lx + 21 + nameW, LEGEND_TOP + 13);

    lx += chipW + 8;
  }

  // Tight bottom footer
  const footerY = canvasHeight - FOOTER_HEIGHT / 2;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#6B7280";
  ctx.font = `500 11px ${SANS_FONT}`;
  ctx.fillText("24 Studios Ops · Official Schedule Export", PAD_X, footerY);
  ctx.textAlign = "right";
  ctx.fillText(
    `Generated ${formatStudioDateTime(new Date().toISOString())} PHT`,
    CANVAS_WIDTH - PAD_X,
    footerY
  );
  ctx.textAlign = "left";
}

function renderHorizontalTimelineCanvas(
  ctx: CanvasRenderingContext2D,
  options: ScheduleExportOptions,
  layout: TimelineLayout
): void {
  drawSheetChrome(ctx, options, layout.canvasHeight);

  const gridLeft = PAD_X;
  const gridWidth = CANVAS_WIDTH - PAD_X * 2;
  const trackLeft = gridLeft + TL_LEFT_COL_W;
  const trackWidth = gridWidth - TL_LEFT_COL_W;

  const { startHour, endHour } = computeTimetableBounds(options.shifts);
  const totalHours = Math.max(1, endHour - startHour);
  const hourW = trackWidth / totalHours;
  const startMins = startHour * 60;
  const totalMins = totalHours * 60;

  // Axis header band
  ctx.fillStyle = "#F1F1EF";
  ctx.fillRect(gridLeft, BODY_TOP, gridWidth, TL_AXIS_HEADER_H);

  ctx.textBaseline = "middle";
  ctx.fillStyle = "#6B7280";
  ctx.font = `700 10px ${SANS_FONT}`;
  ctx.fillText("DAY / STAFF", gridLeft + 14, BODY_TOP + TL_AXIS_HEADER_H / 2);
  ctx.textAlign = "right";
  ctx.fillText("PHT", gridLeft + TL_LEFT_COL_W - 12, BODY_TOP + TL_AXIS_HEADER_H / 2);
  ctx.textAlign = "left";

  for (let h = 0; h < totalHours; h++) {
    const x = trackLeft + h * hourW;
    ctx.fillStyle = "#6B7280";
    ctx.font = `600 10.5px ${SANS_FONT}`;
    ctx.fillText(
      formatHourTick(startHour + h),
      x + 6,
      BODY_TOP + TL_AXIS_HEADER_H / 2
    );
  }
  ctx.textAlign = "right";
  ctx.fillStyle = "#6B7280";
  ctx.font = `600 10.5px ${SANS_FONT}`;
  ctx.fillText(
    formatHourTick(endHour),
    gridLeft + gridWidth - 6,
    BODY_TOP + TL_AXIS_HEADER_H / 2
  );
  ctx.textAlign = "left";

  // Day bands (content-driven heights, zero stretching)
  let curY = BODY_TOP + TL_AXIS_HEADER_H;

  for (let dIdx = 0; dIdx < options.weekDates.length; dIdx++) {
    const date = options.weekDates[dIdx];
    const short = formatStudioShortDay(date);
    const isToday =
      options.studioToday !== undefined && date === options.studioToday;
    const dayShifts = layout.shiftsByDate.get(date) ?? [];
    const bandH = layout.bandHeights[dIdx];

    ctx.fillStyle = isToday ? "#FAF9F7" : "#FFFFFF";
    ctx.fillRect(gridLeft, curY, gridWidth, bandH);

    // Day band header bar
    ctx.fillStyle = isToday ? "#F6F1F1" : "#F8F8F7";
    ctx.fillRect(gridLeft, curY, gridWidth, TL_DAY_HEADER_H);

    ctx.textBaseline = "middle";
    ctx.fillStyle = isToday ? "#8F1D21" : "#6B7280";
    ctx.font = `700 10px ${SANS_FONT}`;
    const dayPrefix = `${short.weekday.toUpperCase()} · `;
    ctx.fillText(dayPrefix, gridLeft + 14, curY + TL_DAY_HEADER_H / 2);
    const prefixW = ctx.measureText(dayPrefix).width;

    ctx.fillStyle = "#111111";
    ctx.font = `600 11.5px ${SANS_FONT}`;
    ctx.fillText(
      short.monthDay,
      gridLeft + 14 + prefixW,
      curY + TL_DAY_HEADER_H / 2
    );

    if (isToday) {
      const dateW = ctx.measureText(short.monthDay).width;
      const badgeX = gridLeft + 14 + prefixW + dateW + 8;
      drawRoundedRect(ctx, badgeX, curY + (TL_DAY_HEADER_H - 15) / 2, 44, 15, 3);
      ctx.fillStyle = "#FDF2F2";
      ctx.fill();
      ctx.strokeStyle = "#F2C9CB";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#8F1D21";
      ctx.font = `700 8.5px ${SANS_FONT}`;
      ctx.textAlign = "center";
      ctx.fillText("TODAY", badgeX + 22, curY + TL_DAY_HEADER_H / 2 + 0.5);
      ctx.textAlign = "left";
    }

    // Subtle vertical hour lines across band
    ctx.strokeStyle = "#EAEAE7";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let h = 1; h < totalHours; h++) {
      const x = trackLeft + h * hourW;
      ctx.moveTo(x, curY);
      ctx.lineTo(x, curY + bandH);
    }
    ctx.stroke();

    // Header divider
    ctx.strokeStyle = "#EAEAE7";
    ctx.beginPath();
    ctx.moveTo(gridLeft, curY + TL_DAY_HEADER_H);
    ctx.lineTo(gridLeft + gridWidth, curY + TL_DAY_HEADER_H);
    ctx.stroke();

    const rowTopBase = curY + TL_DAY_HEADER_H;

    if (dayShifts.length === 0) {
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#9CA3AF";
      ctx.font = `500 11px ${SANS_FONT}`;
      ctx.fillText(
        "No shifts scheduled",
        gridLeft + 14,
        rowTopBase + TL_EMPTY_ROW_H / 2
      );
    } else {
      const avatarSize = 22;
      const barH = 28;

      for (let r = 0; r < dayShifts.length; r++) {
        const shift = dayShifts[r];
        const rowY = rowTopBase + r * TL_SHIFT_ROW_H;
        const staff = layout.staffMap.get(shift.user_id);
        const staffName = staff?.fullName ?? "Staff Member";
        const color =
          staff?.color ?? resolveStaffScheduleColor(shift.user_id, null);

        if (r > 0) {
          ctx.strokeStyle = "#EAEAE7";
          ctx.beginPath();
          ctx.moveTo(gridLeft, rowY);
          ctx.lineTo(gridLeft + gridWidth, rowY);
          ctx.stroke();
        }

        // Avatar badge + full name on left
        const avX = gridLeft + 14;
        const avY = rowY + (TL_SHIFT_ROW_H - avatarSize) / 2;
        drawRoundedRect(ctx, avX, avY, avatarSize, avatarSize, 4);
        ctx.fillStyle = color.bg;
        ctx.fill();
        ctx.strokeStyle = color.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = color.text;
        ctx.font = `700 9px ${SANS_FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          getStaffInitials(staffName),
          avX + avatarSize / 2,
          avY + avatarSize / 2 + 0.5
        );
        ctx.textAlign = "left";

        ctx.fillStyle = "#111111";
        ctx.font = `600 11.5px ${SANS_FONT}`;
        ctx.fillText(
          fitText(ctx, staffName, TL_LEFT_COL_W - avatarSize - 32),
          avX + avatarSize + 8,
          rowY + TL_SHIFT_ROW_H / 2
        );

        // Horizontal shift bar
        const rawStart = parseTimeToMinutes(shift.start_time);
        const rawEnd = parseTimeToMinutes(shift.end_time);
        const clampedStart = Math.max(
          startMins,
          Math.min(startMins + totalMins, rawStart)
        );
        const clampedEnd = Math.max(
          clampedStart + 15,
          Math.min(startMins + totalMins, rawEnd)
        );

        const barX =
          trackLeft + ((clampedStart - startMins) / totalMins) * trackWidth + 1;
        const barW = Math.max(
          28,
          ((clampedEnd - clampedStart) / totalMins) * trackWidth - 2
        );
        const barY = rowY + (TL_SHIFT_ROW_H - barH) / 2;

        drawRoundedRect(ctx, barX, barY, barW, barH, 6);
        ctx.fillStyle = color.bg;
        ctx.fill();
        ctx.strokeStyle = color.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.save();
        drawRoundedRect(ctx, barX, barY, barW, barH, 6);
        ctx.clip();
        ctx.fillStyle = color.accent;
        ctx.fillRect(barX, barY, 3.5, barH);

        const durationHrs = computeShiftDurationHours(
          shift.start_time,
          shift.end_time
        );
        ctx.font = `600 11px ${SANS_FONT}`;
        const label = formatShiftBarLabel(shift, durationHrs < 3 || barW < 185);
        ctx.fillStyle = "#111111";
        ctx.textBaseline = "middle";
        ctx.fillText(
          fitText(ctx, label, barW - 18),
          barX + 10,
          barY + barH / 2
        );
        ctx.restore();
      }
    }

    // Crisp bottom divider between days
    ctx.strokeStyle = "#E5E5E3";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gridLeft, curY + bandH);
    ctx.lineTo(gridLeft + gridWidth, curY + bandH);
    ctx.stroke();

    curY += bandH;
  }

  // Left column divider & outer border
  ctx.strokeStyle = "#E5E5E3";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(trackLeft, BODY_TOP);
  ctx.lineTo(trackLeft, curY);
  ctx.stroke();
  ctx.strokeRect(gridLeft, BODY_TOP, gridWidth, layout.totalGridHeight);
}

function renderMatrixScheduleCanvas(
  ctx: CanvasRenderingContext2D,
  options: ScheduleExportOptions,
  layout: MatrixLayout
): void {
  drawSheetChrome(ctx, options, layout.canvasHeight);

  const gridLeft = PAD_X;
  const gridWidth = CANVAS_WIDTH - PAD_X * 2;
  const dayAreaW = gridWidth - MATRIX_NAME_COL_W - MATRIX_HRS_COL_W;
  const dayColW = dayAreaW / 7;

  // Header band
  ctx.fillStyle = "#F1F1EF";
  ctx.fillRect(gridLeft, BODY_TOP, gridWidth, MATRIX_HEADER_H);

  ctx.textBaseline = "middle";
  ctx.fillStyle = "#6B7280";
  ctx.font = `700 11px ${SANS_FONT}`;
  ctx.fillText("STAFF", gridLeft + 16, BODY_TOP + MATRIX_HEADER_H / 2);

  for (let i = 0; i < 7; i++) {
    const date = options.weekDates[i] ?? options.weekStart;
    const short = formatStudioShortDay(date);
    const x = gridLeft + MATRIX_NAME_COL_W + i * dayColW;
    const isToday =
      options.studioToday !== undefined && date === options.studioToday;

    if (isToday) {
      ctx.fillStyle = "#F6F1F1";
      ctx.fillRect(x, BODY_TOP, dayColW, MATRIX_HEADER_H);
    }

    ctx.textBaseline = "top";
    ctx.fillStyle = isToday ? "#8F1D21" : "#6B7280";
    ctx.font = `700 10px ${SANS_FONT}`;
    ctx.fillText(short.weekday.toUpperCase(), x + 12, BODY_TOP + 11);

    if (isToday) {
      ctx.textAlign = "right";
      ctx.fillStyle = "#8F1D21";
      ctx.font = `700 9px ${SANS_FONT}`;
      ctx.fillText("TODAY", x + dayColW - 10, BODY_TOP + 11);
      ctx.textAlign = "left";
    }

    ctx.fillStyle = "#111111";
    ctx.font = `600 12.5px ${SANS_FONT}`;
    ctx.fillText(short.monthDay, x + 12, BODY_TOP + 27);
  }

  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillStyle = "#6B7280";
  ctx.font = `700 11px ${SANS_FONT}`;
  ctx.fillText(
    "HRS",
    gridLeft + gridWidth - 16,
    BODY_TOP + MATRIX_HEADER_H / 2
  );
  ctx.textAlign = "left";

  // Staff rows (strictly content-driven heights — zero stretching)
  let rowY = BODY_TOP + MATRIX_HEADER_H;

  if (options.staffLegend.length === 0) {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(gridLeft, rowY, gridWidth, MATRIX_MIN_ROW_H);
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `500 12px ${SANS_FONT}`;
    ctx.fillText(
      "No staff scheduled for this view.",
      gridLeft + 16,
      rowY + MATRIX_MIN_ROW_H / 2
    );
  } else {
    for (let r = 0; r < options.staffLegend.length; r++) {
      const staff = options.staffLegend[r];
      const rowH = layout.rowHeights[r];
      const rowCenterY = rowY + rowH / 2;

      // Base row fill
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(gridLeft, rowY, gridWidth, rowH);

      // TODAY column subtle warm tint across the full row
      for (let i = 0; i < 7; i++) {
        const date = options.weekDates[i];
        if (options.studioToday !== undefined && date === options.studioToday) {
          ctx.fillStyle = "#FAF9F7";
          ctx.fillRect(
            gridLeft + MATRIX_NAME_COL_W + i * dayColW,
            rowY,
            dayColW,
            rowH
          );
        }
      }

      // Left STAFF cell — vertically centered color dot + name
      ctx.beginPath();
      ctx.arc(gridLeft + 22, rowCenterY, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = staff.color.accent;
      ctx.fill();

      ctx.textBaseline = "middle";
      ctx.fillStyle = "#111111";
      ctx.font = `600 13.5px ${SANS_FONT}`;
      ctx.fillText(
        fitText(ctx, staff.fullName, MATRIX_NAME_COL_W - 48),
        gridLeft + 36,
        rowCenterY
      );

      // Day cells with editorial shift cards
      for (let i = 0; i < 7; i++) {
        const date = options.weekDates[i];
        if (!date) continue;
        const cellX = gridLeft + MATRIX_NAME_COL_W + i * dayColW;
        const list = layout.cellMap.get(`${staff.id}::${date}`) ?? [];
        if (list.length === 0) continue;

        const stackH =
          list.length * MATRIX_CARD_H + (list.length - 1) * MATRIX_CARD_GAP;
        let cy = rowY + Math.max(MATRIX_CELL_PAD_Y, (rowH - stackH) / 2);

        for (const shift of list) {
          const bx = cellX + 8;
          const bw = dayColW - 16;

          drawRoundedRect(ctx, bx, cy, bw, MATRIX_CARD_H, 5);
          ctx.fillStyle = staff.color.bg;
          ctx.fill();
          ctx.strokeStyle = staff.color.border;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.save();
          drawRoundedRect(ctx, bx, cy, bw, MATRIX_CARD_H, 5);
          ctx.clip();
          ctx.fillStyle = staff.color.accent;
          ctx.fillRect(bx, cy, 3.5, MATRIX_CARD_H);

          ctx.textBaseline = "top";
          ctx.fillStyle = "#111111";
          ctx.font = `600 11.5px ${SANS_FONT}`;
          ctx.fillText(
            fitText(
              ctx,
              `${formatSqlTime(shift.start_time)} – ${formatSqlTime(shift.end_time)}`,
              bw - 18
            ),
            bx + 10,
            cy + 12
          );
          ctx.fillStyle = staff.color.text;
          ctx.font = `600 10.5px ${SANS_FONT}`;
          ctx.fillText(
            fitText(ctx, shift.role_label, bw - 18),
            bx + 10,
            cy + 31
          );
          ctx.restore();

          cy += MATRIX_CARD_H + MATRIX_CARD_GAP;
        }
      }

      // Right HRS cell — vertically centered weekly total
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#111111";
      ctx.font = `600 13.5px ${SANS_FONT}`;
      ctx.fillText(
        formatHours(staff.totalHours),
        gridLeft + gridWidth - 16,
        rowCenterY
      );
      ctx.textAlign = "left";

      // Row divider
      ctx.strokeStyle = "#E5E5E3";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gridLeft, rowY + rowH);
      ctx.lineTo(gridLeft + gridWidth, rowY + rowH);
      ctx.stroke();

      rowY += rowH;
    }
  }

  // Vertical column dividers & outer border
  ctx.strokeStyle = "#E5E5E3";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(gridLeft, BODY_TOP + MATRIX_HEADER_H);
  ctx.lineTo(gridLeft + gridWidth, BODY_TOP + MATRIX_HEADER_H);
  ctx.moveTo(gridLeft + MATRIX_NAME_COL_W, BODY_TOP);
  ctx.lineTo(gridLeft + MATRIX_NAME_COL_W, BODY_TOP + layout.totalGridHeight);
  for (let i = 1; i <= 7; i++) {
    const x = gridLeft + MATRIX_NAME_COL_W + i * dayColW;
    ctx.moveTo(x, BODY_TOP);
    ctx.lineTo(x, BODY_TOP + layout.totalGridHeight);
  }
  ctx.stroke();
  ctx.strokeRect(gridLeft, BODY_TOP, gridWidth, layout.totalGridHeight);
}

export async function renderWeeklyScheduleCanvas(
  options: ScheduleExportOptions
): Promise<HTMLCanvasElement> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement("canvas");

  if (options.viewMode === "matrix") {
    const layout = measureMatrixLayout(options);
    canvas.width = CANVAS_WIDTH * DPR;
    canvas.height = layout.canvasHeight * DPR;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not initialize canvas 2D context.");
    }
    ctx.scale(DPR, DPR);
    renderMatrixScheduleCanvas(ctx, options, layout);
  } else {
    const layout = measureTimelineLayout(options);
    canvas.width = CANVAS_WIDTH * DPR;
    canvas.height = layout.canvasHeight * DPR;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not initialize canvas 2D context.");
    }
    ctx.scale(DPR, DPR);
    renderHorizontalTimelineCanvas(ctx, options, layout);
  }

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
 * Exports the weekly schedule as a tight auto-height 2x PNG download.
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
  const filename = `${prefix}-${options.viewMode}-${options.weekStart}.png`;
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
  const marginX = 24;
  const marginY = 24;
  const maxW = pageWidth - marginX * 2;
  const maxH = pageHeight - marginY * 2;
  // Scale uniformly only to fit printable Letter Landscape bounds
  const scale = Math.min(maxW / pixelWidth, maxH / pixelHeight);
  const drawW = pixelWidth * scale;
  const drawH = pixelHeight * scale;
  const offsetX = (pageWidth - drawW) / 2;
  // Anchor cleanly near the top of the page (PDF origin is bottom-left)
  const offsetY = pageHeight - marginY - drawH;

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

  offsets.push(bytePos);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets.push(bytePos);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  offsets.push(bytePos);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(bytePos);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  const contentStream = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${offsetX.toFixed(2)} ${offsetY.toFixed(2)} cm\n/Im0 Do\nQ\n`;
  offsets.push(bytePos);
  pushStr(
    `5 0 obj\n<< /Length ${encoder.encode(contentStream).byteLength} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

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
 * Exports the weekly schedule as a single-page Letter Landscape PDF download.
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
  const filename = `${prefix}-${options.viewMode}-${options.weekStart}.pdf`;
  triggerBlobDownload(pdfBlob, filename);
  return filename;
}
