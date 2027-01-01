import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LINKED_CHILD_ORDER_SELECT,
  TASK_SELECT_WITH_ORDER,
  computeDailyProgress,
  enrichTask,
  formatKanbanError,
  groupLinkedChildrenByParent,
  studioYmdStartIso,
  type AddonLookupItem,
  type BackdropLookupItem,
  type DailyProgressSummary,
  type EnrichedTask,
  type LinkedChildOrderRel,
  type PackageLookupItem,
  type TaskWithOrder,
} from "@/features/kanban/types";
import { getStudioToday } from "@/lib/format";
import { supabase, type StaffDirectoryEntry } from "@/lib/supabase";

export interface UseKanbanDataResult {
  studioToday: string;
  activeTasks: EnrichedTask[];
  todayDoneTasks: EnrichedTask[];
  staffDirectory: StaffDirectoryEntry[];
  staffById: Map<string, StaffDirectoryEntry>;
  dailyProgress: DailyProgressSummary;
  packageMap: Map<string, PackageLookupItem>;
  addonMap: Map<string, AddonLookupItem>;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  nowMs: number;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  setActiveRawTasks: React.Dispatch<React.SetStateAction<TaskWithOrder[]>>;
  setTodayDoneRawTasks: React.Dispatch<React.SetStateAction<TaskWithOrder[]>>;
  enrichSingle: (task: TaskWithOrder) => EnrichedTask;
}

async function fetchLinkedChildrenForTasks(
  tasks: readonly TaskWithOrder[]
): Promise<LinkedChildOrderRel[]> {
  const parentOrderIds = Array.from(
    new Set(
      tasks
        .map((t) => t.order_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )
  );
  if (parentOrderIds.length === 0) return [];

  const { data, error } = await supabase
    .from("orders")
    .select(LINKED_CHILD_ORDER_SELECT)
    .in("parent_order_id", parentOrderIds)
    .neq("payment_status", "voided")
    .order("created_at", { ascending: true });

  if (error) {
    return [];
  }
  return (data ?? []) as unknown as LinkedChildOrderRel[];
}

export function useKanbanData(): UseKanbanDataResult {
  const studioToday = getStudioToday();

  const [activeRawTasks, setActiveRawTasks] = useState<TaskWithOrder[]>([]);
  const [todayDoneRawTasks, setTodayDoneRawTasks] = useState<TaskWithOrder[]>([]);
  const [linkedChildren, setLinkedChildren] = useState<LinkedChildOrderRel[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<StaffDirectoryEntry[]>([]);
  const [packages, setPackages] = useState<PackageLookupItem[]>([]);
  const [addons, setAddons] = useState<AddonLookupItem[]>([]);
  const [backdrops, setBackdrops] = useState<BackdropLookupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const catalogLoadedRef = useRef(false);

  const loadData = useCallback(async (options?: { silent?: boolean }) => {
    const today = getStudioToday();
    if (!options?.silent) {
      setRefreshing(true);
    }

    try {
      const activePromise = supabase
        .from("tasks")
        .select(TASK_SELECT_WITH_ORDER)
        .eq("is_archived", false)
        .neq("status", "done")
        .order("position", { ascending: true })
        .order("created_at", { ascending: true });

      const todayDonePromise = supabase
        .from("tasks")
        .select(TASK_SELECT_WITH_ORDER)
        .eq("is_archived", false)
        .eq("status", "done")
        .or(`scheduled_date.eq.${today},completed_at.gte.${studioYmdStartIso(today)}`)
        .order("completed_at", { ascending: false });

      const staffPromise = supabase.rpc("get_staff_directory");

      if (!catalogLoadedRef.current) {
        const [activeRes, doneRes, staffRes, pkgRes, addonRes, bdRes] =
          await Promise.all([
            activePromise,
            todayDonePromise,
            staffPromise,
            supabase
              .from("packages")
              .select(
                "id, name, duration_mins, included_strips, included_polaroids, included_postcards, perks_summary"
              ),
            supabase
              .from("addons")
              .select("id, name, category, requires_editing"),
            supabase.from("backdrops").select("id, name, hex_color"),
          ]);

        const firstErr =
          activeRes.error ??
          doneRes.error ??
          staffRes.error ??
          pkgRes.error ??
          addonRes.error ??
          bdRes.error;

        if (firstErr) {
          setError(formatKanbanError(firstErr));
          return;
        }

        const loadedActive = (activeRes.data ?? []) as unknown as TaskWithOrder[];
        const loadedDone = (doneRes.data ?? []) as unknown as TaskWithOrder[];
        const children = await fetchLinkedChildrenForTasks([
          ...loadedActive,
          ...loadedDone,
        ]);

        setActiveRawTasks(loadedActive);
        setTodayDoneRawTasks(loadedDone);
        setLinkedChildren(children);
        setStaffDirectory(staffRes.data ?? []);
        setPackages(pkgRes.data ?? []);
        setAddons(addonRes.data ?? []);
        setBackdrops(bdRes.data ?? []);
        catalogLoadedRef.current = true;
        setError(null);
        setNowMs(Date.now());
        return;
      }

      const [activeRes, doneRes, staffRes] = await Promise.all([
        activePromise,
        todayDonePromise,
        staffPromise,
      ]);

      const firstErr = activeRes.error ?? doneRes.error ?? staffRes.error;
      if (firstErr) {
        setError(formatKanbanError(firstErr));
        return;
      }

      const loadedActive = (activeRes.data ?? []) as unknown as TaskWithOrder[];
      const loadedDone = (doneRes.data ?? []) as unknown as TaskWithOrder[];
      const children = await fetchLinkedChildrenForTasks([
        ...loadedActive,
        ...loadedDone,
      ]);

      setActiveRawTasks(loadedActive);
      setTodayDoneRawTasks(loadedDone);
      setLinkedChildren(children);
      setStaffDirectory(staffRes.data ?? []);
      setError(null);
      setNowMs(Date.now());
    } catch (err) {
      setError(formatKanbanError(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const today = getStudioToday();

    const loadInitial = async () => {
      try {
        const [activeRes, doneRes, staffRes, pkgRes, addonRes, bdRes] =
          await Promise.all([
            supabase
              .from("tasks")
              .select(TASK_SELECT_WITH_ORDER)
              .eq("is_archived", false)
              .neq("status", "done")
              .order("position", { ascending: true })
              .order("created_at", { ascending: true }),
            supabase
              .from("tasks")
              .select(TASK_SELECT_WITH_ORDER)
              .eq("is_archived", false)
              .eq("status", "done")
              .or(`scheduled_date.eq.${today},completed_at.gte.${studioYmdStartIso(today)}`)
              .order("completed_at", { ascending: false }),
            supabase.rpc("get_staff_directory"),
            supabase
              .from("packages")
              .select(
                "id, name, duration_mins, included_strips, included_polaroids, included_postcards, perks_summary"
              ),
            supabase
              .from("addons")
              .select("id, name, category, requires_editing"),
            supabase.from("backdrops").select("id, name, hex_color"),
          ]);

        if (!active) return;

        const firstErr =
          activeRes.error ??
          doneRes.error ??
          staffRes.error ??
          pkgRes.error ??
          addonRes.error ??
          bdRes.error;

        if (firstErr) {
          setError(formatKanbanError(firstErr));
          return;
        }

        const loadedActive = (activeRes.data ?? []) as unknown as TaskWithOrder[];
        const loadedDone = (doneRes.data ?? []) as unknown as TaskWithOrder[];
        const children = await fetchLinkedChildrenForTasks([
          ...loadedActive,
          ...loadedDone,
        ]);

        if (!active) return;

        setActiveRawTasks(loadedActive);
        setTodayDoneRawTasks(loadedDone);
        setLinkedChildren(children);
        setStaffDirectory(staffRes.data ?? []);
        setPackages(pkgRes.data ?? []);
        setAddons(addonRes.data ?? []);
        setBackdrops(bdRes.data ?? []);
        catalogLoadedRef.current = true;
        setError(null);
        setNowMs(Date.now());
      } catch (err) {
        if (!active) return;
        setError(formatKanbanError(err));
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void loadInitial();

    return () => {
      active = false;
    };
  }, []);

  // Keep 24h Drive SLA countdowns live every 30 seconds
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const packageMap = useMemo(() => {
    const map = new Map<string, PackageLookupItem>();
    for (const pkg of packages) map.set(pkg.id, pkg);
    return map;
  }, [packages]);

  const addonMap = useMemo(() => {
    const map = new Map<string, AddonLookupItem>();
    for (const addon of addons) map.set(addon.id, addon);
    return map;
  }, [addons]);

  const backdropById = useMemo(() => {
    const map = new Map<string, BackdropLookupItem>();
    for (const bd of backdrops) map.set(bd.id, bd);
    return map;
  }, [backdrops]);

  const backdropByName = useMemo(() => {
    const map = new Map<string, BackdropLookupItem>();
    for (const bd of backdrops) map.set(bd.name.trim().toLowerCase(), bd);
    return map;
  }, [backdrops]);

  const linkedChildrenByParentId = useMemo(
    () => groupLinkedChildrenByParent(linkedChildren),
    [linkedChildren]
  );

  const staffById = useMemo(() => {
    const map = new Map<string, StaffDirectoryEntry>();
    for (const member of staffDirectory) map.set(member.id, member);
    return map;
  }, [staffDirectory]);

  const enrichSingle = useCallback(
    (task: TaskWithOrder): EnrichedTask =>
      enrichTask(
        task,
        packageMap,
        addonMap,
        backdropById,
        backdropByName,
        linkedChildrenByParentId
      ),
    [packageMap, addonMap, backdropById, backdropByName, linkedChildrenByParentId]
  );

  const activeTasks = useMemo(
    () =>
      activeRawTasks.map((task) =>
        enrichTask(
          task,
          packageMap,
          addonMap,
          backdropById,
          backdropByName,
          linkedChildrenByParentId
        )
      ),
    [
      activeRawTasks,
      packageMap,
      addonMap,
      backdropById,
      backdropByName,
      linkedChildrenByParentId,
    ]
  );

  const todayDoneTasks = useMemo(
    () =>
      todayDoneRawTasks.map((task) =>
        enrichTask(
          task,
          packageMap,
          addonMap,
          backdropById,
          backdropByName,
          linkedChildrenByParentId
        )
      ),
    [
      todayDoneRawTasks,
      packageMap,
      addonMap,
      backdropById,
      backdropByName,
      linkedChildrenByParentId,
    ]
  );

  const dailyProgress = useMemo(
    () =>
      computeDailyProgress(
        [...activeRawTasks, ...todayDoneRawTasks],
        studioToday,
        staffDirectory
      ),
    [activeRawTasks, todayDoneRawTasks, studioToday, staffDirectory]
  );

  return {
    studioToday,
    activeTasks,
    todayDoneTasks,
    staffDirectory,
    staffById,
    dailyProgress,
    packageMap,
    addonMap,
    loading,
    refreshing,
    error,
    nowMs,
    refresh: loadData,
    setActiveRawTasks,
    setTodayDoneRawTasks,
    enrichSingle,
  };
}
