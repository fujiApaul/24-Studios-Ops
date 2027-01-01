import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Store,
  Wallet,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  formatSettingsError,
  isSettingsDirty,
  toSettingsFormState,
  validateSettingsForm,
  type SettingsFormState,
} from "@/features/settings/types";
import { formatStudioDateTime } from "@/lib/format";
import { useOnlineStatus } from "@/lib/offline";
import { supabase, type StudioSettings } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const EMPTY_FORM: SettingsFormState = {
  studioName: "",
  defaultReservationFee: "300.00",
  digitalDeliverySlaHours: "24",
  autoCreateKanbanOnOrder: true,
  halfDayMinHours: "3.00",
  fullDayMinHours: "6.00",
};

function formatThresholdHour(value: number): string {
  return Number.isInteger(value) ? `${value.toFixed(1)}h` : `${value.toFixed(2).replace(/0$/, "")}h`;
}

export function SettingsPage() {
  const isOnline = useOnlineStatus();

  const [saved, setSaved] = useState<StudioSettings | null>(null);
  const [form, setForm] = useState<SettingsFormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const submitLockRef = useRef(false);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data, error } = await supabase
        .from("studio_settings")
        .select("*")
        .eq("id", 1)
        .single();

      if (!active) return;

      if (error || !data) {
        const msg = formatSettingsError(error ?? "Studio settings row not found.");
        setLoadError(msg);
        toast.error(msg);
        setLoading(false);
        return;
      }

      setLoadError(null);
      setSaveError(null);
      setSaved(data);
      setForm(toSettingsFormState(data));
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [reloadNonce]);

  const dirty = useMemo(
    () => (saved ? isSettingsDirty(form, saved) : false),
    [form, saved]
  );

  const validation = useMemo(() => validateSettingsForm(form), [form]);

  const tierPreview = useMemo(() => {
    const half = Number(form.halfDayMinHours);
    const full = Number(form.fullDayMinHours);
    if (
      form.halfDayMinHours.trim().length === 0 ||
      form.fullDayMinHours.trim().length === 0 ||
      !Number.isFinite(half) ||
      !Number.isFinite(full) ||
      half <= 0 ||
      full <= half ||
      full > 24
    ) {
      return null;
    }

    const halfUpper = Math.max(half, Math.round((full - 0.01) * 100) / 100);
    return {
      below: `< ${formatThresholdHour(half)}`,
      halfRange: `${formatThresholdHour(half)}–${halfUpper.toFixed(2)}h`,
      full: `≥ ${formatThresholdHour(full)}`,
    };
  }, [form.halfDayMinHours, form.fullDayMinHours]);

  const handleRefresh = () => {
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleReset = () => {
    if (!saved) return;
    setForm(toSettingsFormState(saved));
    setSaveError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitLockRef.current || !saved || !dirty) return;

    if (!isOnline) {
      setSaveError("You are offline. Reconnect before saving studio settings.");
      return;
    }

    if (!validation.valid) {
      setSaveError(validation.error);
      return;
    }

    submitLockRef.current = true;
    setSaving(true);
    setSaveError(null);

    try {
      const { parsed } = validation;
      const { data, error } = await supabase
        .from("studio_settings")
        .update({
          studio_name: parsed.studioName,
          default_reservation_fee: parsed.defaultReservationFee,
          digital_delivery_sla_hours: parsed.digitalDeliverySlaHours,
          auto_create_kanban_on_order: parsed.autoCreateKanbanOnOrder,
          half_day_min_hours: parsed.halfDayMinHours,
          full_day_min_hours: parsed.fullDayMinHours,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error || !data) {
        const msg = formatSettingsError(error);
        setSaveError(msg);
        toast.error(msg);
        return;
      }

      setSaved(data);
      setForm(toSettingsFormState(data));
      toast.success("Studio settings saved.");
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="STUDIO CONFIG"
        title="Studio Settings"
        subtitle="Manage studio identity, booking deposit defaults, delivery SLA, and daily-rate attendance thresholds."
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={handleRefresh}
            disabled={loading || saving}
            className="min-h-11 rounded-md border-[#E5E5E3] px-3.5"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      {!isOnline && (
        <div className="flex items-center gap-2.5 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm font-medium text-status-danger">
          <WifiOff className="size-4 shrink-0" />
          <span>
            You are offline. Settings updates are disabled until connection is
            restored.
          </span>
        </div>
      )}

      {loading ? (
        <Card className="flex min-h-56 items-center justify-center rounded-md border border-[#E5E5E3] bg-card p-6 ring-0">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading studio settings...
          </div>
        </Card>
      ) : loadError || !saved ? (
        <div className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
          {loadError ?? "Studio settings could not be loaded."}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Card 1: Studio Identity & Locale */}
          <Card className="rounded-md border border-[#E5E5E3] bg-card p-5 ring-0">
            <div className="mb-4 flex items-center gap-2 border-b border-[#E5E5E3] pb-3">
              <Store className="size-4 text-brand" />
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Studio Identity &amp; Locale
                </h2>
                <p className="text-xs text-muted-foreground">
                  Display name and locked operational locale rules.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="max-w-md space-y-1.5">
                <Label htmlFor="studio-name" className="text-xs font-medium">
                  Studio Name
                </Label>
                <Input
                  id="studio-name"
                  type="text"
                  maxLength={120}
                  value={form.studioName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, studioName: e.target.value }))
                  }
                  disabled={saving || !isOnline}
                  className="min-h-11 rounded-md border-[#E5E5E3]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Studio Timezone
                    </span>
                    <Badge
                      variant="outline"
                      className="rounded-md border-[#E5E5E3] bg-card px-1.5 py-0 text-[10px] font-semibold text-muted-foreground uppercase"
                    >
                      <Lock className="size-2.5" />
                      Locked
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
                    {saved.timezone} (GMT+8)
                  </p>
                </div>

                <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Currency
                    </span>
                    <Badge
                      variant="outline"
                      className="rounded-md border-[#E5E5E3] bg-card px-1.5 py-0 text-[10px] font-semibold text-muted-foreground uppercase"
                    >
                      <Lock className="size-2.5" />
                      Locked
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {saved.currency_code} (₱)
                  </p>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Timezone and currency are locked to protect Manila payroll
                cutoff windows, payment-date dashboard buckets, and peso
                formatting across the app.
              </p>
            </div>
          </Card>

          {/* Card 2: POS & Fulfillment Defaults */}
          <Card className="rounded-md border border-[#E5E5E3] bg-card p-5 ring-0">
            <div className="mb-4 flex items-center gap-2 border-b border-[#E5E5E3] pb-3">
              <Wallet className="size-4 text-brand" />
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  POS &amp; Fulfillment Defaults
                </h2>
                <p className="text-xs text-muted-foreground">
                  Default deposit presets, Google Drive delivery SLA, and Kanban
                  handoff behavior.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="default-deposit"
                    className="text-xs font-medium"
                  >
                    Default Reservation Deposit (₱)
                  </Label>
                  <Input
                    id="default-deposit"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={form.defaultReservationFee}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        defaultReservationFee: e.target.value,
                      }))
                    }
                    disabled={saving || !isOnline}
                    className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
                  />
                  <p className="text-xs text-muted-foreground">
                    Pre-fills the reservation deposit preset for confirmed
                    bookings at POS.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="delivery-sla"
                    className="text-xs font-medium"
                  >
                    Digital Delivery SLA (hours)
                  </Label>
                  <Input
                    id="delivery-sla"
                    type="number"
                    inputMode="numeric"
                    step="1"
                    min="1"
                    max="168"
                    value={form.digitalDeliverySlaHours}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        digitalDeliverySlaHours: e.target.value,
                      }))
                    }
                    disabled={saving || !isOnline}
                    className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
                  />
                  <p className="text-xs text-muted-foreground">
                    Sets the due countdown on newly created shoot Kanban cards
                    (1–168 hours from session time).
                  </p>
                </div>
              </div>

              <div className="flex min-h-14 items-center justify-between gap-4 rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-4 py-3">
                <div className="min-w-0">
                  <Label
                    htmlFor="auto-create-kanban"
                    className="text-sm font-medium text-foreground"
                  >
                    Auto-Create Kanban Shoot Card
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Sets the default state of the Kanban handoff toggle on new
                    POS orders.
                  </p>
                </div>
                <Switch
                  id="auto-create-kanban"
                  checked={form.autoCreateKanbanOnOrder}
                  onCheckedChange={(checked) =>
                    setForm((prev) => ({
                      ...prev,
                      autoCreateKanbanOnOrder: checked,
                    }))
                  }
                  disabled={saving || !isOnline}
                />
              </div>
            </div>
          </Card>

          {/* Card 3: Attendance & Payroll Thresholds */}
          <Card className="rounded-md border border-[#E5E5E3] bg-card p-5 ring-0">
            <div className="mb-4 flex items-center gap-2 border-b border-[#E5E5E3] pb-3">
              <Clock className="size-4 text-brand" />
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Attendance &amp; Payroll Thresholds
                </h2>
                <p className="text-xs text-muted-foreground">
                  Minimum worked hours per day used to derive 0.50 and 1.00 day
                  credits.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="half-day-hours"
                    className="text-xs font-medium"
                  >
                    Half-Day Minimum Hours
                  </Label>
                  <Input
                    id="half-day-hours"
                    type="number"
                    inputMode="decimal"
                    step="0.25"
                    min="0.25"
                    max="23.75"
                    value={form.halfDayMinHours}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        halfDayMinHours: e.target.value,
                      }))
                    }
                    disabled={saving || !isOnline}
                    className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="full-day-hours"
                    className="text-xs font-medium"
                  >
                    Full-Day Minimum Hours
                  </Label>
                  <Input
                    id="full-day-hours"
                    type="number"
                    inputMode="decimal"
                    step="0.25"
                    min="0.5"
                    max="24"
                    value={form.fullDayMinHours}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        fullDayMinHours: e.target.value,
                      }))
                    }
                    disabled={saving || !isOnline}
                    className="min-h-11 rounded-md border-[#E5E5E3] tabular-nums"
                  />
                </div>
              </div>

              {tierPreview ? (
                <div className="rounded-md border border-[#E5E5E3] bg-[#F8F8F7] px-4 py-3">
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Live Tier Preview
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground tabular-nums">
                    <span>
                      {tierPreview.below} →{" "}
                      <span className="text-muted-foreground">0.00 day</span>
                    </span>
                    <span className="text-muted-foreground">·</span>
                    <span>
                      {tierPreview.halfRange} →{" "}
                      <span className="text-status-warning">0.50 day</span>
                    </span>
                    <span className="text-muted-foreground">·</span>
                    <span>
                      {tierPreview.full} →{" "}
                      <span className="text-status-success">1.00 day</span>
                    </span>
                  </p>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-3.5 py-2.5 text-xs text-status-danger">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    Enter valid thresholds where{" "}
                    <span className="font-semibold">
                      0 &lt; half-day &lt; full-day ≤ 24
                    </span>{" "}
                    hours.
                  </span>
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                Threshold updates apply immediately to open attendance summaries
                and live payroll previews. They{" "}
                <span className="font-medium text-foreground">never</span> alter
                already finalized payroll runs.
              </p>
            </div>
          </Card>

          {saveError && (
            <div className="flex items-start gap-2 rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3 text-sm text-status-danger">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}

          {/* Action Bar & Audit Metadata */}
          <Card className="flex flex-col gap-3 rounded-md border border-[#E5E5E3] bg-card px-5 py-4 ring-0 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Last updated: {formatStudioDateTime(saved.updated_at)} (Manila)
              </span>
              {dirty && (
                <Badge
                  variant="outline"
                  className="rounded-md border-status-warning-border bg-status-warning-subtle px-2 py-0.5 text-[10px] font-semibold text-status-warning uppercase"
                >
                  Unsaved changes
                </Badge>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              <Button
                type="button"
                variant="outline"
                disabled={!dirty || saving}
                onClick={handleReset}
                className="min-h-11 rounded-md border-[#E5E5E3] px-4"
              >
                <RotateCcw className="size-4" />
                Reset Changes
              </Button>
              <Button
                type="submit"
                disabled={!dirty || saving || !isOnline || !validation.valid}
                className="min-h-11 rounded-md bg-primary px-5 text-primary-foreground hover:bg-[#75171A]"
              >
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="size-4" />
                    Save Settings
                  </>
                )}
              </Button>
            </div>
          </Card>
        </form>
      )}
    </div>
  );
}
