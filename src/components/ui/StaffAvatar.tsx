import { useState } from "react";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import { getStaffInitials } from "@/features/payroll/types";
import { cn } from "@/lib/utils";

type StaffAvatarSize = "sm" | "md" | "lg" | "xl";

interface StaffAvatarProps {
  userId?: string | null;
  fullName: string;
  avatarUrl?: string | null;
  scheduleColor?: string | null;
  size?: StaffAvatarSize;
  className?: string;
}

const SIZE_CLASSES: Record<StaffAvatarSize, string> = {
  sm: "size-8 text-xs",
  md: "size-9 text-xs",
  lg: "size-12 text-sm",
  xl: "size-20 text-xl sm:size-24 sm:text-2xl",
};

export function StaffAvatar({
  userId,
  fullName,
  avatarUrl,
  scheduleColor,
  size = "sm",
  className,
}: StaffAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmedUrl = avatarUrl?.trim() || null;
  const showImage = Boolean(trimmedUrl) && failedUrl !== trimmedUrl;

  if (showImage && trimmedUrl) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E5E5E3] bg-secondary",
          SIZE_CLASSES[size],
          className
        )}
      >
        <img
          src={trimmedUrl}
          alt={fullName}
          onError={() => setFailedUrl(trimmedUrl)}
          className="size-full rounded-full object-cover"
        />
      </span>
    );
  }

  const swatch = resolveStaffScheduleColor(userId ?? fullName, scheduleColor);

  return (
    <span
      aria-label={fullName}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border font-semibold select-none",
        SIZE_CLASSES[size],
        className
      )}
      style={{
        backgroundColor: swatch.bg,
        borderColor: swatch.border,
        color: swatch.text,
      }}
    >
      {getStaffInitials(fullName)}
    </span>
  );
}
