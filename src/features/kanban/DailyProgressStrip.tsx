import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { resolveStaffScheduleColor } from "@/features/attendance/scheduleColors";
import {
  getFirstName,
  type DailyProgressSummary,
} from "@/features/kanban/types";
import { formatStudioShortDay } from "@/lib/format";

interface DailyProgressStripProps {
  progress: DailyProgressSummary;
  studioToday: string;
  loading?: boolean;
}

export function DailyProgressStrip({
  progress,
  studioToday,
  loading = false,
}: DailyProgressStripProps) {
  const [expanded, setExpanded] = useState(false);
  const shortDay = formatStudioShortDay(studioToday);
  const hasStaffBreakdown = !loading && progress.byStaff.length > 0;

  return (
    <section
      aria-label="Today's progress summary"
      className="rounded-md border border-[#E5E5E3] bg-card px-3.5 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
          <div className="flex shrink-0 items-center gap-1.5 text-xs">
            <span className="font-semibold text-foreground">
              Today&rsquo;s Progress
            </span>
            <span className="text-muted-foreground">· {shortDay.monthDay}</span>
          </div>

          <div className="h-1.5 w-28 shrink-0 overflow-hidden rounded-full bg-secondary sm:w-40">
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: loading ? "0%" : `${progress.pct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
            <span className="font-semibold text-foreground">
              {loading ? "–/–" : `${progress.doneCount} / ${progress.totalCount} done`}
            </span>
            {!loading && (
              <span className="text-muted-foreground">
                ({progress.dailyDone}/{progress.dailyTotal} daily ·{" "}
                {progress.shootDone}/{progress.shootTotal} shoots)
              </span>
            )}
          </div>
        </div>

        {hasStaffBreakdown && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <span>{expanded ? "Hide" : "Details"}</span>
            {expanded ? (
              <ChevronUp className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {hasStaffBreakdown && expanded && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#E5E5E3] pt-2.5">
          {progress.byStaff.map((member) => {
            const swatch = resolveStaffScheduleColor(
              member.userId,
              member.scheduleColor
            );
            const parts: string[] = [];
            if (member.dailyTotal > 0) {
              parts.push(`${member.dailyDone}/${member.dailyTotal} daily`);
            }
            if (member.shootTotal > 0) {
              parts.push(
                `${member.shootDone}/${member.shootTotal} ${member.shootTotal === 1 ? "shoot" : "shoots"}`
              );
            }
            return (
              <div
                key={member.userId}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E3] bg-background px-2 py-0.5 text-[11px]"
              >
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: swatch.accent }}
                />
                <span className="font-medium text-foreground">
                  {getFirstName(member.fullName)}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {parts.join(" · ")}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
