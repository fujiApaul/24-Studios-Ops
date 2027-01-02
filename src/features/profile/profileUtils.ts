import { formatStudioDate, getStudioToday } from "@/lib/format";

const ALLOWED_AVATAR_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MAX_RAW_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB raw input limit
const TARGET_AVATAR_SIZE = 512;
const TARGET_MAX_OUTPUT_BYTES = 200 * 1024; // 200 KB target output

function parseYmd(ymd: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  return [year, month, day];
}

/**
 * Calculates exact calendar age in years based on Asia/Manila today's date.
 */
export function calculateAge(
  birthdate: string | null | undefined,
  todayYmd: string = getStudioToday()
): number | null {
  if (!birthdate) return null;
  const birth = parseYmd(birthdate);
  const today = parseYmd(todayYmd);
  if (!birth || !today) return null;

  const [bY, bM, bD] = birth;
  const [tY, tM, tD] = today;

  let age = tY - bY;
  if (tM < bM || (tM === bM && tD < bD)) {
    age -= 1;
  }

  return age >= 0 ? age : null;
}

/**
 * Formats employment tenure cleanly (e.g., "2 yrs 4 mos", "5 mos", "< 1 mo", "Not set").
 */
export function formatTenure(
  hiredAt: string | null | undefined,
  todayYmd: string = getStudioToday()
): string {
  if (!hiredAt) return "Not set";
  const hired = parseYmd(hiredAt);
  const today = parseYmd(todayYmd);
  if (!hired || !today) return "Not set";

  if (hiredAt > todayYmd) {
    return `Starts ${formatStudioDate(hiredAt)}`;
  }

  const [hY, hM, hD] = hired;
  const [tY, tM, tD] = today;

  let totalMonths = (tY - hY) * 12 + (tM - hM);
  if (tD < hD) {
    totalMonths -= 1;
  }

  if (totalMonths < 1) return "< 1 mo";

  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;

  const yearLabel = years === 1 ? "1 yr" : `${years} yrs`;
  const monthLabel = months === 1 ? "1 mo" : `${months} mos`;

  if (years > 0 && months > 0) return `${yearLabel} ${monthLabel}`;
  if (years > 0) return yearLabel;
  return monthLabel;
}

/**
 * Extracts the storage object path inside the public 'avatars' bucket from a URL.
 */
export function extractAvatarStoragePath(
  avatarUrl: string | null | undefined
): string | null {
  if (!avatarUrl) return null;
  const marker = "/storage/v1/object/public/avatars/";
  const idx = avatarUrl.indexOf(marker);
  if (idx === -1) return null;
  const afterMarker = avatarUrl.slice(idx + marker.length).split("?")[0] ?? "";
  const decoded = decodeURIComponent(afterMarker).trim();
  return decoded.length > 0 ? decoded : null;
}

export interface ResizedAvatarResult {
  blob: Blob;
  ext: "webp" | "jpg";
  contentType: "image/webp" | "image/jpeg";
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read the selected image file."));
    };
    img.src = objectUrl;
  });
}

/**
 * Validates, center-crops to a 512x512 square, and compresses an avatar image
 * to WebP (with JPEG fallback) targeting <= 200 KB.
 */
export async function resizeAvatarToBlob(
  file: File
): Promise<ResizedAvatarResult> {
  if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
    throw new Error("Please select a JPEG, PNG, or WebP image.");
  }

  if (file.size > MAX_RAW_AVATAR_BYTES) {
    throw new Error("Image must be 5 MB or smaller.");
  }

  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (srcW <= 0 || srcH <= 0) {
    throw new Error("Invalid image dimensions.");
  }

  const cropSize = Math.min(srcW, srcH);
  const sx = Math.floor((srcW - cropSize) / 2);
  const sy = Math.floor((srcH - cropSize) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = TARGET_AVATAR_SIZE;
  canvas.height = TARGET_AVATAR_SIZE;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize image processor.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    img,
    sx,
    sy,
    cropSize,
    cropSize,
    0,
    0,
    TARGET_AVATAR_SIZE,
    TARGET_AVATAR_SIZE
  );

  // Prefer WebP, step down quality if needed to stay under 200 KB
  let webpBlob = await canvasToBlob(canvas, "image/webp", 0.85);
  if (webpBlob && webpBlob.type === "image/webp") {
    if (webpBlob.size > TARGET_MAX_OUTPUT_BYTES) {
      const smaller = await canvasToBlob(canvas, "image/webp", 0.72);
      if (smaller && smaller.type === "image/webp") {
        webpBlob = smaller;
      }
    }
    return {
      blob: webpBlob,
      ext: "webp",
      contentType: "image/webp",
    };
  }

  // Fallback to JPEG if browser lacks WebP encoding
  let jpegBlob = await canvasToBlob(canvas, "image/jpeg", 0.85);
  if (jpegBlob && jpegBlob.size > TARGET_MAX_OUTPUT_BYTES) {
    const smallerJpeg = await canvasToBlob(canvas, "image/jpeg", 0.72);
    if (smallerJpeg) jpegBlob = smallerJpeg;
  }

  if (!jpegBlob) {
    throw new Error("Failed to compress avatar image.");
  }

  return {
    blob: jpegBlob,
    ext: "jpg",
    contentType: "image/jpeg",
  };
}
