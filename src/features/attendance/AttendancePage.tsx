import { useCallback, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AttendanceHistory } from "@/features/attendance/AttendanceHistory";
import { AttendanceOverridesGrid } from "@/features/attendance/AttendanceOverridesGrid";
import { ClockCard } from "@/features/attendance/ClockCard";
import { useAuth } from "@/hooks/useAuth";

export function AttendancePage() {
  const { user, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState<string>("team");
  const [refreshKey, setRefreshKey] = useState(0);
  const [focusTarget, setFocusTarget] = useState<{
    date: string;
    userId: string;
  } | null>(null);

  const handleDataChanged = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const userId = user?.id ?? null;

  const handleOpenAdminFix = useCallback(
    (workDate: string) => {
      if (!isAdmin || !userId) return;
      setActiveTab("team");
      setFocusTarget({ date: workDate, userId });
    },
    [isAdmin, userId]
  );

  const handleClearFocus = useCallback(() => {
    setFocusTarget(null);
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="TIME & ROSTER"
        title="Attendance & Clock"
        subtitle={
          isAdmin
            ? "Clock in/out, review your history, manage daily overrides, and audit punch times."
            : "Server-timestamped clock-in/out and your personal attendance history."
        }
      />

      <ClockCard
        refreshKey={refreshKey}
        onClockChange={handleDataChanged}
        onOpenAdminFix={isAdmin ? handleOpenAdminFix : undefined}
      />

      {isAdmin ? (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-4">
          <div className="border-b border-[#E5E5E3]">
            <TabsList variant="line" className="gap-4">
              <TabsTrigger value="team" className="min-h-10 px-1 pb-2.5 text-sm">
                Attendance & Overrides
              </TabsTrigger>
              <TabsTrigger value="mine" className="min-h-10 px-1 pb-2.5 text-sm">
                My History
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="team">
            <AttendanceOverridesGrid
              refreshKey={refreshKey}
              focusDate={focusTarget?.date ?? null}
              focusUserId={focusTarget?.userId ?? null}
              onClearFocus={handleClearFocus}
              onDataMutated={handleDataChanged}
            />
          </TabsContent>

          <TabsContent value="mine">
            <AttendanceHistory refreshKey={refreshKey} />
          </TabsContent>
        </Tabs>
      ) : (
        <section className="space-y-3">
          <h2 className="text-[11px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
            My Attendance History
          </h2>
          <AttendanceHistory refreshKey={refreshKey} />
        </section>
      )}
    </div>
  );
}
