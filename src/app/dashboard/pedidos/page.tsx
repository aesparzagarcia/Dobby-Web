"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiFetch, authHeaders, uploadsUrl } from "@/lib/api";
import { ADMIN_ORDERS_CHANGED_EVENT } from "@/contexts/DashboardOrderAlertsContext";
import { OrderActions } from "@/components/dashboard/OrderActions";
import { orderShortCode } from "@/lib/orderShortCode";

const OrderTrackingMap = dynamic(
  () => import("@/components/OrderTrackingMap").then((m) => m.OrderTrackingMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-[320px] bg-gray-100 animate-pulse rounded-lg border border-gray-200" />
    ),
  }
);

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  CONFIRMED: "Confirmado",
  PREPARING: "En preparación",
  READY_FOR_PICKUP: "Listo para recoger",
  ASSIGNED: "Asignado",
  ON_DELIVERY: "En camino",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

const STATUS_COLORS: Record<string, string> = {
  PENDING: "bg-amber-50 text-amber-800 ring-amber-200/80",
  CONFIRMED: "bg-sky-50 text-sky-800 ring-sky-200/80",
  PREPARING: "bg-orange-50 text-orange-800 ring-orange-200/80",
  READY_FOR_PICKUP: "bg-teal-50 text-teal-800 ring-teal-200/80",
  ASSIGNED: "bg-dobby-50 text-dobby-800 ring-dobby-200/80",
  ON_DELIVERY: "bg-indigo-50 text-indigo-800 ring-indigo-200/80",
  DELIVERED: "bg-emerald-50 text-emerald-800 ring-emerald-200/80",
  CANCELLED: "bg-gray-100 text-gray-600 ring-gray-200/80",
};

const PAGE_SIZE_OPTIONS = [10, 25, 50];

type OrderItem = {
  id: string;
  productId: string;
  productName: string | null;
  quantity: number;
  price: number;
  variantName?: string | null;
  choicesLabel?: string | null;
  imageUrl?: string | null;
};

type Order = {
  id: string;
  status: string;
  total: number;
  serviceFee?: number;
  serviceFeeNet?: number;
  serviceFeeIva?: number;
  ivaRate?: number;
  deliveryFee?: number;
  deliveryAddress: string | null;
  deliveryAddressLabel?: string | null;
  createdAt: string;
  /** El repartidor ya trae los productos. */
  pickedUp: boolean;
  shopId: string | null;
  shop: { id: string; name: string; type?: string } | null;
  deliveryManId: string | null;
  deliveryMan: {
    id: string;
    name: string;
    status: string;
    user: { email: string } | null;
  } | null;
  items: OrderItem[];
  customer: { id: string; email: string; name: string | null; lastName: string | null } | null;
};

type ShopOption = { id: string; name: string };

type AdminOrderTracking = {
  id: string;
  status: string;
  customer: { id: string; email: string; name: string | null; lastName: string | null } | null;
  delivery: { address: string | null; lat: number | null; lng: number | null };
  shop: { id: string; name: string; address: string; lat: number | null; lng: number | null } | null;
  deliveryMan: {
    id: string;
    name: string;
    status: string;
    celphone: string | null;
    lastLat: number | null;
    lastLng: number | null;
    lastSeenAt: string | null;
    user: { email: string } | null;
  } | null;
};

const TRACKING_POLL_MS = 5000;

function canOpenTrackingModal(status: string) {
  return status === "ASSIGNED" || status === "ON_DELIVERY";
}

function formatDate(s: string) {
  const d = new Date(s);
  return d.toLocaleString("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatMoney(n: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(n);
}

function customerName(customer: Order["customer"] | AdminOrderTracking["customer"]) {
  if (!customer) return "—";
  const name = [customer.name, customer.lastName].filter(Boolean).join(" ").trim();
  return name || customer.email || "—";
}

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

function IconBuilding({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
      />
    </svg>
  );
}

function IconExport({ className }: { className?: string }) {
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

function IconChevron({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}

function IconBag({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 7h12l-1 13H7L6 7z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 7V6a3 3 0 016 0v1" />
    </svg>
  );
}

function IconStore({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 10l1.2-5h13.6L20 10M5 10v9h14v-9" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 19v-5h6v5" />
    </svg>
  );
}

function IconUser({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 12a4 4 0 100-8 4 4 0 000 8zM5 20a7 7 0 0114 0" />
    </svg>
  );
}

function IconTruck({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 7h11v8H3V7zM14 10h4l3 3v2h-7v-5z" />
      <circle cx="7" cy="17.5" r="1.5" strokeWidth={1.8} />
      <circle cx="17" cy="17.5" r="1.5" strokeWidth={1.8} />
    </svg>
  );
}

function IconPin({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.2" strokeWidth={1.8} />
    </svg>
  );
}

function IconBox({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 8l9-4 9 4-9 4-9-4z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 8v8l9 4 9-4V8" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 12v8" />
    </svg>
  );
}

function IconReceipt({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M7 3h10v18l-2-1.5L13 21l-2-1.5L9 21l-2-1.5L5 21V3h2z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 8h6M9 12h6" />
    </svg>
  );
}

function IconCheck({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <circle cx="12" cy="12" r="9" strokeWidth={1.8} />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 12.5l2.5 2.5L16 9.5" />
    </svg>
  );
}

function IconClose({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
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

export default function PedidosPage() {
  const initialRange = defaultDateRange();
  const [orders, setOrders] = useState<Order[]>([]);
  const [shops, setShops] = useState<ShopOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [shopFilter, setShopFilter] = useState("");
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);
  const [showDemo, setShowDemo] = useState(false);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean } | null>(
    null
  );
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [tracking, setTracking] = useState<AdminOrderTracking | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);

  const loadRequestId = useRef(0);
  const load = useCallback(() => {
    setLoading(true);
    // Al cambiar de filtro, una respuesta vieja no debe pisar a la nueva.
    const requestId = ++loadRequestId.current;
    const isCurrent = () => requestId === loadRequestId.current;
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (showDemo) params.set("demo", "1");
    const q = params.toString();
    apiFetch(`/api/admin/orders${q ? `?${q}` : ""}`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((data) => {
        if (isCurrent()) setOrders(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (isCurrent()) setOrders([]);
      })
      .finally(() => {
        if (isCurrent()) setLoading(false);
      });
  }, [statusFilter, showDemo]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    apiFetch("/api/shops", { headers: authHeaders() })
      .then((r) => r.json())
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setShops(list.map((s: { id: string; name: string }) => ({ id: s.id, name: s.name })));
      })
      .catch(() => setShops([]));
  }, []);

  useEffect(() => {
    const onOrdersChanged = () => load();
    window.addEventListener(ADMIN_ORDERS_CHANGED_EVENT, onOrdersChanged);
    return () => window.removeEventListener(ADMIN_ORDERS_CHANGED_EVENT, onOrdersChanged);
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, shopFilter, dateFrom, dateTo, statusFilter, showDemo]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

    return orders.filter((order) => {
      if (shopFilter && order.shopId !== shopFilter) return false;
      const created = new Date(order.createdAt).getTime();
      if (fromMs != null && created < fromMs) return false;
      if (toMs != null && created > toMs) return false;
      if (!q) return true;

      const haystack = [
        order.id,
        order.shop?.name,
        order.deliveryAddress,
        order.customer?.email,
        order.customer?.name,
        order.customer?.lastName,
        order.deliveryMan?.name,
        order.deliveryMan?.user?.email,
        ...order.items.map((i) => i.productName),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [orders, searchQuery, shopFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = filteredOrders.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const pageEnd = Math.min(safePage * pageSize, filteredOrders.length);
  const paginatedOrders = filteredOrders.slice((safePage - 1) * pageSize, safePage * pageSize);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const fetchTracking = useCallback(async (orderId: string) => {
    const r = await apiFetch(`/api/admin/orders/${orderId}/tracking`, {
      headers: authHeaders(),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      throw new Error(typeof data?.error === "string" ? data.error : "No se pudo cargar el seguimiento");
    }
    return data as AdminOrderTracking;
  }, []);

  useEffect(() => {
    if (!trackingOrderId) {
      setTracking(null);
      setTrackingError(null);
      setTrackingLoading(false);
      return;
    }
    let cancelled = false;
    setTracking(null);
    setTrackingError(null);
    setTrackingLoading(true);
    fetchTracking(trackingOrderId)
      .then((data) => {
        if (!cancelled) setTracking(data);
      })
      .catch((e) => {
        if (!cancelled) setTrackingError(e instanceof Error ? e.message : "Error");
      })
      .finally(() => {
        if (!cancelled) setTrackingLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trackingOrderId, fetchTracking]);

  useEffect(() => {
    if (!trackingOrderId) return;
    const id = trackingOrderId;
    const interval = setInterval(() => {
      fetchTracking(id)
        .then((data) => setTracking(data))
        .catch(() => {});
    }, TRACKING_POLL_MS);
    return () => clearInterval(interval);
  }, [trackingOrderId, fetchTracking]);

  useEffect(() => {
    if (!trackingOrderId && !detailOrderId) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (trackingOrderId) setTrackingOrderId(null);
      else setDetailOrderId(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [trackingOrderId, detailOrderId]);

  useEffect(() => {
    if (!openMenuId) return;
    const close = () => {
      setOpenMenuId(null);
      setMenuPos(null);
    };
    // Defer so the same click that opened the menu does not close it immediately.
    const timer = window.setTimeout(() => {
      window.addEventListener("click", close);
      window.addEventListener("scroll", close, true);
      window.addEventListener("resize", close);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [openMenuId]);

  function exportCsv() {
    const headers = [
      "Fecha",
      "Estado",
      "Total",
      "Tienda",
      "Repartidor",
      "Cliente",
      "Email",
      "Dirección",
      "Productos",
    ];
    const rows = filteredOrders.map((o) => [
      formatDate(o.createdAt),
      STATUS_LABELS[o.status] ?? o.status,
      o.total.toFixed(2),
      o.shop?.name ?? "",
      o.deliveryMan?.name ?? "",
      customerName(o.customer),
      o.customer?.email ?? "",
      o.deliveryAddress ?? "",
      o.items.map((i) => `${i.productName ?? "Producto"} x${i.quantity}`).join("; "),
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pedidos-${showDemo ? "demo-" : ""}${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function formatSeen(iso: string | null) {
    if (!iso) return "—";
    return formatDate(iso);
  }

  const detailOrder = detailOrderId ? orders.find((o) => o.id === detailOrderId) ?? null : null;

  const driverPos =
    tracking?.deliveryMan?.lastLat != null &&
    tracking?.deliveryMan?.lastLng != null &&
    Number.isFinite(tracking.deliveryMan.lastLat) &&
    Number.isFinite(tracking.deliveryMan.lastLng)
      ? { lat: tracking.deliveryMan.lastLat, lng: tracking.deliveryMan.lastLng }
      : null;

  const shopPos =
    tracking?.shop?.lat != null &&
    tracking.shop.lng != null &&
    Number.isFinite(tracking.shop.lat) &&
    Number.isFinite(tracking.shop.lng)
      ? {
          lat: tracking.shop.lat,
          lng: tracking.shop.lng,
          name: tracking.shop.name,
        }
      : null;

  const customerPos =
    tracking?.delivery?.lat != null &&
    tracking.delivery.lng != null &&
    Number.isFinite(tracking.delivery.lat) &&
    Number.isFinite(tracking.delivery.lng)
      ? {
          lat: tracking.delivery.lat,
          lng: tracking.delivery.lng,
          address: tracking.delivery.address ?? undefined,
        }
      : null;

  const mapFitBoundsKey = tracking
    ? `${tracking.id}|${shopPos?.lat ?? ""}|${shopPos?.lng ?? ""}|${customerPos?.lat ?? ""}|${customerPos?.lng ?? ""}|${driverPos ? 1 : 0}`
    : "";

  const showPickupAddressNote =
    tracking?.shop?.address?.trim() &&
    (tracking.shop.lat == null || tracking.shop.lng == null);

  const showDeliveryAddressNote =
    tracking?.delivery.address?.trim() &&
    (tracking.delivery.lat == null || tracking.delivery.lng == null);

  const showDriverLocationNote =
    tracking?.deliveryMan != null && driverPos == null;

  const trackingOnMap =
    tracking?.status === "ASSIGNED" || tracking?.status === "ON_DELIVERY";

  const dateRangeLabel =
    dateFrom && dateTo
      ? `${new Date(`${dateFrom}T12:00:00`).toLocaleDateString("es-MX", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })} – ${new Date(`${dateTo}T12:00:00`).toLocaleDateString("es-MX", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })}`
      : "Rango de fechas";

  const menuOrder = openMenuId ? orders.find((o) => o.id === openMenuId) ?? null : null;

  return (
    <div className="p-6 lg:p-8 max-w-[1600px]">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl lg:text-[1.65rem] font-bold text-gray-900 tracking-tight">
            Pedidos
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {showDemo
              ? "Pedidos demo: no cuentan en ventas ni reportes y se borran a los 7 días."
              : "Consulta y gestiona todos los pedidos de la plataforma."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input
              type="checkbox"
              checked={showDemo}
              onChange={(e) => setShowDemo(e.target.checked)}
              className="w-4 h-4 rounded border-gray-300 text-dobby-600"
            />
            <span className="whitespace-nowrap">Ver demo</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <span className="whitespace-nowrap">Estado:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-dobby-500/30 focus:border-dobby-400 min-w-[9rem]"
            >
              <option value="">Todos</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={exportCsv}
            disabled={filteredOrders.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-dobby-600 hover:bg-dobby-700 disabled:opacity-50 disabled:pointer-events-none text-white text-sm font-semibold px-4 py-2 shadow-sm transition-colors"
          >
            <IconExport className="w-4 h-4" />
            Exportar
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-4">
        <div className="flex flex-col xl:flex-row gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <IconSearch className="w-5 h-5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar pedido, cliente o restaurante…"
              className="w-full rounded-lg border border-gray-200 bg-gray-50/80 pl-10 pr-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-dobby-500/25 focus:border-dobby-400 focus:bg-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50/80 px-3 py-2 text-sm text-gray-700 min-w-[200px]">
              <IconCalendar className="w-4 h-4 text-gray-400 shrink-0" />
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="bg-transparent border-0 p-0 text-sm focus:outline-none w-[7.5rem]"
                aria-label="Desde"
              />
              <span className="text-gray-300">–</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="bg-transparent border-0 p-0 text-sm focus:outline-none w-[7.5rem]"
                aria-label="Hasta"
              />
            </div>
            <div className="relative min-w-[200px]">
              <IconBuilding className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={shopFilter}
                onChange={(e) => setShopFilter(e.target.value)}
                className="w-full appearance-none rounded-lg border border-gray-200 bg-gray-50/80 pl-10 pr-8 py-2.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-dobby-500/25 focus:border-dobby-400 focus:bg-white"
              >
                <option value="">Todos los restaurantes</option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <IconChevron className="w-4 h-4 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 rotate-90 pointer-events-none" />
            </div>
            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
                />
              </svg>
              Más filtros
              <IconChevron
                className={`w-4 h-4 text-gray-400 transition-transform ${showMoreFilters ? "rotate-90" : ""}`}
              />
            </button>
          </div>
        </div>
        {showMoreFilters ? (
          <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter("")}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${
                statusFilter === ""
                  ? "bg-dobby-600 text-white ring-dobby-600"
                  : "bg-white text-gray-600 ring-gray-200 hover:bg-gray-50"
              }`}
            >
              Todos los estados
            </button>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${
                  statusFilter === value
                    ? "bg-dobby-600 text-white ring-dobby-600"
                    : `${STATUS_COLORS[value] ?? "bg-gray-100 text-gray-700 ring-gray-200"} hover:opacity-90`
                }`}
              >
                {label}
              </button>
            ))}
            <span className="w-full text-xs text-gray-400 mt-1">{dateRangeLabel}</span>
          </div>
        ) : null}
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-sm text-gray-500">Cargando pedidos…</div>
        ) : filteredOrders.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-500">No hay pedidos con estos filtros.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50/90">
                  {[
                    "Fecha",
                    "Estado",
                    "Total",
                    "Tienda / Restaurante",
                    "Repartidor",
                    "Cliente",
                    "",
                  ].map((h) => (
                    <th
                      key={h}
                      className="px-4 py-3 text-[11px] font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {paginatedOrders.map((order) => {
                  const trackable = canOpenTrackingModal(order.status);
                  const dmStatus = order.deliveryMan?.status?.toUpperCase() ?? "";
                  return (
                    <tr
                      key={order.id}
                      className="hover:bg-dobby-50/30 transition-colors cursor-pointer"
                      onClick={() => setDetailOrderId(order.id)}
                    >
                      <td className="px-4 py-3.5 text-sm text-gray-700 whitespace-nowrap">
                        {formatDate(order.createdAt)}
                      </td>
                      <td className="px-4 py-3.5">
                        {trackable ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTrackingOrderId(order.id);
                            }}
                            title="Ver mapa: repartidor, restaurante y cliente"
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset cursor-pointer transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-dobby-500/50 ${
                              STATUS_COLORS[order.status] ?? "bg-gray-100 text-gray-700 ring-gray-200"
                            }`}
                          >
                            {STATUS_LABELS[order.status] ?? order.status}
                          </button>
                        ) : (
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
                              STATUS_COLORS[order.status] ?? "bg-gray-100 text-gray-700 ring-gray-200"
                            }`}
                          >
                            {STATUS_LABELS[order.status] ?? order.status}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-sm font-semibold text-gray-900 whitespace-nowrap">
                        {formatMoney(order.total)}
                      </td>
                      <td className="px-4 py-3.5 text-sm text-gray-800 max-w-[160px]">
                        {order.shop?.name ?? "—"}
                      </td>
                      <td className="px-4 py-3.5 text-sm text-gray-800 max-w-[180px]">
                        {order.deliveryMan ? (
                          <>
                            {order.deliveryMan.name || order.deliveryMan.user?.email || "—"}
                            {dmStatus ? (
                              <span
                                className={`text-xs ml-1 ${
                                  dmStatus === "ONLINE" || dmStatus === "ON_DELIVERY"
                                    ? "text-emerald-600 font-medium"
                                    : "text-gray-400"
                                }`}
                              >
                                ({order.deliveryMan.status})
                              </span>
                            ) : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-sm max-w-[200px]">
                        <span className="font-medium text-gray-900 block">
                          {customerName(order.customer)}
                        </span>
                        {order.customer?.email ? (
                          <span className="text-xs text-gray-500 block truncate">
                            {order.customer.email}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (openMenuId === order.id) {
                              setOpenMenuId(null);
                              setMenuPos(null);
                              return;
                            }
                            const rect = e.currentTarget.getBoundingClientRect();
                            const menuWidth = 176;
                            const left = Math.min(
                              Math.max(8, rect.right - menuWidth),
                              window.innerWidth - menuWidth - 8
                            );
                            const openUp = rect.bottom + 120 > window.innerHeight;
                            setMenuPos({
                              top: openUp ? rect.top - 8 : rect.bottom + 4,
                              left,
                              openUp,
                            });
                            setOpenMenuId(order.id);
                          }}
                          className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                          aria-label="Acciones"
                          aria-expanded={openMenuId === order.id}
                        >
                          <IconDots className="w-5 h-5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!loading && filteredOrders.length > 0 ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 border-t border-gray-200 bg-gray-50/50">
            <p className="text-sm text-gray-600">
              Mostrando {pageStart} a {pageEnd} de {filteredOrders.length} pedidos
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-gray-600">
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-dobby-500/25"
                >
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n} por página
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-2 rounded-lg border border-gray-200 bg-white text-gray-600 disabled:opacity-40 hover:bg-gray-50"
                  aria-label="Página anterior"
                >
                  <IconChevron className="w-4 h-4 rotate-180" />
                </button>
                {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                  let pageNum = i + 1;
                  if (totalPages > 5) {
                    if (safePage <= 3) pageNum = i + 1;
                    else if (safePage >= totalPages - 2) pageNum = totalPages - 4 + i;
                    else pageNum = safePage - 2 + i;
                  }
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setPage(pageNum)}
                      className={`min-w-[2.25rem] h-9 rounded-lg text-sm font-medium ${
                        safePage === pageNum
                          ? "bg-dobby-600 text-white"
                          : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-2 rounded-lg border border-gray-200 bg-white text-gray-600 disabled:opacity-40 hover:bg-gray-50"
                  aria-label="Página siguiente"
                >
                  <IconChevron className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {detailOrder ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-detail-title"
          onClick={() => setDetailOrderId(null)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 px-6 pt-6 pb-4 bg-white">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-12 h-12 rounded-2xl bg-violet-50 text-violet-500 flex items-center justify-center shrink-0">
                  <IconBag className="w-6 h-6" />
                </span>
                <div className="min-w-0">
                  <h2 id="order-detail-title" className="text-xl font-bold text-gray-900 truncate">
                    Pedido #{orderShortCode(detailOrder.id)}
                  </h2>
                  <p className="text-sm text-gray-400 mt-0.5">{formatDate(detailOrder.createdAt)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrderId(null)}
                className="w-9 h-9 rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 flex items-center justify-center shrink-0"
                aria-label="Cerrar"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 pb-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ${
                    detailOrder.status === "DELIVERED"
                      ? "bg-emerald-50 text-emerald-600"
                      : detailOrder.status === "CANCELLED"
                        ? "bg-gray-100 text-gray-600"
                        : "bg-sky-50 text-sky-700"
                  }`}
                >
                  {detailOrder.status === "DELIVERED" ? <IconCheck className="w-4 h-4" /> : null}
                  {STATUS_LABELS[detailOrder.status] ?? detailOrder.status}
                </span>
                <div className="rounded-2xl bg-emerald-50 px-4 py-2.5 text-right min-w-[180px]">
                  <p className="text-xs text-emerald-700/80">Total del pedido</p>
                  <p className="text-2xl font-bold text-gray-900 leading-tight">
                    {formatMoney(detailOrder.total)}
                  </p>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-gray-100 px-4 py-3.5 flex items-center gap-3">
                  <span className="w-11 h-11 rounded-xl bg-sky-50 text-sky-500 flex items-center justify-center shrink-0">
                    <IconStore className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-gray-400">Tienda</p>
                    <p className="text-sm font-bold text-gray-900 truncate">{detailOrder.shop?.name ?? "—"}</p>
                  </div>
                </div>
                <div className="rounded-2xl border border-gray-100 px-4 py-3.5 flex items-center gap-3">
                  <span className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-400 flex items-center justify-center shrink-0">
                    <IconUser className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-gray-400">Cliente</p>
                    <p className="text-sm font-bold text-gray-900 truncate">{customerName(detailOrder.customer)}</p>
                    {detailOrder.customer?.email ? (
                      <p className="text-xs text-gray-400 truncate">{detailOrder.customer.email}</p>
                    ) : null}
                  </div>
                </div>
                <div className="rounded-2xl border border-gray-100 px-4 py-3.5 flex items-center gap-3">
                  <span className="w-11 h-11 rounded-xl bg-orange-50 text-orange-400 flex items-center justify-center shrink-0">
                    <IconTruck className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-gray-400">Repartidor</p>
                    <p className="text-sm font-bold text-gray-900 truncate">
                      {detailOrder.deliveryMan
                        ? detailOrder.deliveryMan.name || detailOrder.deliveryMan.user?.email || "—"
                        : "Sin repartidor"}
                    </p>
                    {detailOrder.deliveryMan?.status ? (
                      <span
                        className={`inline-flex items-center gap-1 mt-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          detailOrder.deliveryMan.status === "ONLINE" ||
                          detailOrder.deliveryMan.status === "ON_DELIVERY"
                            ? "bg-emerald-50 text-emerald-600"
                            : "bg-gray-100 text-gray-500"
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        {detailOrder.deliveryMan.status}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="rounded-2xl border border-gray-100 px-4 py-3.5 flex items-center gap-3">
                  <span className="w-11 h-11 rounded-xl bg-violet-50 text-violet-400 flex items-center justify-center shrink-0">
                    <IconPin className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-gray-400">Dirección</p>
                    {detailOrder.deliveryAddressLabel ? (
                      <p className="text-sm font-bold text-gray-900 truncate">{detailOrder.deliveryAddressLabel}</p>
                    ) : null}
                    <p className="text-xs text-gray-500 line-clamp-2">{detailOrder.deliveryAddress ?? "—"}</p>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <IconBox className="w-4 h-4 text-gray-700" />
                  <h3 className="text-sm font-bold text-gray-900">
                    Productos ({detailOrder.items.length})
                  </h3>
                </div>
                {detailOrder.items.length === 0 ? (
                  <p className="text-sm text-gray-500">Este pedido no tiene productos.</p>
                ) : (
                  <ul className="space-y-2">
                    {detailOrder.items.map((item) => {
                      const line = item.price * item.quantity;
                      const variant =
                        item.variantName && item.variantName.trim() && item.variantName !== "Única"
                          ? item.variantName
                          : null;
                      return (
                        <li
                          key={item.id}
                          className="flex items-center gap-3 rounded-2xl border border-gray-100 px-3 py-3"
                        >
                          {item.imageUrl ? (
                            <img
                              src={uploadsUrl(item.imageUrl)}
                              alt=""
                              className="w-14 h-14 rounded-xl object-cover bg-sky-50 shrink-0"
                            />
                          ) : (
                            <div className="w-14 h-14 rounded-xl bg-sky-50 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-gray-900 truncate">
                              {item.productName ?? "Producto"}
                            </p>
                            {variant ? <p className="text-xs text-gray-500 truncate">{variant}</p> : null}
                            {item.choicesLabel ? (
                              <p className="text-xs text-gray-500 truncate">{item.choicesLabel}</p>
                            ) : null}
                            <p className="text-xs text-gray-400 mt-0.5">
                              {item.quantity} × {formatMoney(item.price)}
                            </p>
                          </div>
                          <p className="text-sm font-bold text-gray-900 whitespace-nowrap">
                            {formatMoney(line)}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl bg-indigo-50/70 px-4 py-3">
                <div className="flex items-start gap-3">
                  <span className="w-9 h-9 rounded-xl bg-white text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                    <IconReceipt className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0 text-sm">
                    <div className="flex justify-between gap-3 text-gray-600 py-1">
                      <span>Tarifa de uso</span>
                      <span>{formatMoney(detailOrder.serviceFeeNet ?? detailOrder.serviceFee ?? 0)}</span>
                    </div>
                    <div className="flex justify-between gap-3 text-gray-600 py-1">
                      <span>
                        IVA
                        {detailOrder.ivaRate != null
                          ? ` (${Math.round(detailOrder.ivaRate * 100)}%)`
                          : ""}
                      </span>
                      <span>{formatMoney(detailOrder.serviceFeeIva ?? 0)}</span>
                    </div>
                    <div className="flex justify-between gap-3 text-gray-600 py-1">
                      <span>Envío</span>
                      <span>{formatMoney(detailOrder.deliveryFee ?? 0)}</span>
                    </div>
                    <div className="flex justify-between gap-3 font-bold text-gray-900 border-t border-indigo-100 mt-1 pt-2">
                      <span>Total</span>
                      <span>{formatMoney(detailOrder.total)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {canOpenTrackingModal(detailOrder.status) ? (
                <button
                  type="button"
                  onClick={() => {
                    setDetailOrderId(null);
                    setTrackingOrderId(detailOrder.id);
                  }}
                  className="text-sm font-medium text-indigo-600 hover:text-indigo-700"
                >
                  Ver mapa en vivo
                </button>
              ) : null}

              <OrderActions key={detailOrder.id} order={detailOrder} onChanged={load} />
            </div>
          </div>
        </div>
      ) : null}

      {/* Tracking modal — unchanged logic */}
      {trackingOrderId ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tracking-modal-title"
          onClick={() => setTrackingOrderId(null)}
        >
          <div
            className="bg-white rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 flex items-center justify-between gap-4 px-5 py-4 border-b border-gray-100 bg-white">
              <h2 id="tracking-modal-title" className="text-lg font-semibold text-gray-900">
                Seguimiento en vivo
              </h2>
              <button
                type="button"
                onClick={() => setTrackingOrderId(null)}
                className="rounded-lg px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
              >
                Cerrar
              </button>
            </div>
            <div className="p-5 space-y-4">
              {trackingLoading && !tracking ? (
                <p className="text-sm text-gray-500">Cargando mapa…</p>
              ) : null}
              {trackingError ? <p className="text-sm text-red-600">{trackingError}</p> : null}
              {tracking && trackingOnMap ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-gray-500">Estado:</span>
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                        STATUS_COLORS[tracking.status] ?? "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {STATUS_LABELS[tracking.status] ?? tracking.status}
                    </span>
                  </div>
                  {showPickupAddressNote ? (
                    <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                      Restaurante sin pin en el mapa: <strong>{tracking.shop?.address}</strong>
                    </p>
                  ) : null}
                  {showDeliveryAddressNote ? (
                    <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                      Cliente sin pin en el mapa: <strong>{tracking.delivery.address}</strong>
                    </p>
                  ) : null}
                  {showDriverLocationNote ? (
                    <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                      El repartidor aún no ha enviado ubicación desde DobbiGo.
                    </p>
                  ) : null}
                  <OrderTrackingMap
                    driver={driverPos}
                    shop={shopPos}
                    customer={customerPos}
                    fitBoundsKey={mapFitBoundsKey}
                  />
                  <div className="grid sm:grid-cols-3 gap-4 pt-2">
                    <div className="rounded-lg border border-gray-200 p-4">
                      <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Restaurante</h3>
                      <p className="text-sm font-medium">{tracking.shop?.name ?? "—"}</p>
                      {tracking.shop?.address ? (
                        <p className="text-sm text-gray-600 mt-1 line-clamp-3">{tracking.shop.address}</p>
                      ) : null}
                    </div>
                    <div className="rounded-lg border border-gray-200 p-4">
                      <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Cliente</h3>
                      <p className="text-sm font-medium">{customerName(tracking.customer)}</p>
                      {tracking.delivery.address ? (
                        <p className="text-sm text-gray-500 mt-1 line-clamp-2">{tracking.delivery.address}</p>
                      ) : null}
                    </div>
                    <div className="rounded-lg border border-gray-200 p-4">
                      <h3 className="text-xs font-semibold text-gray-500 uppercase mb-2">Repartidor</h3>
                      {tracking.deliveryMan ? (
                        <>
                          <p className="text-sm font-medium">{tracking.deliveryMan.name}</p>
                          <p className="text-sm text-gray-600 mt-1">
                            Estado: {tracking.deliveryMan.status}
                          </p>
                          <p className="text-sm text-gray-500 mt-1">
                            Última ubicación: {formatSeen(tracking.deliveryMan.lastSeenAt)}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-gray-500">Sin repartidor</p>
                      )}
                    </div>
                  </div>
                </>
              ) : tracking && !trackingLoading ? (
                <p className="text-sm text-gray-500">Este pedido no está en seguimiento en mapa.</p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {typeof document !== "undefined" && openMenuId && menuPos && menuOrder
        ? createPortal(
            <div
              className="fixed z-[60] w-44 rounded-lg border border-gray-200 bg-white py-1 shadow-lg text-left"
              style={{
                top: menuPos.top,
                left: menuPos.left,
                transform: menuPos.openUp ? "translateY(-100%)" : undefined,
              }}
              onClick={(e) => e.stopPropagation()}
              role="menu"
            >
              {canOpenTrackingModal(menuOrder.status) ? (
                <button
                  type="button"
                  role="menuitem"
                  className="w-full px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left"
                  onClick={() => {
                    setOpenMenuId(null);
                    setMenuPos(null);
                    setTrackingOrderId(menuOrder.id);
                  }}
                >
                  Ver mapa en vivo
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="w-full px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left"
                onClick={() => {
                  void navigator.clipboard?.writeText(menuOrder.id);
                  setOpenMenuId(null);
                  setMenuPos(null);
                }}
              >
                Copiar ID
              </button>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
