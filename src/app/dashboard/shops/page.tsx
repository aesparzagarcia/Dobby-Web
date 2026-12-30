"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { apiFetch, authHeaders, authHeadersForUpload, uploadsUrl } from "@/lib/api";
import { ShopCoverImage } from "@/components/ShopCoverImage";
import { isUsableWgs84Point, shopLocationError } from "@/lib/geo";
import { WriteOnly } from "@/components/dashboard/WriteOnly";
import { useAdminAccess } from "@/contexts/AdminAccessContext";
import {
  hasValidServiceAreaPolygon,
  isInsideServiceArea,
  loadServiceAreaRing,
  OUTSIDE_SERVICE_AREA_ERROR,
} from "@/lib/serviceArea";

const ShopLocationPickerMap = dynamic(
  () => import("@/components/ShopLocationPickerMap"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[200px] bg-gray-100 animate-pulse rounded-lg border border-gray-200" />
    ),
  }
);

type ShopHourWindow = {
  days: string[];
  open: string;
  close: string;
};

type Shop = {
  id: string;
  name: string;
  type: string;
  address: string;
  phone: string | null;
  phoneSecondary?: string | null;
  phone_secondary?: string | null;
  email?: string | null;
  membership?: string | null;
  isDemo?: boolean;
  logoUrl: string | null;
  status: string;
  lat?: number | null;
  lng?: number | null;
  rate?: number;
  ratingCount?: number;
  createdAt?: string;
  orderCount?: number;
  totalRevenue?: number;
  openingHour?: string | null;
  closingHour?: string | null;
  opening_hour?: string | null;
  closing_hour?: string | null;
  openingDays?: string[] | null;
  opening_days?: string[] | null;
  openingSchedules?: ShopHourWindow[] | null;
  opening_schedules?: ShopHourWindow[] | null;
};

type DueFilter = "" | "due";
type TypeFilter = "" | "SHOP" | "RESTAURANT" | "CAR_WASH" | "SERVICE_PROVIDER";
type DateParts = { y: number; m: number; d: number };
type MembershipDue = {
  expiry: DateParts;
  daysLeft: number;
  kind: "ok" | "expiring" | "expired";
};

const PAGE_SIZE = 16;

const TYPE_LABELS: Record<string, string> = {
  RESTAURANT: "Restaurante",
  SHOP: "Tienda",
  SERVICE_PROVIDER: "Servicios",
  CAR_WASH: "Autolavado",
};

function shopOpsStatusMeta(status: string | null | undefined): {
  label: string;
  badge: string;
  dot: string;
} {
  const raw = (status ?? "AVAILABLE").toUpperCase();
  if (raw === "SLOW" || raw === "LENTO") {
    return {
      label: "Lento",
      badge: "bg-white/95 text-amber-800 ring-1 ring-amber-200/80",
      dot: "bg-amber-400",
    };
  }
  if (raw === "HIGH_DEMAND" || raw === "ALTA_DEMANDA") {
    return {
      label: "Alta demanda",
      badge: "bg-white/95 text-red-700 ring-1 ring-red-200/80",
      dot: "bg-red-500",
    };
  }
  return {
    label: "Disponible",
    badge: "bg-white/95 text-emerald-700 ring-1 ring-emerald-200/80",
    dot: "bg-emerald-500",
  };
}

const WEEKDAYS: { code: string; short: string; full: string }[] = [
  { code: "MON", short: "Lun", full: "Lunes" },
  { code: "TUE", short: "Mar", full: "Martes" },
  { code: "WED", short: "Mié", full: "Miércoles" },
  { code: "THU", short: "Jue", full: "Jueves" },
  { code: "FRI", short: "Vie", full: "Viernes" },
  { code: "SAT", short: "Sáb", full: "Sábado" },
  { code: "SUN", short: "Dom", full: "Domingo" },
];

const ALL_WEEKDAYS = WEEKDAYS.map((d) => d.code);

function shopOpeningDays(shop: Shop): string[] {
  const raw = shop.openingDays ?? shop.opening_days ?? [];
  const days = raw.filter((d) => ALL_WEEKDAYS.includes(d));
  return days.length > 0 ? days : [...ALL_WEEKDAYS];
}

function formatOpeningDays(days: string[]): string {
  const selected = WEEKDAYS.filter((d) => days.includes(d.code));
  if (selected.length === 7) return "Todos los días";
  if (
    selected.length === 5 &&
    selected.every((d) => !["SAT", "SUN"].includes(d.code))
  ) {
    return "Lun–Vie";
  }
  return selected.map((d) => d.short).join(", ");
}

/** "Lunes – Sábado" when days are consecutive; otherwise shorts. */
function formatOpeningDaySpan(days: string[]): string {
  const selected = WEEKDAYS.filter((d) => days.includes(d.code));
  if (selected.length === 0) return "";
  if (selected.length === 7) return "Todos los días";
  if (selected.length === 1) return selected[0].full;
  const indexes = selected.map((d) => WEEKDAYS.findIndex((w) => w.code === d.code));
  const consecutive = indexes.every((idx, i) => i === 0 || idx === indexes[i - 1]! + 1);
  if (consecutive) {
    return `${selected[0].full} – ${selected[selected.length - 1].full}`;
  }
  return selected.map((d) => d.short).join(", ");
}

type HourDisplayGroup = {
  days: string[];
  ranges: { open: string; close: string }[];
};

function groupHourWindowsForDisplay(windows: ShopHourWindow[]): HourDisplayGroup[] {
  const groups = new Map<string, HourDisplayGroup>();
  for (const w of windows) {
    const days = WEEKDAYS.map((d) => d.code).filter((code) => w.days.includes(code));
    if (days.length === 0) continue;
    const key = days.join(",");
    const existing = groups.get(key);
    if (existing) {
      existing.ranges.push({ open: w.open, close: w.close });
    } else {
      groups.set(key, { days, ranges: [{ open: w.open, close: w.close }] });
    }
  }
  const sorted = [...groups.values()].sort((a, b) => {
    const ai = WEEKDAYS.findIndex((d) => d.code === a.days[0]);
    const bi = WEEKDAYS.findIndex((d) => d.code === b.days[0]);
    return ai - bi;
  });
  for (const g of sorted) {
    g.ranges.sort((a, b) => a.open.localeCompare(b.open));
  }
  return sorted;
}

function usesSplitHoursLayout(groups: HourDisplayGroup[]): boolean {
  return groups.length > 1 || groups.some((g) => g.ranges.length > 1);
}

function shopHours(shop: Shop): { open: string; close: string } | null {
  const open = shop.openingHour ?? shop.opening_hour ?? null;
  const close = shop.closingHour ?? shop.closing_hour ?? null;
  if (!open || !close) return null;
  return { open, close };
}

type HourWindowForm = {
  days: string[];
  openingHour: string;
  closingHour: string;
};

const MAX_HOUR_WINDOWS = 6;

const emptyHourWindow = (days: string[] = [...ALL_WEEKDAYS]): HourWindowForm => ({
  days,
  openingHour: "",
  closingHour: "",
});

function shopHourWindows(shop: Shop): ShopHourWindow[] {
  const raw = shop.openingSchedules ?? shop.opening_schedules ?? [];
  const fromJson = raw
    .map((w) => ({
      days: (w.days ?? []).filter((d) => ALL_WEEKDAYS.includes(d)),
      open: (w.open ?? "").trim(),
      close: (w.close ?? "").trim(),
    }))
    .filter((w) => w.days.length > 0 && w.open && w.close);
  if (fromJson.length > 0) return fromJson;
  const hours = shopHours(shop);
  if (!hours) return [];
  return [{ days: shopOpeningDays(shop), open: hours.open, close: hours.close }];
}

function windowsToForm(windows: ShopHourWindow[]): HourWindowForm[] {
  if (windows.length === 0) return [emptyHourWindow()];
  return windows.map((w) => ({
    days: w.days.length > 0 ? w.days : [...ALL_WEEKDAYS],
    openingHour: w.open,
    closingHour: w.close,
  }));
}

function addHourWindow(schedules: HourWindowForm[]): HourWindowForm[] {
  if (schedules.length >= MAX_HOUR_WINDOWS) return schedules;
  const last = schedules[schedules.length - 1];
  const days = last?.days.length ? [...last.days] : [...ALL_WEEKDAYS];
  return [...schedules, emptyHourWindow(days)];
}

function toggleScheduleDay(
  schedules: HourWindowForm[],
  index: number,
  code: string
): HourWindowForm[] {
  const current = schedules[index];
  if (!current) return schedules;
  const selected = current.days.includes(code);
  if (selected) {
    if (current.days.length === 1) return schedules;
    return schedules.map((s, i) =>
      i === index ? { ...s, days: s.days.filter((d) => d !== code) } : s
    );
  }
  return schedules.map((s, i) =>
    i === index ? { ...s, days: [...s.days, code] } : s
  );
}

function shopSecondaryPhone(shop: Shop): string {
  return shop.phoneSecondary ?? shop.phone_secondary ?? "";
}

function mexicoTodayInput(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
}

function isoToDateInput(iso?: string): string {
  if (!iso) return mexicoTodayInput();
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return mexicoTodayInput();
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(d);
}

function formatShopDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function mexicoDateParts(value: Date | string): DateParts | null {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return null;
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(d);
  const [y, m, day] = stamp.split("-").map(Number);
  if (!y || !m || !day) return null;
  return { y, m, d: day };
}

function addOneCalendarMonth(parts: DateParts): DateParts {
  let y = parts.y;
  let m = parts.m + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { y, m, d: Math.min(parts.d, lastDay) };
}

function formatDateParts(parts: DateParts): string {
  const d = new Date(Date.UTC(parts.y, parts.m - 1, parts.d, 12));
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function calendarDaysBetween(from: DateParts, to: DateParts): number {
  const a = Date.UTC(from.y, from.m - 1, from.d);
  const b = Date.UTC(to.y, to.m - 1, to.d);
  return Math.round((b - a) / 86_400_000);
}

/** Caducidad = fecha de registro + 1 mes exacto. */
function shopMembershipDue(shop: Shop, today = mexicoDateParts(new Date())): MembershipDue | null {
  if (!shop.createdAt || !today) return null;
  const registered = mexicoDateParts(shop.createdAt);
  if (!registered) return null;
  const expiry = addOneCalendarMonth(registered);
  const daysLeft = calendarDaysBetween(today, expiry);
  const kind: MembershipDue["kind"] =
    daysLeft < 0 ? "expired" : daysLeft <= 7 ? "expiring" : "ok";
  return { expiry, daysLeft, kind };
}

function formatHoursRange(open: string, close: string) {
  return `${open} – ${close}`;
}

function hasValidShopLocation(lat: number | null, lng: number | null): boolean {
  return lat != null && lng != null && isUsableWgs84Point(lat, lng);
}

function formatMoney(n: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(n);
}

function IconSearch({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
      />
    </svg>
  );
}

function IconPlus({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
  );
}

function IconLocation({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
      />
    </svg>
  );
}

function IconStar({ className }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 20 20" aria-hidden>
      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
    </svg>
  );
}

function IconChevron({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}

function IconDots({ className }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path d="M12 8a2 2 0 110-4 2 2 0 010 4zm0 6a2 2 0 110-4 2 2 0 010 4zm0 6a2 2 0 110-4 2 2 0 010 4z" />
    </svg>
  );
}

function ShopCardHours({ windows }: { windows: ShopHourWindow[] }) {
  const groups = groupHourWindowsForDisplay(windows);
  if (groups.length === 0) return null;

  if (!usesSplitHoursLayout(groups)) {
    const g = groups[0]!;
    const range = g.ranges[0]!;
    return (
      <p className="text-[11px] text-gray-500 tabular-nums mt-0.5">
        {formatOpeningDays(g.days)} · {formatHoursRange(range.open, range.close)}
      </p>
    );
  }

  return (
    <div className="mt-1.5 rounded-lg border border-gray-100 bg-gray-50/80 px-2.5 py-1">
      {groups.map((g, i) => (
        <div
          key={g.days.join("-")}
          className={`flex items-center justify-between gap-2 py-1.5 ${
            i > 0 ? "border-t border-gray-200" : ""
          }`}
        >
          <p className="text-[11px] font-medium text-gray-800 shrink-0 leading-tight">
            {formatOpeningDaySpan(g.days)}
          </p>
          <div className="flex flex-wrap justify-end gap-1 min-w-0">
            {g.ranges.map((r) => (
              <span
                key={`${r.open}-${r.close}`}
                className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-2 py-0.5 text-[10px] font-medium text-gray-700 tabular-nums whitespace-nowrap"
              >
                {formatHoursRange(r.open, r.close)}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

type CommissionPayment = {
  id: string;
  amount: number;
  note: string | null;
  createdAt: string;
};

function CarWashCommissionButton({ shopId, shopName }: { shopId: string; shopName: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outstanding, setOutstanding] = useState(0);
  const [payments, setPayments] = useState<CommissionPayment[]>([]);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/shops/${shopId}/commission`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "No se pudo cargar el saldo");
        return;
      }
      setOutstanding(Number(data.outstandingOwed) || 0);
      setPayments(Array.isArray(data.payments) ? data.payments : []);
    } catch {
      setError("No se pudo cargar el saldo");
    } finally {
      setLoading(false);
    }
  }

  async function register(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/shops/${shopId}/commission-payments`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ amount: Number(amount), note }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "No se pudo registrar el cobro");
        return;
      }
      setAmount("");
      setNote("");
      setOutstanding(Number(data.outstandingOwed) || 0);
      await load();
    } catch {
      setError("No se pudo registrar el cobro");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void load();
        }}
        className="w-full text-sm font-medium text-dobby-700 border border-dobby-200 rounded-lg py-1.5 hover:bg-dobby-50"
      >
        Registrar cobro
      </button>
      {open ? (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-gray-900">Cobro a {shopName}</h3>
            <p className="text-sm text-gray-500 mt-1">
              Saldo de la comisión de pedidos entregados, menos lo ya cobrado.
            </p>
            <p className="text-2xl font-bold text-gray-900 mt-3 tabular-nums">
              {loading ? "…" : formatMoney(outstanding)}
            </p>
            <p className="text-xs uppercase tracking-wide text-gray-400">Por cobrar</p>
            <form onSubmit={register} className="mt-4 space-y-3">
              <div>
                <label className="block text-sm text-gray-600 mb-1">Monto cobrado</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Nota</label>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                  placeholder="Efectivo, transferencia…"
                  maxLength={200}
                />
              </div>
              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={saving || loading}
                  className="flex-1 bg-dobby-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-dobby-700 disabled:opacity-50"
                >
                  {saving ? "Guardando…" : "Registrar"}
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex-1 border border-gray-200 px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
                >
                  Cerrar
                </button>
              </div>
            </form>
            {payments.length > 0 ? (
              <ul className="mt-4 space-y-2 border-t border-gray-100 pt-3">
                {payments.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3 text-sm">
                    <span className="text-gray-500">
                      {new Date(p.createdAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}
                      {p.note ? ` · ${p.note}` : ""}
                    </span>
                    <span className="font-medium tabular-nums shrink-0">{formatMoney(p.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

function ShopCard({
  shop,
  menuOpen,
  onToggleMenu,
  onEdit,
  onDelete,
  onToggleActive,
  togglingActive,
}: {
  shop: Shop;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleActive: (active: boolean) => void;
  togglingActive: boolean;
}) {
  const { canWrite } = useAdminAccess();
  const membershipActive = (shop.membership ?? "ACTIVE") === "ACTIVE";
  const ops = shopOpsStatusMeta(shop.status);
  const due = shopMembershipDue(shop);
  const hours = shopHourWindows(shop);
  const rating =
    shop.ratingCount && shop.ratingCount > 0 && shop.rate != null
      ? shop.rate.toFixed(1)
      : "—";

  return (
    <article className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden hover:shadow-md transition-shadow w-full min-w-[280px] max-w-[340px] mx-auto flex flex-col">
      <div className="relative h-[7.5rem] bg-gray-100">
        <ShopCoverImage logoUrl={shop.logoUrl} alt={shop.name} />
        <span
          className={`absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold backdrop-blur-sm ${ops.badge}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${ops.dot}`} />
          {ops.label}
        </span>
        {due?.kind === "expired" ? (
          <span className="absolute bottom-2 left-2 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-red-600 text-white">
            Vencida
          </span>
        ) : due?.kind === "expiring" ? (
          <span className="absolute bottom-2 left-2 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500 text-white">
            Por vencer{due.daysLeft === 0 ? " hoy" : ` · ${due.daysLeft}d`}
          </span>
        ) : null}
        <div className="absolute top-2 right-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMenu();
            }}
            className="w-7 h-7 rounded-full bg-white/90 shadow border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-white"
            aria-label="Opciones"
          >
            <IconDots className="w-3.5 h-3.5" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={onToggleMenu} aria-hidden />
              <div className="absolute right-0 mt-1 w-40 bg-white rounded-lg shadow-lg border border-gray-100 py-1 z-20">
                <button
                  type="button"
                  onClick={() => {
                    onToggleMenu();
                    onEdit();
                  }}
                  className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                >
                  {canWrite ? "Editar" : "Ver"}
                </button>
                {canWrite ? (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleMenu();
                      onDelete();
                    }}
                    className="w-full text-left px-3 py-2 text-sm text-red-600 hover:bg-red-50"
                  >
                    Eliminar
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="px-3 pt-2.5 pb-2">
        <h2 className="text-sm font-semibold text-gray-900 truncate" title={shop.name}>
          {shop.name}
        </h2>
        <p className="text-[11px] text-gray-500 truncate mt-0.5">
          {TYPE_LABELS[shop.type] ?? shop.type}
          {shop.isDemo ? (
            <span className="ml-1.5 inline-flex px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 text-[10px] font-semibold">
              Demo
            </span>
          ) : null}
        </p>
        <p
          className="flex items-center gap-1 text-[11px] text-gray-500 mt-1 truncate"
          title={shop.address}
        >
          <IconLocation className="w-3 h-3 text-dobby-500 shrink-0" />
          <span className="truncate">{shop.address}</span>
        </p>
        {(shop.phone || shopSecondaryPhone(shop)) && (
          <p className="text-[11px] text-gray-500 mt-0.5 truncate" title={[shop.phone, shopSecondaryPhone(shop)].filter(Boolean).join(" · ")}>
            {[shop.phone, shopSecondaryPhone(shop)].filter(Boolean).join(" · ")}
          </p>
        )}
        {shop.email ? (
          <p className="text-[11px] text-gray-500 mt-0.5 truncate" title={shop.email}>
            {shop.email}
          </p>
        ) : null}
        {shop.createdAt ? (
          <p className="text-[11px] text-gray-500 mt-0.5">
            Registro: {formatShopDate(shop.createdAt)}
          </p>
        ) : null}
        <p className="text-[11px] text-gray-500 mt-0.5">
          Membresía: {membershipActive ? "Activa" : "Inactiva"}
        </p>
        {due ? (
          <p
            className={`text-[11px] mt-0.5 ${
              due.kind === "expired"
                ? "text-red-600 font-medium"
                : due.kind === "expiring"
                  ? "text-amber-700 font-medium"
                  : "text-gray-500"
            }`}
          >
            {due.kind === "expired"
              ? `Vencida: ${formatDateParts(due.expiry)}`
              : `Vence: ${formatDateParts(due.expiry)}`}
          </p>
        ) : null}
        {hours.length > 0 ? <ShopCardHours windows={hours} /> : null}
      </div>

      <div className="grid grid-cols-3 border-t border-gray-100 mx-4 py-2.5 gap-2 text-center">
        <div className="min-w-0 px-0.5">
          <p className="text-[10px] uppercase text-gray-400 font-medium leading-tight">Pedidos</p>
          <p className="text-sm font-bold text-gray-900 mt-1 tabular-nums">{shop.orderCount ?? 0}</p>
        </div>
        <div className="min-w-0 px-0.5">
          <p className="text-[10px] uppercase text-gray-400 font-medium leading-tight">
            Ingreso total
          </p>
          <p className="text-xs font-bold text-gray-900 mt-1 tabular-nums leading-tight">
            {formatMoney(shop.totalRevenue ?? 0)}
          </p>
        </div>
        <div className="min-w-0 px-0.5">
          <p className="text-[10px] uppercase text-gray-400 font-medium leading-tight">
            Calificación
          </p>
          <p className="text-sm font-bold text-gray-900 mt-1 flex items-center justify-center gap-0.5">
            {rating !== "—" ? (
              <>
                <IconStar className="w-3 h-3 text-amber-400 shrink-0" />
                {rating}
              </>
            ) : (
              "—"
            )}
          </p>
        </div>
      </div>

      {shop.type === "CAR_WASH" && canWrite ? (
        <div className="px-3 pb-2">
          <CarWashCommissionButton shopId={shop.id} shopName={shop.name} />
        </div>
      ) : null}

      <div className="flex items-center gap-2 px-3 py-2.5 border-t border-gray-100">
        <button
          type="button"
          role="switch"
          aria-checked={membershipActive}
          disabled={togglingActive || !canWrite}
          onClick={() => onToggleActive(!membershipActive)}
          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-dobby-500/40 disabled:opacity-50 ${
            membershipActive ? "bg-dobby-600" : "bg-gray-200"
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
              membershipActive ? "translate-x-5" : "translate-x-0.5"
            }`}
          />
        </button>
        <span className="text-xs text-gray-600">Membresía activa</span>
      </div>
    </article>
  );
}

export default function ShopsPage() {
  const { canWrite } = useAdminAccess();
  const [shops, setShops] = useState<Shop[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("");
  const [dueFilter, setDueFilter] = useState<DueFilter>("");
  const [page, setPage] = useState(1);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [modal, setModal] = useState<"closed" | "create" | "edit">("closed");
  const [form, setForm] = useState({
    name: "",
    type: "SHOP",
    address: "",
    phone: "",
    phoneSecondary: "",
    email: "",
    registeredAt: mexicoTodayInput(),
    membership: "ACTIVE",
    isDemo: false,
    logoUrl: "",
    status: "AVAILABLE",
    lat: null as number | null,
    lng: null as number | null,
    schedules: [emptyHourWindow()] as HourWindowForm[],
  });
  const [editId, setEditId] = useState<string | null>(null);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  /** True solo tras «Aplicar ubicación» en el mapa (o al editar una tienda que ya tenía pin válido). */
  const [locationFromMap, setLocationFromMap] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);

  const emptyForm = () => ({
    name: "",
    type: "SHOP",
    address: "",
    phone: "",
    phoneSecondary: "",
    email: "",
    registeredAt: mexicoTodayInput(),
    membership: "ACTIVE",
    isDemo: false,
    logoUrl: "",
    status: "AVAILABLE",
    lat: null as number | null,
    lng: null as number | null,
    schedules: [emptyHourWindow()],
  });

  function load() {
    setLoading(true);
    const q = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
    apiFetch(`/api/shops${q}`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((data) => setShops(Array.isArray(data) ? data : []))
      .catch(() => setShops([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, [statusFilter]);

  useEffect(() => {
    void loadServiceAreaRing();
  }, []);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, statusFilter, typeFilter, dueFilter]);

  const filteredShops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const today = mexicoDateParts(new Date());
    let list = [...shops];
    if (typeFilter) {
      list = list.filter((s) => s.type === typeFilter);
    }
    if (q) {
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.address.toLowerCase().includes(q) ||
          (TYPE_LABELS[s.type] ?? "").toLowerCase().includes(q) ||
          (s.phone ?? "").toLowerCase().includes(q) ||
          shopSecondaryPhone(s).toLowerCase().includes(q) ||
          (s.email ?? "").toLowerCase().includes(q)
      );
    }
    if (dueFilter === "due") {
      list = list.filter((s) => {
        const due = shopMembershipDue(s, today ?? undefined);
        return due?.kind === "expired" || due?.kind === "expiring";
      });
      list.sort((a, b) => {
        const da = shopMembershipDue(a, today ?? undefined);
        const db = shopMembershipDue(b, today ?? undefined);
        const left = da?.daysLeft ?? 9999;
        const right = db?.daysLeft ?? 9999;
        return left - right;
      });
    } else {
      list.sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });
    }
    return list;
  }, [shops, searchQuery, typeFilter, dueFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredShops.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageShops = filteredShops.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );
  const rangeStart = filteredShops.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(safePage * PAGE_SIZE, filteredShops.length);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hasValidShopLocation(form.lat, form.lng) || !locationFromMap) {
      setLocationError(shopLocationError());
      setMapPickerOpen(true);
      return;
    }
    if (
      hasValidServiceAreaPolygon() &&
      form.lat != null &&
      form.lng != null &&
      !isInsideServiceArea(form.lat, form.lng)
    ) {
      setLocationError(OUTSIDE_SERVICE_AREA_ERROR);
      setMapPickerOpen(true);
      return;
    }
    if (!form.email.trim()) {
      alert("El correo electrónico es obligatorio.");
      return;
    }
    if (!form.registeredAt) {
      alert("Indica la fecha de registro.");
      return;
    }
    for (let i = 0; i < form.schedules.length; i++) {
      const w = form.schedules[i];
      if (!w.openingHour.trim() || !w.closingHour.trim()) {
        alert(`Indica hora de apertura y cierre en el horario ${i + 1}.`);
        return;
      }
      if (w.days.length === 0) {
        alert(`Selecciona al menos un día en el horario ${i + 1}.`);
        return;
      }
    }
    setLocationError(null);
    setSaving(true);
    try {
      const url = editId ? `/api/shops/${editId}` : "/api/shops";
      const method = editId ? "PUT" : "POST";
      const body = {
        name: form.name,
        type: form.type,
        address: form.address,
        phone: form.phone || null,
        phoneSecondary: form.phoneSecondary.trim() || null,
        email: form.email.trim(),
        createdAt: form.registeredAt,
        membership: form.membership,
        isDemo: form.isDemo,
        logoUrl: form.logoUrl || null,
        status: form.status,
        lat: form.lat,
        lng: form.lng,
        opening_schedules: form.schedules.map((w) => ({
          days: w.days,
          open: w.openingHour.trim(),
          close: w.closingHour.trim(),
        })),
      };
      const res = await apiFetch(url, {
        method,
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(typeof data?.error === "string" ? data.error : "No se pudo guardar la tienda");
        return;
      }
      setModal("closed");
      setMapPickerOpen(false);
      setLocationFromMap(false);
      setLocationError(null);
      setEditId(null);
      setForm(emptyForm());
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  function openCreate() {
    setModal("create");
    setEditId(null);
    setForm(emptyForm());
    setLocationFromMap(false);
    setLocationError(null);
    setMapPickerOpen(true);
  }

  function openEdit(shop: Shop) {
    const lat =
      shop.lat != null && Number.isFinite(Number(shop.lat)) ? Number(shop.lat) : null;
    const lng =
      shop.lng != null && Number.isFinite(Number(shop.lng)) ? Number(shop.lng) : null;
    setEditId(shop.id);
    setForm({
      name: shop.name,
      type: shop.type,
      address: shop.address,
      phone: shop.phone || "",
      phoneSecondary: shopSecondaryPhone(shop),
      email: shop.email || "",
      registeredAt: isoToDateInput(shop.createdAt),
      membership: shop.membership === "INACTIVE" ? "INACTIVE" : "ACTIVE",
      isDemo: shop.isDemo === true,
      logoUrl: shop.logoUrl || "",
      status:
        shop.status === "SLOW" || shop.status === "HIGH_DEMAND" || shop.status === "AVAILABLE"
          ? shop.status
          : "AVAILABLE",
      lat,
      lng,
      schedules: windowsToForm(shopHourWindows(shop)),
    });
    const pinned = hasValidShopLocation(lat, lng);
    setLocationFromMap(pinned);
    setLocationError(pinned ? null : "Esta tienda no tiene ubicación en el mapa. Selecciónala antes de guardar.");
    setMapPickerOpen(!pinned);
    setModal("edit");
  }

  async function handleDelete(id: string) {
    if (!confirm("¿Eliminar esta tienda?")) return;
    const res = await apiFetch(`/api/shops/${id}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    if (res.ok) load();
  }

  async function handleToggleActive(shop: Shop, active: boolean) {
    setTogglingId(shop.id);
    const membership = active ? "ACTIVE" : "INACTIVE";
    try {
      const res = await apiFetch(`/api/shops/${shop.id}`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ membership }),
      });
      if (res.ok) {
        setShops((prev) =>
          prev.map((s) => (s.id === shop.id ? { ...s, membership } : s))
        );
      } else {
        const data = await res.json().catch(() => ({}));
        alert(typeof data?.error === "string" ? data.error : "No se pudo actualizar la membresía");
        load();
      }
    } finally {
      setTogglingId(null);
    }
  }

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Solo se permiten imágenes (JPEG, PNG, GIF, WebP).");
      return;
    }
    setLogoUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiFetch("/api/upload/shop-logo", {
        method: "POST",
        headers: {
          ...authHeadersForUpload(),
        },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Error al subir la imagen");
        return;
      }
      setForm((f) => ({ ...f, logoUrl: data.url }));
    } catch {
      alert("Error al subir la imagen");
    } finally {
      setLogoUploading(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  }

  return (
    <div className="p-6 lg:p-8 max-w-[1400px]">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Tiendas</h1>
          <p className="text-sm text-gray-500 mt-1 max-w-xl">
            Administra las tiendas y restaurantes registrados en la plataforma.
          </p>
        </div>
        <WriteOnly>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-dobby-600 text-white text-sm font-medium hover:bg-dobby-700 shrink-0"
          >
            <IconPlus className="w-4 h-4" />
            Añadir tienda
          </button>
        </WriteOnly>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar tienda o restaurante…"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-dobby-500/30 focus:border-dobby-400"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
          className="dashboard-filter-select pl-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm shadow-sm min-w-[180px] focus:outline-none focus:ring-2 focus:ring-dobby-500/30"
        >
          <option value="">Tipo: Todos</option>
          <option value="SHOP">Tipo: Comercios</option>
          <option value="RESTAURANT">Tipo: Restaurantes</option>
          <option value="CAR_WASH">Tipo: Autolavados</option>
          <option value="SERVICE_PROVIDER">Tipo: Servicios</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="dashboard-filter-select pl-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm shadow-sm min-w-[160px] focus:outline-none focus:ring-2 focus:ring-dobby-500/30"
        >
          <option value="">Estado: Todos</option>
          <option value="AVAILABLE">Estado: Disponible</option>
          <option value="SLOW">Estado: Lento</option>
          <option value="HIGH_DEMAND">Estado: Alta demanda</option>
        </select>
        <select
          value={dueFilter}
          onChange={(e) => setDueFilter(e.target.value as DueFilter)}
          className="dashboard-filter-select pl-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm shadow-sm min-w-[220px] focus:outline-none focus:ring-2 focus:ring-dobby-500/30"
        >
          <option value="">Vencimiento: Todos</option>
          <option value="due">Vencidos/por vencer</option>
        </select>
      </div>

      {loading ? (
        <p className="text-gray-500 py-16 text-center">Cargando tiendas…</p>
      ) : filteredShops.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-12 text-center">
          <p className="text-gray-500">
            {shops.length === 0
              ? "Aún no hay tiendas registradas."
              : dueFilter === "due"
                ? "No hay tiendas vencidas ni por vencer en los próximos 7 días."
                : "No hay tiendas que coincidan con tu búsqueda."}
          </p>
          {shops.length === 0 && (
            <WriteOnly>
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 text-sm font-medium text-dobby-600 hover:text-dobby-800"
              >
                Añadir la primera tienda
              </button>
            </WriteOnly>
          )}
        </div>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {pageShops.map((shop) => (
              <ShopCard
                key={shop.id}
                shop={shop}
                menuOpen={openMenuId === shop.id}
                onToggleMenu={() =>
                  setOpenMenuId((id) => (id === shop.id ? null : shop.id))
                }
                onEdit={() => openEdit(shop)}
                onDelete={() => handleDelete(shop.id)}
                onToggleActive={(active) => handleToggleActive(shop, active)}
                togglingActive={togglingId === shop.id}
              />
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-8 pt-4 border-t border-gray-200/80">
            <p className="text-sm text-gray-500">
              Mostrando {rangeStart} a {rangeEnd} de {filteredShops.length} tienda
              {filteredShops.length !== 1 ? "s" : ""}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="w-9 h-9 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 flex items-center justify-center"
                aria-label="Página anterior"
              >
                <IconChevron className="w-4 h-4 rotate-180" />
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter((n) => {
                  if (totalPages <= 7) return true;
                  if (n === 1 || n === totalPages) return true;
                  return Math.abs(n - safePage) <= 1;
                })
                .map((n, idx, arr) => {
                  const prev = arr[idx - 1];
                  const showEllipsis = prev != null && n - prev > 1;
                  return (
                    <span key={n} className="flex items-center gap-1">
                      {showEllipsis && (
                        <span className="px-1 text-gray-400 text-sm">…</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setPage(n)}
                        className={`min-w-[2.25rem] h-9 px-2 rounded-lg text-sm font-medium ${
                          n === safePage
                            ? "bg-dobby-600 text-white"
                            : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        {n}
                      </button>
                    </span>
                  );
                })}
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="w-9 h-9 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 flex items-center justify-center"
                aria-label="Página siguiente"
              >
                <IconChevron className="w-4 h-4" />
              </button>
            </div>
          </div>
        </>
      )}

      {modal !== "closed" && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-30">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-gray-900 mb-4">
              {modal === "create" ? "Nueva tienda" : canWrite ? "Editar tienda" : "Detalle de tienda"}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-3">
              <fieldset disabled={!canWrite} className="space-y-3 min-w-0 border-0 p-0 m-0">
              <div>
                <label className="block text-sm text-gray-600 mb-1">Nombre</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-dobby-500/30 focus:border-dobby-400 outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Tipo</label>
                <select
                  value={form.type}
                  onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="RESTAURANT">Restaurante</option>
                  <option value="SHOP">Tienda</option>
                  <option value="SERVICE_PROVIDER">Proveedor de servicios</option>
                  <option value="CAR_WASH">Autolavado</option>
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-sm text-gray-600 m-0">
                    Dirección <span className="text-red-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setMapPickerOpen(true)}
                    className="text-sm font-medium text-dobby-600 hover:text-dobby-800"
                  >
                    {locationFromMap ? "Cambiar en mapa" : "Seleccionar en mapa"}
                  </button>
                </div>
                {!locationFromMap ? (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-1.5 mb-2">
                    Obligatorio: abre el mapa, coloca el pin sobre la tienda y pulsa «Aplicar ubicación».
                  </p>
                ) : null}
                {locationError ? (
                  <p className="text-xs text-red-600 mb-2">{locationError}</p>
                ) : locationFromMap && form.lat != null && form.lng != null ? (
                  <p className="text-xs text-emerald-700 mb-2">
                    Ubicación confirmada ({form.lat.toFixed(5)}, {form.lng.toFixed(5)})
                  </p>
                ) : null}
                <input
                  value={form.address}
                  onChange={(e) => {
                    const next = e.target.value;
                    setForm((f) => ({ ...f, address: next, lat: null, lng: null }));
                    setLocationFromMap(false);
                    setLocationError(null);
                  }}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                  required
                  readOnly={locationFromMap}
                  placeholder="Se completa al aplicar ubicación en el mapa"
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Teléfono</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                  placeholder="10 dígitos"
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Teléfono 2 <span className="font-normal text-gray-400">(opcional)</span>
                </label>
                <input
                  value={form.phoneSecondary}
                  onChange={(e) => setForm((f) => ({ ...f, phoneSecondary: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                  placeholder="Otro celular, si aplica"
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Correo electrónico <span className="text-red-600">*</span>
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                  placeholder="tienda@correo.com"
                  required
                />
                <p className="mt-1 text-xs text-gray-500">
                  Puede repetirse si el mismo negocio tiene varias sucursales.
                </p>
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Fecha de registro <span className="text-red-600">*</span>
                </label>
                <input
                  type="date"
                  value={form.registeredAt}
                  onChange={(e) => setForm((f) => ({ ...f, registeredAt: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Membresía</label>
                <select
                  value={form.membership}
                  onChange={(e) => setForm((f) => ({ ...f, membership: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="ACTIVE">Activa</option>
                  <option value="INACTIVE">Inactiva</option>
                </select>
              </div>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isDemo}
                  onChange={(e) => setForm((f) => ({ ...f, isDemo: e.target.checked }))}
                  className="mt-0.5 w-4 h-4 rounded border-gray-300 text-dobby-600"
                />
                <span>
                  <span className="block text-sm text-gray-700">Tienda demo</span>
                  <span className="block text-xs text-gray-500 mt-0.5">
                    Solo la ven los celulares autorizados en Tarifas de envío. Sus pedidos nuevos no cuentan
                    en ventas ni reportes, solo llegan a repartidores demo y se borran a los 7 días.
                  </span>
                </span>
              </label>
              <div className="space-y-3">
                {form.schedules.map((window, index) => (
                  <div
                    key={index}
                    className="rounded-lg border border-gray-200 bg-gray-50/70 p-3 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-sm text-gray-600">
                        {form.schedules.length === 1
                          ? "Horario de atención"
                          : `Horario ${index + 1}`}
                      </label>
                      {form.schedules.length > 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              schedules: f.schedules.filter((_, i) => i !== index),
                            }))
                          }
                          className="text-xs text-red-600 hover:underline"
                        >
                          Quitar
                        </button>
                      ) : null}
                    </div>
                    <div>
                      <p className="block text-xs text-gray-500 mb-1">Días</p>
                      <div className="flex flex-wrap gap-1.5">
                        {WEEKDAYS.map((day) => {
                          const selected = window.days.includes(day.code);
                          return (
                            <button
                              key={day.code}
                              type="button"
                              title={day.full}
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  schedules: toggleScheduleDay(f.schedules, index, day.code),
                                }))
                              }
                              className={`min-w-[2.5rem] px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                selected
                                  ? "bg-dobby-600 text-white border-dobby-600"
                                  : "bg-white text-gray-600 border-gray-200 hover:border-dobby-300"
                              }`}
                            >
                              {day.short}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1 text-xs text-gray-500">
                        {window.days.length === 0
                          ? "Selecciona al menos un día"
                          : formatOpeningDays(window.days)}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Apertura</label>
                        <input
                          type="time"
                          value={window.openingHour}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              schedules: f.schedules.map((s, i) =>
                                i === index ? { ...s, openingHour: e.target.value } : s
                              ),
                            }))
                          }
                          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Cierre</label>
                        <input
                          type="time"
                          value={window.closingHour}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              schedules: f.schedules.map((s, i) =>
                                i === index ? { ...s, closingHour: e.target.value } : s
                              ),
                            }))
                          }
                          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white"
                          required
                        />
                      </div>
                    </div>
                  </div>
                ))}
                {form.schedules.length < MAX_HOUR_WINDOWS ? (
                  <button
                    type="button"
                    onClick={() =>
                      setForm((f) => ({ ...f, schedules: addHourWindow(f.schedules) }))
                    }
                    className="text-sm font-medium text-dobby-700 hover:text-dobby-800"
                  >
                    + Agregar otro horario
                  </button>
                ) : null}
                <p className="text-xs text-gray-500">
                  Puedes repetir días para un segundo turno (lun–sáb 10:00–14:30 y 16:30–21:00) o
                  poner el domingo aparte.
                </p>
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Logo de la tienda</label>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  onChange={handleLogoChange}
                  disabled={logoUploading}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-dobby-50 file:text-dobby-700 file:text-sm file:font-medium"
                />
                {logoUploading && <p className="mt-1 text-xs text-gray-500">Subiendo…</p>}
                {form.logoUrl && (
                  <div className="mt-2 flex items-center gap-3">
                    <img
                      src={uploadsUrl(form.logoUrl)}
                      alt="Vista previa del logo"
                      className="w-16 h-16 rounded-lg object-cover border bg-gray-100"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = "none";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, logoUrl: "" }))}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Quitar logo
                    </button>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Estado</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="AVAILABLE">Disponible</option>
                  <option value="SLOW">Lento</option>
                  <option value="HIGH_DEMAND">Alta demanda</option>
                </select>
              </div>
              </fieldset>
              <div className="flex gap-2 pt-2">
                <WriteOnly>
                  <button
                    type="submit"
                    disabled={
                      saving || !locationFromMap || !hasValidShopLocation(form.lat, form.lng)
                    }
                    className="flex-1 bg-dobby-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-dobby-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {saving ? "Guardando…" : modal === "create" ? "Crear" : "Guardar"}
                  </button>
                </WriteOnly>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setModal("closed");
                    setMapPickerOpen(false);
                    setLocationFromMap(false);
                    setLocationError(null);
                  }}
                  className="flex-1 border border-gray-200 px-4 py-2 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50"
                >
                  {canWrite ? "Cancelar" : "Cerrar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {mapPickerOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold mb-2">Ubicación en el mapa</h3>
            <ShopLocationPickerMap
              initialLat={form.lat}
              initialLng={form.lng}
              initialAddress={form.address}
              onClose={() => setMapPickerOpen(false)}
              onApply={(lat, lng, address) => {
                setForm((f) => ({ ...f, lat, lng, address }));
                setLocationFromMap(true);
                setLocationError(null);
                setMapPickerOpen(false);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
