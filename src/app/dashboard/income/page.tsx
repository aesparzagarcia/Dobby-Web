"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, authHeaders } from "@/lib/api";
import { ShopCoverImage } from "@/components/ShopCoverImage";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type ChartGranularity = "day" | "week" | "month";

type IncomeShop = {
  shopId: string;
  shopName: string;
  logoUrl: string | null;
  productsRevenue: number;
  deliveryRevenue: number;
  platformCommission: number;
  grossTotal: number;
  totalWithDelivery: number;
  revenue: number;
  orderCount: number;
  percentOfTotal: number;
};

type IncomeOrder = {
  id: string;
  createdAt: string;
  shopName: string;
  customerName: string;
  total: number;
  status: string;
};

type IncomeData = {
  period: { from: string; to: string };
  summary: {
    totalRevenue: number;
    grossTotal: number;
    completedOrders: number;
    averageTicket: number;
    platformCommissions: number;
    trends: {
      totalRevenuePct: number | null;
      completedOrdersPct: number | null;
      averageTicketPct: number | null;
      platformCommissionsPct: number | null;
    };
  };
  breakdown: {
    ordersSubtotal: number;
    discountsApplied: number;
    platformCommissions: number;
    courierCommissions?: number;
    courierCommissionIva?: number;
    deliveryFees: number;
    tipsForCouriers: number;
    netIncome: number;
    serviceFeeNet?: number;
    serviceFeeIva?: number;
    ivaRatePercent?: number;
    commissionRatePercent: number;
  };
  byDay: Record<string, number>;
  byWeek: Record<string, number>;
  byMonth: Record<string, number>;
  byShop: IncomeShop[];
  recentOrders: IncomeOrder[];
};

const STATUS_LABELS: Record<string, string> = {
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
  ON_DELIVERY: "En camino",
};

function toDateInputValue(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function defaultDateRange() {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - 30);
  return { from: toDateInputValue(start), to: toDateInputValue(end) };
}

function formatMoney(n: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(n);
}

function formatRangeLabel(from: string, to: string) {
  const f = new Date(`${from}T12:00:00`);
  const t = new Date(`${to}T12:00:00`);
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
  const fromLabel = f.toLocaleDateString("es-MX", opts);
  if (from === to) return fromLabel;
  return `${fromLabel} – ${t.toLocaleDateString("es-MX", opts)}`;
}

function formatChartDay(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

function formatChartTooltipDate(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatOrderDate(iso: string) {
  return new Date(iso).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function TrendBadge({ pct }: { pct: number | null }) {
  if (pct == null) return null;
  const up = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-medium ${
        up ? "text-emerald-600" : "text-red-600"
      }`}
    >
      <span aria-hidden>{up ? "↑" : "↓"}</span>
      {Math.abs(pct)}% vs período anterior
    </span>
  );
}

function IconDownload({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
      />
    </svg>
  );
}

function IconFilter({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
      />
    </svg>
  );
}

function IconCalendar({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
      />
    </svg>
  );
}

function IconInfo({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function IconLayers({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 2l9 4.5-9 4.5L3 6.5 12 2zm0 9l9 4.5-9 4.5-9-4.5L12 11z"
      />
    </svg>
  );
}

function IconCoins({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function IconChartBars({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M3 3v18h18M7 16v-5m5 5V8m5 8v-3"
      />
    </svg>
  );
}

function IconBriefcase({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
      />
    </svg>
  );
}

function IconBag({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
      />
    </svg>
  );
}

function InfoTip({ text }: { text: string }) {
  return (
    <span className="inline-flex text-current/50 hover:text-current cursor-help" title={text}>
      <IconInfo className="w-3.5 h-3.5" />
    </span>
  );
}

function roundCents(n: number) {
  return Math.round(n * 100) / 100;
}

function GlobalBreakdownCard({
  breakdown: b,
  periodLabel,
}: {
  breakdown: IncomeData["breakdown"];
  periodLabel: string;
}) {
  const products = b.ordersSubtotal;
  const delivery = b.deliveryFees;
  const serviceFeeGross = b.platformCommissions;
  const serviceFeeIva = b.serviceFeeIva ?? 0;
  const serviceFeeNet =
    b.serviceFeeNet != null && b.serviceFeeNet > 0
      ? b.serviceFeeNet
      : Math.max(0, roundCents(serviceFeeGross - serviceFeeIva));
  const courierCommission = b.courierCommissions ?? 0;
  const ivaRate = b.ivaRatePercent ?? 16;
  const feeRate = b.commissionRatePercent;
  const pagoTiendas = products;
  const pagoRepartidores = roundCents(Math.max(0, delivery - courierCommission));
  const totalCobrado = roundCents(products + delivery + serviceFeeGross);
  const totalAPagar = roundCents(pagoTiendas + pagoRepartidores);
  const gananciaNeta = roundCents(serviceFeeGross + courierCommission);

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 sm:p-6 mb-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
            <IconLayers className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-gray-900">Desglose global</h2>
            <p className="text-xs text-gray-500">Totales del período (todas las tiendas).</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-2 self-start rounded-full border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-700">
          <IconCalendar className="w-4 h-4 text-sky-600" />
          {periodLabel}
        </span>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-emerald-50 px-4 py-3 mb-4">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700">
            <IconCoins className="w-5 h-5 shrink-0" />
            Ganancia neta (tu utilidad)
            <InfoTip text="Lo que se queda Dobbi: service fee cobrado al cliente más la comisión que se retiene del envío. El IVA del service fee se declara en Impuestos." />
          </span>
          <p className="text-[11px] text-emerald-800/70 mt-1 sm:ml-7">
            Service fee {formatMoney(serviceFeeGross)} + comisión del envío{" "}
            {formatMoney(courierCommission)}
          </p>
        </div>
        <span className="text-lg sm:text-xl font-bold text-emerald-700 tabular-nums shrink-0">
          {formatMoney(gananciaNeta)}
        </span>
      </div>

      <div className="relative grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-4 lg:gap-3 items-stretch mb-5">
        <div className="rounded-xl bg-violet-50 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-violet-800">
              <IconChartBars className="w-4 h-4" />
              Ingresos
            </span>
            <span className="text-base font-bold text-violet-900 tabular-nums">
              {formatMoney(totalCobrado)}
            </span>
          </div>
          <p className="px-4 text-[11px] text-violet-800/60 -mt-1 mb-2">
            Lo que pagaron los clientes
          </p>
          <ul className="px-4 pb-4 pt-1 space-y-2 text-sm flex-1">
            <li className="flex items-center justify-between gap-2 text-violet-900/80">
              <span>Productos (subtotal)</span>
              <span className="tabular-nums">{formatMoney(products)}</span>
            </li>
            {b.discountsApplied > 0 ? (
              <li className="flex items-center justify-between gap-2 text-violet-900/80">
                <span>Descuentos aplicados</span>
                <span className="tabular-nums">−{formatMoney(b.discountsApplied)}</span>
              </li>
            ) : null}
            <li className="flex items-center justify-between gap-2 text-violet-900/80">
              <span>Tarifas de envío</span>
              <span className="tabular-nums">{formatMoney(delivery)}</span>
            </li>
            <li className="flex items-center justify-between gap-2 text-violet-900/80">
              <span className="inline-flex items-center gap-1.5">
                Service fee ({feeRate}%)
                <InfoTip text="Comisión de Dobbi sobre el subtotal de productos, cobrada al cliente. Incluye IVA." />
              </span>
              <span className="tabular-nums">{formatMoney(serviceFeeGross)}</span>
            </li>
            {serviceFeeIva > 0 ? (
              <li className="flex items-center justify-between gap-2 text-[12px] text-violet-900/55 pl-3">
                <span>
                  Neto {formatMoney(serviceFeeNet)} · IVA ({ivaRate}%) {formatMoney(serviceFeeIva)}
                </span>
              </li>
            ) : null}
          </ul>
        </div>

        <div className="hidden lg:flex items-center justify-center">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500 text-lg font-semibold">
            −
          </span>
        </div>
        <div className="flex lg:hidden items-center justify-center -my-1">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 text-base font-semibold">
            −
          </span>
        </div>

        <div className="rounded-xl bg-sky-50 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-sky-800">
              <IconBriefcase className="w-4 h-4" />
              Costos y deducciones
            </span>
            <span className="text-base font-bold text-sky-900 tabular-nums">
              {formatMoney(totalAPagar)}
            </span>
          </div>
          <p className="px-4 text-[11px] text-sky-800/60 -mt-1 mb-2">
            Lo que se paga a tiendas y repartidores
          </p>
          <ul className="px-4 pb-2 pt-1 space-y-2 text-sm flex-1">
            <li className="flex items-center justify-between gap-2 text-sky-900/80">
              <span className="inline-flex items-center gap-1.5">
                Pago a tiendas
                <InfoTip text="El subtotal de productos se transfiere a las tiendas. El service fee se cobra aparte al cliente, no se descuenta de este pago." />
              </span>
              <span className="tabular-nums">{formatMoney(pagoTiendas)}</span>
            </li>
            <li className="flex items-center justify-between gap-2 text-sky-900/80">
              <span className="inline-flex items-center gap-1.5">
                Pago a repartidores
                <InfoTip text="Envío cobrado al cliente menos la comisión que se queda Dobbi." />
              </span>
              <span className="tabular-nums">{formatMoney(pagoRepartidores)}</span>
            </li>
            <li className="flex items-center justify-between gap-2 text-[12px] text-sky-900/55 pl-3">
              <span>
                Envío {formatMoney(delivery)} − comisión {formatMoney(courierCommission)}
              </span>
            </li>
          </ul>
          <div className="mt-auto mx-2 mb-2 rounded-lg bg-sky-100/90 px-3 py-2.5 flex items-center justify-between">
            <span className="text-sm font-bold text-sky-900">Total a pagar</span>
            <span className="text-sm font-bold text-sky-900 tabular-nums">
              {formatMoney(totalAPagar)}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-violet-700 shrink-0 px-1">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
            <IconBag className="w-4 h-4" />
          </span>
          Resumen
        </span>
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr_auto_1fr] gap-2 sm:gap-3 items-stretch">
          <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-center">
            <p className="text-[11px] leading-tight text-gray-500 mb-1">
              Total cobrado
              <br />
              (clientes)
            </p>
            <p className="text-base font-bold text-gray-900 tabular-nums">
              {formatMoney(totalCobrado)}
            </p>
          </div>
          <div className="hidden sm:flex items-center justify-center text-slate-400 text-xl font-semibold">
            −
          </div>
          <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-center">
            <p className="text-[11px] leading-tight text-sky-700/80 mb-1">
              Total a pagar
              <br />
              (tiendas + repartidores)
            </p>
            <p className="text-base font-bold text-sky-700 tabular-nums">
              {formatMoney(totalAPagar)}
            </p>
          </div>
          <div className="hidden sm:flex items-center justify-center text-slate-400 text-xl font-semibold">
            =
          </div>
          <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-center">
            <p className="text-[11px] leading-tight text-emerald-700/80 mb-1">Ganancia neta</p>
            <p className="text-base font-bold text-emerald-700 tabular-nums">
              {formatMoney(gananciaNeta)}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function KpiCard({
  label,
  value,
  trend,
  icon,
  iconBg,
}: {
  label: string;
  value: string;
  trend: number | null;
  icon: React.ReactNode;
  iconBg: string;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm text-gray-500">{label}</p>
        <p className="text-2xl font-bold text-gray-900 mt-1 tabular-nums">{value}</p>
        <div className="mt-2">
          <TrendBadge pct={trend} />
        </div>
      </div>
      <div
        className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${iconBg}`}
      >
        {icon}
      </div>
    </div>
  );
}

export default function IncomePage() {
  const initialRange = defaultDateRange();
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [compareWith, setCompareWith] = useState("previous_period");
  const [chartGranularity, setChartGranularity] = useState<ChartGranularity>("day");
  const [showFilters, setShowFilters] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<IncomeData | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    apiFetch(`/api/analytics/income?from=${from}&to=${to}`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((json) => {
        if (json?.summary && json?.breakdown) setData(json as IncomeData);
        else setData(null);
      })
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const chartData = useMemo(() => {
    if (!data) return [];
    const source =
      chartGranularity === "week"
        ? data.byWeek
        : chartGranularity === "month"
          ? data.byMonth
          : data.byDay;
    return Object.entries(source)
      .map(([key, value]) => ({ key, value, label: formatChartDay(key) }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }, [data, chartGranularity]);

  const exportCsv = () => {
    if (!data) return;
    const rows = [
      ["Período", `${data.period.from} – ${data.period.to}`],
      ["Ingreso neto", data.summary.totalRevenue],
      ["Pedidos completados", data.summary.completedOrders],
      ["Ticket promedio", data.summary.averageTicket],
      ["Comisiones", data.summary.platformCommissions],
      [],
      ["Fecha", "Ingreso"],
      ...chartData.map((r) => [r.key, r.value]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ingresos-${from}-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const s = data?.summary;
  const b = data?.breakdown;

  return (
    <div className="p-6 lg:p-8 max-w-[1400px]">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Ingresos</h1>
          <p className="text-sm text-gray-500 mt-1 max-w-xl">
            Resumen de ingresos y comisiones generadas en el período seleccionado.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={exportCsv}
            disabled={!data}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-dobby-200 text-dobby-700 text-sm font-medium bg-white hover:bg-dobby-50 disabled:opacity-50"
          >
            <IconDownload className="w-4 h-4" />
            Exportar
          </button>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-dobby-600 text-white text-sm font-medium hover:bg-dobby-700"
          >
            <IconFilter className="w-4 h-4" />
            Filtros
          </button>
        </div>
      </div>

      <div
        className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6 ${
          showFilters ? "" : "md:grid-cols-2 xl:grid-cols-4"
        }`}
      >
        <div className="md:col-span-2 xl:col-span-2 flex flex-col sm:flex-row gap-3">
          <label className="flex-1 bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3">
            <span className="text-xs font-medium text-gray-500 block mb-1">Rango de fechas</span>
            <div className="flex items-center gap-2">
              <IconCalendar className="w-4 h-4 text-gray-400 shrink-0" />
              <span className="text-sm text-gray-800 truncate">
                {formatRangeLabel(from, to)}
              </span>
            </div>
            <div className="flex gap-2 mt-2">
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="flex-1 text-xs border border-gray-200 rounded-lg px-2 py-1.5"
              />
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="flex-1 text-xs border border-gray-200 rounded-lg px-2 py-1.5"
              />
            </div>
          </label>
          <label className="flex-1 bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3">
            <span className="text-xs font-medium text-gray-500 block mb-1">Comparar con</span>
            <select
              value={compareWith}
              onChange={(e) => setCompareWith(e.target.value)}
              className="w-full mt-1 text-sm border border-gray-200 rounded-lg px-2 py-2 bg-white"
            >
              <option value="previous_period">Período anterior</option>
            </select>
          </label>
        </div>
      </div>

      {loading ? (
        <div className="text-gray-500 py-12 text-center">Cargando ingresos…</div>
      ) : !data || !s || !b ? (
        <div className="text-gray-500 py-12 text-center">No hay datos para este período.</div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
            <KpiCard
              label="Ingreso total"
              value={formatMoney(s.totalRevenue)}
              trend={s.trends.totalRevenuePct}
              iconBg="bg-dobby-100 text-dobby-600"
              icon={
                <span className="text-lg font-bold" aria-hidden>
                  $
                </span>
              }
            />
            <KpiCard
              label="Pedidos completados"
              value={String(s.completedOrders)}
              trend={s.trends.completedOrdersPct}
              iconBg="bg-emerald-100 text-emerald-600"
              icon={
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
                  />
                </svg>
              }
            />
            <KpiCard
              label="Ticket promedio"
              value={formatMoney(s.averageTicket)}
              trend={s.trends.averageTicketPct}
              iconBg="bg-orange-100 text-orange-600"
              icon={
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                  />
                </svg>
              }
            />
            <KpiCard
              label="Comisiones cobradas"
              value={formatMoney(s.platformCommissions)}
              trend={s.trends.platformCommissionsPct}
              iconBg="bg-sky-100 text-sky-600"
              icon={
                <span className="text-sm font-bold" aria-hidden>
                  %
                </span>
              }
            />
          </div>

          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 mb-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
              <h2 className="text-base font-semibold text-gray-900">Ingresos por día</h2>
              <div className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-50">
                {(
                  [
                    ["day", "Día"],
                    ["week", "Semana"],
                    ["month", "Mes"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setChartGranularity(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      chartGranularity === key
                        ? "bg-dobby-600 text-white shadow-sm"
                        : "text-gray-600 hover:text-gray-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {chartData.length === 0 ? (
              <p className="text-sm text-gray-500 py-16 text-center">Sin datos en el gráfico.</p>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f5" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#6b7280" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#6b7280" }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(124, 58, 237, 0.08)" }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.[0]) return null;
                        const row = payload[0].payload as { key: string; value: number };
                        return (
                          <div className="bg-white border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-sm">
                            <p className="text-gray-500">{formatChartTooltipDate(row.key)}</p>
                            <p className="font-semibold text-dobby-700">
                              Ingreso: {formatMoney(row.value)}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="value" fill="#7c3aed" radius={[6, 6, 0, 0]} maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <GlobalBreakdownCard
            breakdown={b}
            periodLabel={formatRangeLabel(data.period.from, data.period.to)}
          />

          <div className="grid grid-cols-1 gap-6 mb-6">
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
              <h2 className="text-base font-semibold text-gray-900 mb-1">Ingresos por tienda</h2>
              <p className="text-xs text-gray-500 mb-4">
                Desglose por tienda: productos, envío, comisión de la app y total cobrado.
              </p>
              {data.byShop.length === 0 ? (
                <p className="text-sm text-gray-500">No hay pedidos entregados en este período.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-gray-500 border-b border-gray-100">
                        <th className="pb-3 font-medium">Tienda</th>
                        <th className="pb-3 font-medium text-right">Productos</th>
                        <th className="pb-3 font-medium text-right">Envío</th>
                        <th className="pb-3 font-medium text-right">Comisión app</th>
                        <th className="pb-3 font-medium text-right">Total</th>
                        <th className="pb-3 font-medium text-right">Pedidos</th>
                        <th className="pb-3 font-medium text-right w-28">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {data.byShop.map((shop) => {
                        const products = shop.productsRevenue ?? 0;
                        const delivery = shop.deliveryRevenue ?? 0;
                        const commission = shop.platformCommission ?? 0;
                        const total =
                          shop.grossTotal ??
                          shop.revenue ??
                          products + delivery + commission;
                        return (
                          <tr key={shop.shopId} className="hover:bg-gray-50/80">
                            <td className="py-3 pr-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <ShopCoverImage
                                  logoUrl={shop.logoUrl}
                                  alt={shop.shopName}
                                  className="w-8 h-8 rounded-full object-cover bg-gray-100 shrink-0"
                                />
                                <span className="font-medium text-gray-900 truncate max-w-[160px]" title={shop.shopName}>
                                  {shop.shopName}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 text-right tabular-nums text-gray-900">
                              {formatMoney(products)}
                            </td>
                            <td className="py-3 text-right tabular-nums text-sky-700">
                              {formatMoney(delivery)}
                            </td>
                            <td className="py-3 text-right tabular-nums text-violet-700 font-medium">
                              {formatMoney(commission)}
                            </td>
                            <td className="py-3 text-right font-semibold tabular-nums text-gray-900">
                              {formatMoney(total)}
                            </td>
                            <td className="py-3 text-right text-gray-600 tabular-nums">
                              {shop.orderCount}
                            </td>
                            <td className="py-3 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <div className="w-14 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-dobby-500 rounded-full"
                                    style={{ width: `${Math.min(100, shop.percentOfTotal)}%` }}
                                  />
                                </div>
                                <span className="text-xs text-gray-600 w-10 tabular-nums">
                                  {shop.percentOfTotal}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-gray-200 text-xs font-semibold text-gray-800 bg-gray-50/60">
                        <td className="pt-3 pb-1">Total ({data.byShop.length} tienda{data.byShop.length !== 1 ? "s" : ""})</td>
                        <td className="pt-3 pb-1 text-right tabular-nums">
                          {formatMoney(
                            data.byShop.reduce((acc, shop) => acc + (shop.productsRevenue ?? 0), 0)
                          )}
                        </td>
                        <td className="pt-3 pb-1 text-right tabular-nums text-sky-700">
                          {formatMoney(
                            data.byShop.reduce((acc, shop) => acc + (shop.deliveryRevenue ?? 0), 0)
                          )}
                        </td>
                        <td className="pt-3 pb-1 text-right tabular-nums text-violet-700">
                          {formatMoney(
                            data.byShop.reduce(
                              (acc, shop) => acc + (shop.platformCommission ?? 0),
                              0
                            )
                          )}
                        </td>
                        <td className="pt-3 pb-1 text-right tabular-nums">
                          {formatMoney(
                            data.byShop.reduce(
                              (acc, shop) =>
                                acc +
                                (shop.grossTotal ??
                                  shop.revenue ??
                                  (shop.productsRevenue ?? 0) +
                                    (shop.deliveryRevenue ?? 0) +
                                    (shop.platformCommission ?? 0)),
                              0
                            )
                          )}
                        </td>
                        <td className="pt-3 pb-1 text-right tabular-nums">
                          {data.byShop.reduce((acc, shop) => acc + shop.orderCount, 0)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-base font-semibold text-gray-900">Pedidos recientes</h2>
              <Link
                href="/dashboard/pedidos"
                className="text-sm font-medium text-dobby-600 hover:text-dobby-800"
              >
                Ver todos los pedidos →
              </Link>
            </div>
            {data.recentOrders.length === 0 ? (
              <p className="text-sm text-gray-500">No hay pedidos entregados recientes.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-100">
                      <th className="pb-3 font-medium">Fecha</th>
                      <th className="pb-3 font-medium">Tienda / Restaurante</th>
                      <th className="pb-3 font-medium">Cliente</th>
                      <th className="pb-3 font-medium text-right">Total</th>
                      <th className="pb-3 font-medium text-right">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {data.recentOrders.map((order) => (
                      <tr key={order.id} className="hover:bg-gray-50/80">
                        <td className="py-3 text-gray-600 whitespace-nowrap">
                          {formatOrderDate(order.createdAt)}
                        </td>
                        <td className="py-3 font-medium text-gray-900">{order.shopName}</td>
                        <td className="py-3 text-gray-700">{order.customerName}</td>
                        <td className="py-3 text-right font-medium tabular-nums">
                          {formatMoney(order.total)}
                        </td>
                        <td className="py-3 text-right">
                          <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80">
                            {STATUS_LABELS[order.status] ?? order.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
