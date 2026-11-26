"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { apiFetch, authHeaders, uploadsUrl } from "@/lib/api";
import { useAdminAccess } from "@/contexts/AdminAccessContext";

type DeliveryRow = {
  id: string;
  deliveryFee: number;
  total: number;
  serviceFee: number;
  deliveryAddress: string | null;
  deliveredAt: string | null;
  createdAt: string;
  onDeliveryStartedAt: string | null;
  deliveryRating: number | null;
  shopId: string | null;
  shopName: string;
  earned: number;
};

type CashBreakdown = {
  date: string;
  openingAmount: number | null;
  productsSubtotal: number;
  serviceFeeNet: number;
  serviceFeeIva: number;
  deliveryFees: number;
  customerTotal: number;
  courierCommission: number;
  courierPayout: number;
  inRouteCount: number;
  inRouteProducts: number;
  expectedCash: number | null;
};

type EarningsResponse = {
  deliveryMan: {
    id: string;
    name: string;
    profilePhotoUrl: string | null;
    status: string;
    totalDeliveries: number;
    email: string;
  };
  date: string;
  summary: {
    deliveryCount: number;
    totalDeliveryFees?: number;
    totalCommission?: number;
    totalEarned: number;
    totalOrderValue: number;
  };
  cash?: CashBreakdown | null;
  week?: {
    week_start: string;
    week_end: string;
    active_hours_label: string;
    deliveries: number;
    weekly_bonus_pesos: number;
    weekly_status: string;
    weekly_level_label: string;
    next_goal: { message: string } | null;
    weekend: { deliveries: number; goal: number; unlocked_pesos: number; status: string };
  };
  deliveries: DeliveryRow[];
};

function mexicoTodayInput() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function formatMoney(n: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(n);
}

function formatTime(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateLabel(isoDate: string) {
  const d = new Date(`${isoDate}T12:00:00`);
  return d.toLocaleDateString("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default function DriverEarningsPage() {
  const params = useParams();
  const { canWrite } = useAdminAccess();
  const id = typeof params.id === "string" ? params.id : "";
  const [date, setDate] = useState(() => mexicoTodayInput());
  const [data, setData] = useState<EarningsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingInput, setOpeningInput] = useState("");
  const [savingOpening, setSavingOpening] = useState(false);
  const [openingError, setOpeningError] = useState<string | null>(null);

  const load = useCallback(
    (day: string) => {
      if (!id) return;
      setLoading(true);
      setError(null);
      apiFetch(`/api/delivery-men/${id}/earnings?date=${encodeURIComponent(day)}`, {
        headers: authHeaders(),
      })
        .then(async (r) => {
          const body = await r.json().catch(() => ({}));
          if (!r.ok) {
            throw new Error(body.error || "No se pudo cargar el historial");
          }
          return body as EarningsResponse;
        })
        .then(setData)
        .catch((e: Error) => {
          setData(null);
          setError(e.message || "Error al cargar");
        })
        .finally(() => setLoading(false));
    },
    [id]
  );

  useEffect(() => {
    load(date);
  }, [date, load]);

  useEffect(() => {
    const amount = data?.cash?.openingAmount;
    setOpeningInput(amount == null ? "" : String(amount));
    setOpeningError(null);
  }, [data]);

  async function saveOpening(e: React.FormEvent) {
    e.preventDefault();
    if (!id || !canWrite) return;
    const amount = Number(openingInput);
    if (!Number.isFinite(amount) || amount < 0) {
      setOpeningError("Escribe un fondo de 0 o más.");
      return;
    }
    setSavingOpening(true);
    setOpeningError(null);
    try {
      const res = await apiFetch(`/api/delivery-men/${id}/cash-opening`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ date, amount }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "No se pudo guardar el fondo");
      }
      load(date);
    } catch (err) {
      setOpeningError(err instanceof Error ? err.message : "No se pudo guardar el fondo");
    } finally {
      setSavingOpening(false);
    }
  }

  const today = mexicoTodayInput();
  const cash = data?.cash;

  return (
    <div className="p-6 lg:p-8 max-w-[1200px]">
      <div className="mb-6">
        <Link
          href="/dashboard/repartidores"
          className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-dobby-600 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Volver a repartidores
        </Link>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
        <div className="flex items-start gap-4 min-w-0">
          {data?.deliveryMan.profilePhotoUrl ? (
            <img
              src={uploadsUrl(data.deliveryMan.profilePhotoUrl)}
              alt={data.deliveryMan.name}
              className="w-14 h-14 rounded-full object-cover border border-gray-200 shrink-0"
            />
          ) : (
            <div className="w-14 h-14 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-400 text-xs shrink-0">
              Sin foto
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-gray-900 truncate">
              {data?.deliveryMan.name ?? (loading ? "Cargando…" : "Repartidor")}
            </h1>
            <p className="text-sm text-gray-500 mt-0.5 truncate">
              {data?.deliveryMan.email ?? "Entregas y generado del día"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <span className="whitespace-nowrap">Día:</span>
            <input
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
              className="bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-dobby-500/30 focus:border-dobby-400"
            />
          </label>
          {date !== today ? (
            <button
              type="button"
              onClick={() => setDate(today)}
              className="text-sm font-medium text-dobby-600 hover:text-dobby-700 px-3 py-2 rounded-lg hover:bg-dobby-50 transition-colors"
            >
              Ver hoy
            </button>
          ) : null}
        </div>
      </div>

      <p className="text-sm text-gray-500 mb-4 capitalize">{formatDateLabel(date)}</p>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {loading && !data ? (
        <p className="text-gray-500 mt-6">Cargando historial…</p>
      ) : data ? (
        <>
          {cash ? (
            <section className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 mb-8">
              <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
                <div>
                  <p className="text-xs uppercase tracking-wide text-gray-400 font-medium">Debe traer</p>
                  <p className="text-3xl font-bold text-gray-900 mt-1">
                    {cash.expectedCash == null ? "Sin fondo" : formatMoney(cash.expectedCash)}
                  </p>
                  <p className="text-sm text-gray-500 mt-1 max-w-xl">
                    Fondo + tarifa de uso + IVA + envío. Los productos se pagan en la tienda y el cliente los
                    reembolsa, así que no se suman otra vez.
                  </p>
                </div>
                <form onSubmit={saveOpening} className="flex flex-col gap-2 min-w-[220px]">
                  <label className="text-sm text-gray-600" htmlFor="cash-opening">
                    Fondo del día
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="cash-opening"
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={openingInput}
                      disabled={!canWrite || savingOpening}
                      onChange={(e) => setOpeningInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-dobby-500/30 focus:border-dobby-400 disabled:bg-gray-50"
                    />
                    {canWrite ? (
                      <button
                        type="submit"
                        disabled={savingOpening}
                        className="shrink-0 rounded-lg bg-dobby-600 text-white text-sm font-medium px-3 py-2 hover:bg-dobby-700 disabled:opacity-60"
                      >
                        {savingOpening ? "Guardando…" : "Guardar"}
                      </button>
                    ) : null}
                  </div>
                  {openingError ? <p className="text-sm text-red-600">{openingError}</p> : null}
                </form>
              </div>

              <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {(
                  [
                    ["Fondo", cash.openingAmount],
                    ["Productos", cash.productsSubtotal],
                    ["Tarifa de uso", cash.serviceFeeNet],
                    ["IVA", cash.serviceFeeIva],
                    ["Envío", cash.deliveryFees],
                    ["Total del cliente", cash.customerTotal],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wide text-gray-400 font-medium">{label}</p>
                    <p className="text-sm font-semibold text-gray-900 mt-0.5">
                      {value == null ? "—" : formatMoney(value)}
                    </p>
                  </div>
                ))}
              </div>

              {cash.inRouteCount > 0 ? (
                <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 mt-4">
                  {cash.inRouteCount === 1 ? "Hay 1 pedido en camino" : `Hay ${cash.inRouteCount} pedidos en camino`}.
                  Ya pagó {formatMoney(cash.inRouteProducts)} en productos y el cliente todavía no paga, así que esa
                  cantidad se resta de lo que debe traer.
                </p>
              ) : null}

              <p className="text-xs text-gray-500 mt-4">
                Del envío, {formatMoney(cash.courierCommission)} es comisión de Dobbi y{" "}
                {formatMoney(cash.courierPayout)} es la ganancia del repartidor. Esas partes ya están dentro del envío.
              </p>
            </section>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
              <p className="text-xs uppercase tracking-wide text-gray-400 font-medium">A pagar</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">
                {formatMoney(data.summary.totalEarned)}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                Envío {formatMoney(data.summary.totalDeliveryFees ?? data.summary.totalEarned)} menos
                comisión {formatMoney(data.summary.totalCommission ?? 0)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
              <p className="text-xs uppercase tracking-wide text-gray-400 font-medium">Comisión</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">
                {formatMoney(data.summary.totalCommission ?? 0)}
              </p>
              <p className="text-xs text-gray-500 mt-1">Se rebaja del envío y se queda en Dobbi</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
              <p className="text-xs uppercase tracking-wide text-gray-400 font-medium">Entregas</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">{data.summary.deliveryCount}</p>
              <p className="text-xs text-gray-500 mt-1">Pedidos entregados ese día</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
              <p className="text-xs uppercase tracking-wide text-gray-400 font-medium">Valor pedidos</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">
                {formatMoney(data.summary.totalOrderValue)}
              </p>
              <p className="text-xs text-gray-500 mt-1">Total cobrado a clientes</p>
            </div>
          </div>

          {data.week ? (
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 mb-8">
              <h2 className="font-semibold text-gray-900">Esta semana</h2>
              <p className="text-sm text-gray-500 mt-0.5">
                {data.week.week_start} → {data.week.week_end} · {data.week.weekly_level_label}
              </p>
              <div className="mt-3 grid sm:grid-cols-4 gap-3 text-sm">
                <div>
                  <p className="text-gray-400 text-xs uppercase">Horas activas</p>
                  <p className="font-semibold text-gray-900">{data.week.active_hours_label}</p>
                </div>
                <div>
                  <p className="text-gray-400 text-xs uppercase">Pedidos</p>
                  <p className="font-semibold text-gray-900">{data.week.deliveries}</p>
                </div>
                <div>
                  <p className="text-gray-400 text-xs uppercase">Bono semanal</p>
                  <p className="font-semibold text-gray-900">
                    ${data.week.weekly_bonus_pesos} · {data.week.weekly_status}
                  </p>
                </div>
                <div>
                  <p className="text-gray-400 text-xs uppercase">Reto fin de semana</p>
                  <p className="font-semibold text-gray-900">
                    {data.week.weekend.deliveries}/{data.week.weekend.goal} · $
                    {data.week.weekend.unlocked_pesos}
                  </p>
                </div>
              </div>
              {data.week.next_goal ? (
                <p className="text-sm text-dobby-700 mt-3">{data.week.next_goal.message}</p>
              ) : null}
            </div>
          ) : null}

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900">Registro de entregas</h2>
              <p className="text-sm text-gray-500 mt-0.5">
                Dirección, hora y lo generado por cada entrega
              </p>
            </div>

            {data.deliveries.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-gray-500">
                No hay entregas registradas para este día.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100 bg-gray-50/80">
                      <th className="px-5 py-3 font-medium">Hora</th>
                      <th className="px-5 py-3 font-medium">Tienda</th>
                      <th className="px-5 py-3 font-medium">Dirección</th>
                      <th className="px-5 py-3 font-medium text-right">Envío</th>
                      <th className="px-5 py-3 font-medium text-right">Pedido</th>
                      <th className="px-5 py-3 font-medium text-center">Calif.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.deliveries.map((row) => (
                      <tr key={row.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60">
                        <td className="px-5 py-3 text-gray-700 whitespace-nowrap font-medium">
                          {formatTime(row.deliveredAt)}
                        </td>
                        <td className="px-5 py-3 text-gray-900 max-w-[160px] truncate" title={row.shopName}>
                          {row.shopName}
                        </td>
                        <td
                          className="px-5 py-3 text-gray-600 max-w-[280px] truncate"
                          title={row.deliveryAddress ?? undefined}
                        >
                          {row.deliveryAddress || "—"}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-gray-900 whitespace-nowrap">
                          {formatMoney(row.earned)}
                        </td>
                        <td className="px-5 py-3 text-right text-gray-600 whitespace-nowrap">
                          {formatMoney(row.total)}
                        </td>
                        <td className="px-5 py-3 text-center text-gray-700">
                          {row.deliveryRating != null ? row.deliveryRating : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-gray-50/80 border-t border-gray-100">
                      <td colSpan={3} className="px-5 py-3 text-sm font-medium text-gray-700">
                        Total del día ({data.summary.deliveryCount} entrega
                        {data.summary.deliveryCount !== 1 ? "s" : ""})
                      </td>
                      <td className="px-5 py-3 text-right font-bold text-gray-900 whitespace-nowrap">
                        {formatMoney(data.summary.totalEarned)}
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-gray-700 whitespace-nowrap">
                        {formatMoney(data.summary.totalOrderValue)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
