"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { orderShortCode } from "@/lib/orderShortCode";

type Level = "critical" | "serious" | "warning" | "good";
type Alert = { level: Level; title: string; detail: string };

type Summary = {
  ordersCreated: number;
  delivered: number;
  cancelled: number;
  cancelRate: number | null;
  avgTotalMinutes: number | null;
  averageTicket: number | null;
  appIncome: number | null;
};

type ShopRow = {
  shopId: string;
  name: string;
  type: string;
  received: number;
  delivered: number;
  autoCancelled: number;
  shopCancelled: number;
  lostRate: number | null;
  avgAcceptMinutes: number | null;
  acceptSamples: number;
  avgPrepEstimated: number | null;
  avgPrepActual: number | null;
  avgRating: number | null;
  timedOrders: number;
};

type HourRow = { hour: number; orders: number; avgCouriersOnline: number };

type Diagnostics = {
  period: { days: number; from: string; to: string };
  showMoney: boolean;
  rules: {
    shopAcceptMinutesWarning: number;
    shopMinOrdersForTiming: number;
    prepOverEstimateRatio: number;
    readyWaitMinutesWarning: number;
    hourMinOrdersForCoverage: number;
    hourMinCouriersOnline: number;
  };
  alerts: Alert[];
  summary: { current: Summary; previous: Summary };
  cancellations: Record<string, number>;
  shops: ShopRow[];
  idleShops: string[];
  hours: HourRow[];
  couriers: { name: string; deliveries: number; avgDeliveryMinutes: number | null; avgRating: number | null }[];
  pickupWait: { avgMinutes: number | null; overThreshold: number; measured: number };
  customers: { active: number; newCustomers: number; returning: number; repeatInPeriod: number };
  operations: {
    pendingModeration: number;
    pendingPreRegistrations: number;
    stuckOrders: { id: string; status: string; orderType: string; shopName: string | null; minutesStuck: number }[];
  };
};

const PERIODS = [7, 14, 30] as const;

/** Status palette (fixed): always shown with icon + label, never color alone. */
const LEVEL_STYLE: Record<Level, { label: string; color: string; bg: string; icon: string }> = {
  critical: { label: "Crítico", color: "#dc3c3d", bg: "#fdecec", icon: "!" },
  serious: { label: "Importante", color: "#f18a59", bg: "#fef1ea", icon: "▲" },
  warning: { label: "Atención", color: "#fbb315", bg: "#fff7e2", icon: "●" },
  good: { label: "Bien", color: "#0aac23", bg: "#e8f7ea", icon: "✓" },
};

const CANCEL_LABELS: Record<string, string> = {
  USER: "El cliente",
  SYSTEM: "Sistema: el comercio no aceptó en 5 min",
  SHOP_REJECT_PENDING: "El comercio lo rechazó",
  SHOP_CANCEL_AFTER_CONFIRM: "El comercio lo canceló ya aceptado",
  ADMIN: "Dobbi, desde el panel",
  UNKNOWN: "Sin dato",
};

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  CONFIRMED: "Aceptado",
  OUT_FOR_PICKUP: "Va por el auto",
  PICKED_UP: "Auto recogido",
  PREPARING: "En preparación",
  READY_FOR_PICKUP: "Listo para recoger",
  ASSIGNED: "Repartidor asignado",
  ON_DELIVERY: "En camino",
};

const SHOP_TYPE_LABELS: Record<string, string> = {
  RESTAURANT: "Restaurante",
  SHOP: "Tienda",
  CAR_WASH: "Autolavado",
  SERVICE_PROVIDER: "Servicio",
};

const DATA_INK = "#3A3A3A";
const GRID = "#E8E8E8";

function formatMoney(n: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 }).format(n);
}

function fmt(n: number | null, suffix = "") {
  return n == null ? "—" : `${n}${suffix}`;
}

function hourLabel(h: number) {
  return `${String(h).padStart(2, "0")}:00`;
}

function StatusBadge({ level }: { level: Level }) {
  const s = LEVEL_STYLE[level];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-900">
      <span
        aria-hidden
        className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] leading-none"
        style={{ background: s.color, color: level === "warning" ? "#0b0b0b" : "#ffffff" }}
      >
        {s.icon}
      </span>
      {s.label}
    </span>
  );
}

/** Flag shown next to a value that crosses a rule threshold. */
function Flag({ level, title }: { level: Level; title: string }) {
  const s = LEVEL_STYLE[level];
  return (
    <span
      title={title}
      aria-label={title}
      className="ml-1.5 inline-flex w-4 h-4 rounded-full items-center justify-center text-[9px] leading-none align-middle"
      style={{ background: s.color, color: level === "warning" ? "#0b0b0b" : "#ffffff" }}
    >
      {s.icon}
    </span>
  );
}

function Delta({
  current,
  previous,
  upIsGood,
  format = (n: number) => String(n),
}: {
  current: number | null;
  previous: number | null;
  upIsGood: boolean;
  format?: (n: number) => string;
}) {
  if (current == null || previous == null) return <span className="text-xs text-gray-400">sin dato previo</span>;
  const diff = Math.round((current - previous) * 10) / 10;
  if (diff === 0) return <span className="text-xs text-gray-500">= igual que el periodo anterior</span>;
  const up = diff > 0;
  const good = up === upIsGood;
  return (
    <span className="text-xs font-medium" style={{ color: good ? "#006c10" : "#b3261e" }}>
      {up ? "▲ +" : "▼ −"}
      {format(Math.abs(diff))} vs periodo anterior
    </span>
  );
}

function StatTile({
  label,
  value,
  delta,
}: {
  label: string;
  value: string;
  delta?: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="text-sm text-gray-500">{label}</p>
      <p className="text-2xl font-semibold text-gray-900 mt-1">{value}</p>
      {delta ? <div className="mt-1">{delta}</div> : null}
    </div>
  );
}

function Card({ title, subtitle, children, action }: { title: string; subtitle?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="bg-white rounded-lg shadow p-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="font-semibold text-gray-900">{title}</h2>
          {subtitle ? <p className="text-sm text-gray-500 mt-0.5">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One column chart per measure (small multiples): never two scales on one axis. */
function HourColumns({
  title,
  values,
  format,
  flagged,
}: {
  title: string;
  values: number[];
  format: (v: number) => string;
  flagged: Set<number>;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...values);
  const top = max <= 5 ? Math.ceil(max) : Math.ceil(max / 5) * 5;
  const height = 120;
  return (
    <div>
      <p className="text-sm font-medium text-gray-700 mb-2">{title}</p>
      <div className="flex">
        <div className="w-8 shrink-0 relative text-[11px] text-gray-500" style={{ height }}>
          <span className="absolute -top-1.5 right-1">{format(top)}</span>
          <span className="absolute -bottom-1.5 right-1">0</span>
        </div>
        <div className="relative flex-1 border-b" style={{ height, borderColor: GRID }}>
          <div className="absolute inset-x-0 top-0 border-t" style={{ borderColor: GRID }} />
          <div className="absolute inset-0 flex items-end">
            {values.map((v, h) => (
              <div
                key={h}
                className="relative flex-1 h-full flex items-end justify-center"
                onMouseEnter={() => setHover(h)}
                onMouseLeave={() => setHover(null)}
              >
                <div
                  className="w-[60%] max-w-[24px] rounded-t"
                  style={{
                    height: v > 0 ? Math.max(2, (v / top) * height) : 0,
                    background: DATA_INK,
                    opacity: hover == null || hover === h ? 1 : 0.45,
                  }}
                />
                {hover === h ? (
                  <div className="absolute bottom-full mb-1 z-10 whitespace-nowrap rounded-md bg-gray-900 text-white text-xs px-2 py-1 shadow pointer-events-none">
                    {hourLabel(h)} · {format(v)}
                    {flagged.has(h) ? " · faltan repartidores" : ""}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function HourAxis({ flagged }: { flagged: Set<number> }) {
  return (
    <div className="flex">
      <div className="w-8 shrink-0" />
      <div className="flex-1 flex">
        {Array.from({ length: 24 }, (_, h) => (
          <div key={h} className="flex-1 text-center text-[10px] text-gray-500 pt-1">
            {h % 3 === 0 ? String(h).padStart(2, "0") : ""}
            {flagged.has(h) ? (
              <div className="flex justify-center mt-0.5">
                <Flag level="serious" title={`${hourLabel(h)}: faltan repartidores`} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DiagnosticoPage() {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(7);
  const [data, setData] = useState<Diagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showHourTable, setShowHourTable] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    apiFetch(`/api/admin/diagnostics?days=${days}`)
      .then(async (r) => {
        const body = await r.json().catch(() => null);
        if (!r.ok) throw new Error(body?.error || "No se pudo cargar el diagnóstico");
        setData(body as Diagnostics);
        setUpdatedAt(new Date());
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const cur = data?.summary.current;
  const prev = data?.summary.previous;
  const rules = data?.rules;
  const flaggedHours = new Set(
    (data?.hours ?? [])
      .filter(
        (h) =>
          rules != null &&
          h.orders >= rules.hourMinOrdersForCoverage &&
          h.avgCouriersOnline < rules.hourMinCouriersOnline
      )
      .map((h) => h.hour)
  );
  const cancelEntries = Object.entries(data?.cancellations ?? {}).filter(([, n]) => n > 0);
  const cancelMax = Math.max(1, ...cancelEntries.map(([, n]) => n));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-semibold">Diagnóstico</h1>
          <p className="text-sm text-gray-500">
            Qué está fallando en la operación y dónde mejorar.
            {updatedAt ? ` Actualizado ${updatedAt.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}.` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5" role="group" aria-label="Periodo">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setDays(p)}
                aria-pressed={days === p}
                className={`px-3 py-1.5 text-sm rounded-md ${
                  days === p ? "bg-dobby-600 text-white" : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                {p} días
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={load}
            className="px-3 py-1.5 text-sm rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
          >
            Actualizar
          </button>
        </div>
      </div>

      {error ? (
        <div className="bg-white rounded-lg shadow p-4 text-sm text-gray-700">
          <StatusBadge level="critical" /> <span className="ml-2">{error}</span>
        </div>
      ) : null}

      {loading && !data ? <p className="text-gray-500">Cargando…</p> : null}

      {data && cur && prev && rules ? (
        <div className={`space-y-6 ${loading ? "opacity-60" : ""}`}>
          <Card title="Qué revisar primero" subtitle={`Últimos ${data.period.days} días, comparado con los ${data.period.days} anteriores.`}>
            <ul className="divide-y divide-gray-100">
              {data.alerts.map((a, i) => (
                <li key={i} className="py-3 first:pt-0 last:pb-0 flex gap-3">
                  <div className="w-28 shrink-0 pt-0.5">
                    <StatusBadge level={a.level} />
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">{a.title}</p>
                    <p className="text-sm text-gray-600">{a.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <StatTile
              label="Pedidos recibidos"
              value={String(cur.ordersCreated)}
              delta={<Delta current={cur.ordersCreated} previous={prev.ordersCreated} upIsGood />}
            />
            <StatTile
              label="Pedidos entregados"
              value={String(cur.delivered)}
              delta={<Delta current={cur.delivered} previous={prev.delivered} upIsGood />}
            />
            <StatTile
              label="Cancelación"
              value={fmt(cur.cancelRate, "%")}
              delta={<Delta current={cur.cancelRate} previous={prev.cancelRate} upIsGood={false} format={(n) => `${n} pts`} />}
            />
            <StatTile
              label="Tiempo total del pedido (promedio)"
              value={fmt(cur.avgTotalMinutes, " min")}
              delta={<Delta current={cur.avgTotalMinutes} previous={prev.avgTotalMinutes} upIsGood={false} format={(n) => `${n} min`} />}
            />
            {data.showMoney ? (
              <>
                <StatTile
                  label="Ticket promedio"
                  value={cur.averageTicket == null ? "—" : formatMoney(cur.averageTicket)}
                  delta={<Delta current={cur.averageTicket} previous={prev.averageTicket} upIsGood format={formatMoney} />}
                />
                <StatTile
                  label="Ingreso de la app"
                  value={formatMoney(cur.appIncome ?? 0)}
                  delta={<Delta current={cur.appIncome} previous={prev.appIncome} upIsGood format={formatMoney} />}
                />
              </>
            ) : null}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card title="Quién cancela los pedidos" subtitle={`${cur.cancelled} cancelados de ${cur.ordersCreated}.`}>
              {cancelEntries.length === 0 ? (
                <p className="text-sm text-gray-500">No hubo cancelaciones en este periodo.</p>
              ) : (
                <ul className="space-y-2.5">
                  {cancelEntries
                    .sort((a, b) => b[1] - a[1])
                    .map(([key, n]) => (
                      <li key={key}>
                        <div className="flex justify-between text-sm mb-1">
                          <span className="text-gray-700">{CANCEL_LABELS[key] ?? key}</span>
                          <span className="font-medium text-gray-900">{n}</span>
                        </div>
                        <div className="h-2 rounded-r bg-gray-100">
                          <div className="h-2 rounded-r" style={{ width: `${(n / cancelMax) * 100}%`, background: DATA_INK }} />
                        </div>
                      </li>
                    ))}
                </ul>
              )}
            </Card>

            <Card title="Clientes" subtitle="Con al menos un pedido entregado en el periodo.">
              <dl className="grid grid-cols-2 gap-4">
                <div>
                  <dt className="text-sm text-gray-500">Activos</dt>
                  <dd className="text-xl font-semibold">{data.customers.active}</dd>
                </div>
                <div>
                  <dt className="text-sm text-gray-500">Nuevos</dt>
                  <dd className="text-xl font-semibold">{data.customers.newCustomers}</dd>
                </div>
                <div>
                  <dt className="text-sm text-gray-500">Ya habían pedido antes</dt>
                  <dd className="text-xl font-semibold">{data.customers.returning}</dd>
                </div>
                <div>
                  <dt className="text-sm text-gray-500">Pidieron 2 veces o más</dt>
                  <dd className="text-xl font-semibold">{data.customers.repeatInPeriod}</dd>
                </div>
              </dl>
            </Card>
          </div>

          <Card
            title="Pedidos y repartidores por hora"
            subtitle="Hora de Ciudad de México. Sin autolavados, que usan su propio repartidor."
            action={
              <button
                type="button"
                onClick={() => setShowHourTable((v) => !v)}
                className="text-sm text-dobby-600 hover:underline whitespace-nowrap"
              >
                {showHourTable ? "Ver gráfica" : "Ver tabla"}
              </button>
            }
          >
            {showHourTable ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b">
                      <th className="py-2 pr-4">Hora</th>
                      <th className="py-2 pr-4">Pedidos</th>
                      <th className="py-2 pr-4">Repartidores conectados (promedio)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.hours.map((h) => (
                      <tr key={h.hour} className="border-b last:border-0">
                        <td className="py-1.5 pr-4">{hourLabel(h.hour)}</td>
                        <td className="py-1.5 pr-4">{h.orders}</td>
                        <td className="py-1.5 pr-4">
                          {h.avgCouriersOnline}
                          {flaggedHours.has(h.hour) ? <Flag level="serious" title="Faltan repartidores" /> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="space-y-5">
                <HourColumns
                  title="Pedidos recibidos (total del periodo)"
                  values={data.hours.map((h) => h.orders)}
                  format={(v) => String(v)}
                  flagged={flaggedHours}
                />
                <HourColumns
                  title="Repartidores conectados (promedio por día)"
                  values={data.hours.map((h) => h.avgCouriersOnline)}
                  format={(v) => String(Math.round(v * 10) / 10)}
                  flagged={flaggedHours}
                />
                <HourAxis flagged={flaggedHours} />
                {flaggedHours.size > 0 ? (
                  <p className="text-sm text-gray-600">
                    <Flag level="serious" title="Faltan repartidores" /> Horas con {rules.hourMinOrdersForCoverage} pedidos o más y menos
                    de {rules.hourMinCouriersOnline} repartidor conectado en promedio.
                  </p>
                ) : null}
              </div>
            )}
          </Card>

          <Card
            title="Comercios"
            subtitle={`Tiempos con al menos ${rules.shopMinOrdersForTiming} pedidos. «Perdidos» son los que canceló el sistema o el propio comercio.`}
          >
            {data.shops.length === 0 ? (
              <p className="text-sm text-gray-500">Ningún comercio recibió pedidos en este periodo.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b">
                      <th className="py-2 pr-4">Comercio</th>
                      <th className="py-2 pr-4">Recibidos</th>
                      <th className="py-2 pr-4">Entregados</th>
                      <th className="py-2 pr-4">Perdidos</th>
                      <th className="py-2 pr-4">Acepta en</th>
                      <th className="py-2 pr-4">Prep. promete / real</th>
                      <th className="py-2 pr-4">Calificación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.shops.map((s) => {
                      const lost = s.autoCancelled + s.shopCancelled;
                      const slowAccept =
                        s.avgAcceptMinutes != null &&
                        s.acceptSamples >= rules.shopMinOrdersForTiming &&
                        s.avgAcceptMinutes > rules.shopAcceptMinutesWarning;
                      const slowPrep =
                        s.avgPrepActual != null &&
                        s.avgPrepEstimated != null &&
                        s.timedOrders >= rules.shopMinOrdersForTiming &&
                        s.avgPrepActual > s.avgPrepEstimated * rules.prepOverEstimateRatio;
                      return (
                        <tr key={s.shopId} className="border-b last:border-0">
                          <td className="py-2 pr-4">
                            <span className="font-medium text-gray-900">{s.name}</span>
                            <span className="block text-xs text-gray-500">{SHOP_TYPE_LABELS[s.type] ?? s.type}</span>
                          </td>
                          <td className="py-2 pr-4">{s.received}</td>
                          <td className="py-2 pr-4">{s.delivered}</td>
                          <td className="py-2 pr-4">
                            {lost}
                            {s.lostRate != null && lost > 0 ? <span className="text-gray-500"> ({s.lostRate}%)</span> : null}
                            {s.autoCancelled >= 2 ? <Flag level="serious" title="Pedidos cancelados por no aceptar a tiempo" /> : null}
                          </td>
                          <td className="py-2 pr-4">
                            {fmt(s.avgAcceptMinutes, " min")}
                            {slowAccept ? <Flag level="warning" title="Tarda en aceptar" /> : null}
                          </td>
                          <td className="py-2 pr-4">
                            {s.avgPrepEstimated == null ? "—" : `${s.avgPrepEstimated} / ${s.avgPrepActual} min`}
                            {slowPrep ? <Flag level="warning" title="Tarda más de lo que promete" /> : null}
                          </td>
                          <td className="py-2 pr-4">{s.avgRating == null ? "—" : `${s.avgRating} ★`}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {data.idleShops.length > 0 ? (
              <div className="mt-4 pt-4 border-t border-gray-100">
                <p className="text-sm text-gray-700 mb-2">
                  {data.idleShops.length} {data.idleShops.length === 1 ? "comercio activo no recibió" : "comercios activos no recibieron"} pedidos:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {data.idleShops.map((name) => (
                    <span key={name} className="text-xs px-2 py-1 rounded-full bg-gray-100 text-gray-700">
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </Card>

          <Card
            title="Repartidores"
            subtitle={
              data.pickupWait.avgMinutes == null
                ? "Sin entregas medidas en este periodo."
                : `Un pedido listo espera en promedio ${data.pickupWait.avgMinutes} min a que lo recojan · ${data.pickupWait.overThreshold} de ${data.pickupWait.measured} esperaron más de ${rules.readyWaitMinutesWarning} min.`
            }
          >
            {data.couriers.length === 0 ? (
              <p className="text-sm text-gray-500">No hubo entregas en este periodo.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b">
                      <th className="py-2 pr-4">Repartidor</th>
                      <th className="py-2 pr-4">Entregas</th>
                      <th className="py-2 pr-4">Del comercio al cliente</th>
                      <th className="py-2 pr-4">Calificación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.couriers.map((c, i) => (
                      <tr key={i} className="border-b last:border-0">
                        <td className="py-2 pr-4 font-medium text-gray-900">{c.name}</td>
                        <td className="py-2 pr-4">{c.deliveries}</td>
                        <td className="py-2 pr-4">{fmt(c.avgDeliveryMinutes, " min")}</td>
                        <td className="py-2 pr-4">{c.avgRating == null ? "—" : `${c.avgRating} ★`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Pendientes de operación">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <Link href="/dashboard/notificaciones" className="rounded-lg border border-gray-200 p-3 hover:bg-gray-50">
                <p className="text-sm text-gray-500">Productos por aprobar</p>
                <p className="text-xl font-semibold">{data.operations.pendingModeration}</p>
              </Link>
              <Link href="/dashboard/notificaciones" className="rounded-lg border border-gray-200 p-3 hover:bg-gray-50">
                <p className="text-sm text-gray-500">Pre-registros sin revisar</p>
                <p className="text-xl font-semibold">{data.operations.pendingPreRegistrations}</p>
              </Link>
            </div>
            {data.operations.stuckOrders.length === 0 ? (
              <p className="text-sm text-gray-600">
                <StatusBadge level="good" /> <span className="ml-1">Ningún pedido lleva más de 1 h sin moverse.</span>
              </p>
            ) : (
              <div>
                <p className="text-sm text-gray-700 mb-2">Pedidos con más de 1 h sin cambiar de estado:</p>
                <ul className="divide-y divide-gray-100 text-sm">
                  {data.operations.stuckOrders.map((o) => (
                    <li key={o.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Flag level="critical" title="Pedido atorado" />
                      <span className="font-medium text-gray-900">#{orderShortCode(o.id)}</span>
                      <span className="text-gray-700">{STATUS_LABELS[o.status] ?? o.status}</span>
                      <span className="text-gray-500">{o.shopName ?? (o.orderType === "SERVICE_PAYMENT" ? "Pago de servicio" : "")}</span>
                      <span className="text-gray-500 ml-auto">
                        hace {o.minutesStuck >= 120 ? `${Math.round(o.minutesStuck / 60)} h` : `${o.minutesStuck} min`}
                      </span>
                    </li>
                  ))}
                </ul>
                <Link href="/dashboard/pedidos" className="inline-block mt-2 text-sm text-dobby-600 hover:underline">
                  Ir a Pedidos
                </Link>
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
