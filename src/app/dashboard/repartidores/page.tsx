"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, authHeaders, authHeadersForUpload, uploadsUrl } from "@/lib/api";
import { WriteOnly } from "@/components/dashboard/WriteOnly";
import { useAdminAccess } from "@/contexts/AdminAccessContext";

type DeliveryMan = {
  id: string;
  name: string;
  profilePhotoUrl: string | null;
  address: string | null;
  colonia: string | null;
  celphone: string | null;
  idImageFrontUrl: string | null;
  idImageBackUrl: string | null;
  addressProofUrl: string | null;
  referenceName: string | null;
  referencePhone: string | null;
  referenceAddress: string | null;
  status: string;
  /** Con valor: el admin lo suspendió y no puede conectarse desde DobbyGo. */
  adminDisconnectedAt: string | null;
  /** Además de los pedidos reales, recibe los de tiendas demo. */
  isDemo?: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  totalDeliveries: number;
  rating: number | null;
  ratingCount: number;
  deliverySuccessRate: number | null;
  cashToday?: {
    expectedCash: number | null;
    openingAmount: number | null;
  } | null;
  user: { id: string; email: string };
};

function formatMoney(n: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(n);
}

const PAGE_SIZE = 12;

const defaultForm = {
  name: "",
  profilePhotoUrl: "",
  address: "",
  colonia: "",
  celphone: "",
  email: "",
  idImageFrontUrl: "",
  idImageBackUrl: "",
  addressProofUrl: "",
  referenceName: "",
  referencePhone: "",
  referenceAddress: "",
  isDemo: false,
};

const STATUS_LABELS: Record<string, string> = {
  OFFLINE: "Desconectado",
  ONLINE: "En línea",
  ON_DELIVERY: "En reparto",
};

const ADMIN_DISCONNECTED_FILTER = "ADMIN_DISCONNECTED";

const STATUS_PILL: Record<string, { pill: string; dot: string }> = {
  OFFLINE: { pill: "bg-gray-100 text-gray-600", dot: "bg-gray-400" },
  ONLINE: { pill: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  ON_DELIVERY: { pill: "bg-amber-50 text-amber-800", dot: "bg-amber-500" },
};

const SUSPENDED_PILL = { pill: "bg-red-50 text-red-700", dot: "bg-red-500" };

function formatLastSeen(iso: string | null): string {
  if (!iso) return "Nunca se ha conectado";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "Visto hace un momento";
  if (minutes < 60) return `Visto hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Visto hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `Visto hace ${days} ${days === 1 ? "día" : "días"}`;
  return `Visto el ${new Date(iso).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "America/Mexico_City",
  })}`;
}

function initials(name: string): string {
  const letters = name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0));
  return letters.join("").toUpperCase() || "?";
}

function StarIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
    </svg>
  );
}

function DeliveryManCard({
  driver: d,
  canWrite,
  updating,
  onEdit,
  onToggleConnection,
}: {
  driver: DeliveryMan;
  canWrite: boolean;
  updating: boolean;
  onEdit: () => void;
  onToggleConnection: () => void;
}) {
  const suspended = d.adminDisconnectedAt != null;
  const finishingOrder = suspended && d.status !== "OFFLINE";
  const pill =
    suspended && !finishingOrder ? SUSPENDED_PILL : STATUS_PILL[d.status] ?? STATUS_PILL.OFFLINE;
  const label = suspended && !finishingOrder ? "Suspendido" : STATUS_LABELS[d.status] ?? d.status;
  const expectedCash = d.cashToday?.expectedCash ?? null;
  const actionClass =
    "flex items-center justify-center py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-dobby-500/40";

  return (
    <article className="flex flex-col bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden hover:shadow-md transition-shadow">
      <div className="flex items-start gap-4 p-4">
        {d.profilePhotoUrl ? (
          <img
            src={uploadsUrl(d.profilePhotoUrl)}
            alt=""
            className="w-20 h-20 shrink-0 rounded-full object-cover bg-gray-100"
          />
        ) : (
          <div
            className="w-20 h-20 shrink-0 rounded-full bg-gray-100 flex items-center justify-center text-xl font-semibold text-gray-500"
            aria-hidden
          >
            {initials(d.name)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-gray-900 leading-snug line-clamp-2" title={d.name}>
            {d.name || "—"}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${pill.pill}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${pill.dot}`} aria-hidden />
              {label}
            </span>
            {d.isDemo && (
              <span className="inline-flex px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 text-xs font-medium">
                Demo
              </span>
            )}
            {d.status === "OFFLINE" && (
              <span className="text-xs text-gray-500">{formatLastSeen(d.lastSeenAt)}</span>
            )}
          </div>
          {d.celphone && (
            <a
              href={`tel:${d.celphone.replace(/[^\d+]/g, "")}`}
              className="mt-2 block w-fit text-sm text-gray-700 hover:underline"
            >
              {d.celphone}
            </a>
          )}
          <p
            className={`text-sm text-gray-500 truncate ${d.celphone ? "mt-0.5" : "mt-2"}`}
            title={d.user?.email}
          >
            {d.user?.email ?? "—"}
          </p>
        </div>
      </div>

      {finishingOrder && (
        <p className="mx-4 mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          Se suspenderá al terminar su pedido.
        </p>
      )}

      <div className="mt-auto">
        <dl className="grid grid-cols-3 gap-2 border-t border-gray-100 mx-4 py-3 text-center">
          <div>
            <dt className="text-xs text-gray-500">Entregados</dt>
            <dd className="mt-0.5 font-semibold text-gray-900 tabular-nums">{d.totalDeliveries}</dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">Calificación</dt>
            <dd className="mt-0.5 font-semibold text-gray-900 tabular-nums flex items-center justify-center gap-1">
              {d.rating != null ? (
                <>
                  <StarIcon className="w-4 h-4 text-amber-400" />
                  {d.rating.toFixed(1)}
                  <span className="text-xs font-normal text-gray-500">({d.ratingCount})</span>
                </>
              ) : (
                <span className="font-normal text-gray-400">—</span>
              )}
            </dd>
          </div>
          <div title="Pedidos entregados entre entregados y cancelados">
            <dt className="text-xs text-gray-500">Completados</dt>
            <dd className="mt-0.5 font-semibold text-gray-900 tabular-nums">
              {d.deliverySuccessRate != null ? (
                `${d.deliverySuccessRate}%`
              ) : (
                <span className="font-normal text-gray-400">—</span>
              )}
            </dd>
          </div>
        </dl>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 mx-4 py-3 text-sm">
          <span className="text-gray-500">Debe traer hoy</span>
          <span
            className={expectedCash == null ? "text-gray-500" : "font-semibold text-gray-900 tabular-nums"}
          >
            {expectedCash == null ? "Sin fondo" : formatMoney(expectedCash)}
          </span>
        </div>

        <div
          className={`grid ${canWrite ? "grid-cols-3" : "grid-cols-2"} divide-x divide-gray-100 border-t border-gray-100`}
        >
          <Link
            href={`/dashboard/repartidores/${d.id}/ganancias`}
            className={`${actionClass} text-gray-900 hover:bg-gray-50`}
          >
            Reporte
          </Link>
          <button type="button" onClick={onEdit} className={`${actionClass} text-gray-900 hover:bg-gray-50`}>
            {canWrite ? "Editar" : "Ver"}
          </button>
          <WriteOnly>
            <button
              type="button"
              disabled={updating}
              onClick={onToggleConnection}
              className={`${actionClass} disabled:opacity-50 ${
                suspended ? "text-emerald-700 hover:bg-emerald-50" : "text-red-600 hover:bg-red-50"
              }`}
            >
              {updating ? "Guardando…" : suspended ? "Reactivar" : "Suspender"}
            </button>
          </WriteOnly>
        </div>
      </div>
    </article>
  );
}

export default function DeliveryMenPage() {
  const { canWrite } = useAdminAccess();
  const [list, setList] = useState<DeliveryMan[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<"closed" | "create" | "edit">("closed");
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(defaultForm);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "name" | "deliveries" | "rating">("recent");
  const [page, setPage] = useState(1);
  const [connectionUpdatingId, setConnectionUpdatingId] = useState<string | null>(null);
  const [profilePhotoUploading, setProfilePhotoUploading] = useState(false);
  const [idFrontUploading, setIdFrontUploading] = useState(false);
  const [idBackUploading, setIdBackUploading] = useState(false);
  const [addressProofUploading, setAddressProofUploading] = useState(false);
  const profilePhotoRef = useRef<HTMLInputElement>(null);
  const idFrontRef = useRef<HTMLInputElement>(null);
  const idBackRef = useRef<HTMLInputElement>(null);
  const addressProofRef = useRef<HTMLInputElement>(null);

  function load() {
    setLoading(true);
    apiFetch("/api/delivery-men", { headers: authHeaders() })
      .then((r) => r.json())
      .then((data) => setList(Array.isArray(data) ? data : []))
      .catch(() => setList([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => load(), []);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, sortBy]);

  const filtered = useMemo(() => {
    let items = [...list];
    const q = search.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.user?.email?.toLowerCase().includes(q) ||
          d.celphone?.toLowerCase().includes(q) ||
          d.colonia?.toLowerCase().includes(q) ||
          d.address?.toLowerCase().includes(q)
      );
    }
    if (statusFilter === ADMIN_DISCONNECTED_FILTER) {
      items = items.filter((d) => d.adminDisconnectedAt != null);
    } else if (statusFilter) {
      items = items.filter((d) => d.status === statusFilter);
    }
    items.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name, "es");
      if (sortBy === "deliveries") return b.totalDeliveries - a.totalDeliveries;
      if (sortBy === "rating") return (b.rating ?? 0) - (a.rating ?? 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return items;
  }, [list, search, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const rangeStart = filtered.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(currentPage * PAGE_SIZE, filtered.length);

  function openEdit(d: DeliveryMan) {
    setEditId(d.id);
    setForm({
      name: d.name || "",
      profilePhotoUrl: d.profilePhotoUrl || "",
      address: d.address || "",
      colonia: d.colonia || "",
      celphone: d.celphone || "",
      email: d.user?.email || "",
      idImageFrontUrl: d.idImageFrontUrl || "",
      idImageBackUrl: d.idImageBackUrl || "",
      addressProofUrl: d.addressProofUrl || "",
      referenceName: d.referenceName || "",
      referencePhone: d.referencePhone || "",
      referenceAddress: d.referenceAddress || "",
      isDemo: d.isDemo === true,
    });
    setModal("edit");
  }

  function openCreate() {
    setModal("create");
    setEditId(null);
    setForm(defaultForm);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (editId) {
      const res = await apiFetch(`/api/delivery-men/${editId}`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({
          name: form.name,
          profilePhotoUrl: form.profilePhotoUrl || null,
          address: form.address || undefined,
          colonia: form.colonia || undefined,
          celphone: form.celphone || undefined,
          idImageFrontUrl: form.idImageFrontUrl || null,
          idImageBackUrl: form.idImageBackUrl || null,
          addressProofUrl: form.addressProofUrl || null,
          referenceName: form.referenceName || undefined,
          referencePhone: form.referencePhone || undefined,
          referenceAddress: form.referenceAddress || undefined,
          isDemo: form.isDemo,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "Error al guardar");
        return;
      }
    } else {
      const res = await apiFetch("/api/delivery-men", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          email: form.email,
          name: form.name,
          profilePhotoUrl: form.profilePhotoUrl || undefined,
          address: form.address || undefined,
          colonia: form.colonia || undefined,
          celphone: form.celphone || undefined,
          idImageFrontUrl: form.idImageFrontUrl || undefined,
          idImageBackUrl: form.idImageBackUrl || undefined,
          addressProofUrl: form.addressProofUrl || undefined,
          referenceName: form.referenceName || undefined,
          referencePhone: form.referencePhone || undefined,
          referenceAddress: form.referenceAddress || undefined,
          isDemo: form.isDemo,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "Error al crear repartidor");
        return;
      }
    }
    setModal("closed");
    setEditId(null);
    setForm(defaultForm);
    load();
  }

  async function setConnection(d: DeliveryMan, connected: boolean) {
    const name = d.name || "este repartidor";
    if (
      !connected &&
      !window.confirm(
        `¿Suspender a ${name}? No podrá conectarse ni tomar pedidos hasta que lo reactives. Si lleva un pedido en curso, podrá terminarlo.`
      )
    ) {
      return;
    }
    setConnectionUpdatingId(d.id);
    try {
      const res = await apiFetch(`/api/delivery-men/${d.id}/connection`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ connected }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(data.error || "No se pudo cambiar el estado del repartidor");
        return;
      }
      setList((prev) =>
        prev.map((x) =>
          x.id === d.id
            ? { ...x, status: data.status, adminDisconnectedAt: data.adminDisconnectedAt }
            : x
        )
      );
    } catch {
      alert("No se pudo cambiar el estado del repartidor");
    } finally {
      setConnectionUpdatingId(null);
    }
  }

  async function handleProfilePhotoUpload(file: File) {
    if (!file?.type.startsWith("image/")) {
      alert("Solo se permiten imágenes (JPEG, PNG, GIF, WebP).");
      return;
    }
    setProfilePhotoUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiFetch("/api/upload/delivery-profile", {
        method: "POST",
        headers: { ...authHeadersForUpload() },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Error al subir la imagen");
        return;
      }
      setForm((f) => ({ ...f, profilePhotoUrl: data.url }));
    } catch {
      alert("Error al subir la imagen");
    } finally {
      setProfilePhotoUploading(false);
      if (profilePhotoRef.current) profilePhotoRef.current.value = "";
    }
  }

  async function handleAddressProofUpload(file: File) {
    if (!file?.type.startsWith("image/")) {
      alert("Solo se permiten imágenes (JPEG, PNG, GIF, WebP).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      alert("La imagen pesa más de 10 MB. Tómala de nuevo o comprímela.");
      return;
    }
    setAddressProofUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiFetch("/api/upload/delivery-address-proof", {
        method: "POST",
        headers: { ...authHeadersForUpload() },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Error al subir la imagen");
        return;
      }
      setForm((f) => ({ ...f, addressProofUrl: data.url }));
    } catch {
      alert("Error al subir la imagen");
    } finally {
      setAddressProofUploading(false);
      if (addressProofRef.current) addressProofRef.current.value = "";
    }
  }

  async function handleIdUpload(side: "front" | "back", file: File) {
    if (!file?.type.startsWith("image/")) {
      alert("Solo se permiten imágenes (JPEG, PNG, GIF, WebP).");
      return;
    }
    if (side === "front") setIdFrontUploading(true);
    else setIdBackUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("side", side);
      const res = await apiFetch("/api/upload/delivery-id", {
        method: "POST",
        headers: { ...authHeadersForUpload() },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Error al subir la imagen");
        return;
      }
      setForm((f) =>
        side === "front" ? { ...f, idImageFrontUrl: data.url } : { ...f, idImageBackUrl: data.url }
      );
    } catch {
      alert("Error al subir la imagen");
    } finally {
      if (side === "front") setIdFrontUploading(false);
      else setIdBackUploading(false);
      if (side === "front" && idFrontRef.current) idFrontRef.current.value = "";
      if (side === "back" && idBackRef.current) idBackRef.current.value = "";
    }
  }

  return (
    <div className="p-6 lg:p-8 max-w-[1400px]">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-2">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Repartidores</h1>
          <p className="text-sm text-gray-500 mt-1 max-w-xl">
            Lista de personal de reparto. Si suspendes a un repartidor, no podrá conectarse desde DobbyGo hasta que lo reactives.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href="/dashboard/repartidores/ubicaciones"
              className="text-sm font-medium text-dobby-600 hover:text-dobby-700 px-3 py-1.5 rounded-lg hover:bg-dobby-50 border border-dobby-100"
            >
              Ubicar repartidores
            </Link>
            <Link
              href="/dashboard/repartidores/cobertura"
              className="text-sm font-medium text-dobby-600 hover:text-dobby-700 px-3 py-1.5 rounded-lg hover:bg-dobby-50 border border-dobby-100"
            >
              Cobertura de horarios
            </Link>
            <Link
              href="/dashboard/repartidores/incentivos"
              className="text-sm font-medium text-dobby-600 hover:text-dobby-700 px-3 py-1.5 rounded-lg hover:bg-dobby-50 border border-dobby-100"
            >
              Bonos e incentivos
            </Link>
          </div>
        </div>
        <WriteOnly>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 shrink-0 bg-dobby-600 hover:bg-dobby-700 text-white font-medium px-5 py-2.5 rounded-lg shadow-sm transition-colors"
          >
            <span className="text-lg leading-none">+</span>
            Añadir repartidor
          </button>
        </WriteOnly>
      </div>

      <div className="mt-6 flex flex-col lg:flex-row gap-3 lg:items-center">
        <div className="relative flex-1 max-w-md">
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.75}
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar repartidor..."
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-dobby-500/30 focus:border-dobby-400"
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <span className="whitespace-nowrap">Estado:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-white border border-gray-200 rounded-lg px-3 py-2.5 text-sm min-w-[120px] focus:outline-none focus:ring-2 focus:ring-dobby-500/30"
            >
              <option value="">Todos</option>
              <option value="ONLINE">En línea</option>
              <option value="OFFLINE">Desconectado</option>
              <option value="ON_DELIVERY">En reparto</option>
              <option value={ADMIN_DISCONNECTED_FILTER}>Suspendido</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <span className="whitespace-nowrap">Ordenar por:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="bg-white border border-gray-200 rounded-lg px-3 py-2.5 text-sm min-w-[150px] focus:outline-none focus:ring-2 focus:ring-dobby-500/30"
            >
              <option value="recent">Más recientes</option>
              <option value="name">Nombre</option>
              <option value="deliveries">Más pedidos</option>
              <option value="rating">Mejor calificación</option>
            </select>
          </label>
        </div>
      </div>

      {loading ? (
        <p className="text-gray-500 mt-10">Cargando repartidores…</p>
      ) : filtered.length === 0 ? (
        <div className="mt-10 rounded-xl border border-dashed border-gray-200 bg-white p-12 text-center">
          <p className="text-gray-500 text-sm">
            {list.length === 0
              ? 'Aún no hay repartidores. Usa "Añadir repartidor" para registrar uno.'
              : "No hay repartidores que coincidan con tu búsqueda."}
          </p>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
            {pageItems.map((d) => (
              <DeliveryManCard
                key={d.id}
                driver={d}
                canWrite={canWrite}
                updating={connectionUpdatingId === d.id}
                onEdit={() => openEdit(d)}
                onToggleConnection={() => setConnection(d, d.adminDisconnectedAt != null)}
              />
            ))}
          </div>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p className="text-sm text-gray-500">
              Mostrando {rangeStart} a {rangeEnd} de {filtered.length} repartidor
              {filtered.length !== 1 ? "es" : ""}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:pointer-events-none"
                aria-label="Página anterior"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter((n) => totalPages <= 7 || Math.abs(n - currentPage) <= 2 || n === 1 || n === totalPages)
                .map((n, idx, arr) => {
                  const prev = arr[idx - 1];
                  const showEllipsis = prev != null && n - prev > 1;
                  return (
                    <span key={n} className="flex items-center">
                      {showEllipsis ? <span className="px-1 text-gray-400">…</span> : null}
                      <button
                        type="button"
                        onClick={() => setPage(n)}
                        className={`min-w-[36px] h-9 px-2 rounded-lg text-sm font-medium ${
                          n === currentPage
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
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:pointer-events-none"
                aria-label="Página siguiente"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          </div>
        </>
      )}

      {(modal === "create" || modal === "edit") && (
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full p-6 my-8 max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              {modal === "create" ? "Nuevo repartidor" : canWrite ? "Editar repartidor" : "Detalle de repartidor"}
            </h2>
            <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <fieldset disabled={!canWrite} className="contents">
              <div className="sm:col-span-2">
                <label className="block text-sm text-gray-600 mb-1">Foto de perfil</label>
                <input
                  ref={profilePhotoRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  onChange={(e) => e.target.files?.[0] && handleProfilePhotoUpload(e.target.files[0])}
                  disabled={profilePhotoUploading}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-dobby-50 file:text-dobby-700"
                />
                {profilePhotoUploading && <p className="mt-1 text-xs text-gray-500">Subiendo…</p>}
                {form.profilePhotoUrl && (
                  <div className="mt-2 flex items-center gap-2">
                    <img
                      src={uploadsUrl(form.profilePhotoUrl)}
                      alt="Foto de perfil"
                      className="w-16 h-16 rounded-full object-cover border bg-gray-100"
                    />
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, profilePhotoUrl: "" }))}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Nombre</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-dobby-500/30 focus:border-dobby-400 outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Celular</label>
                <input
                  type="tel"
                  value={form.celphone}
                  onChange={(e) => setForm((f) => ({ ...f, celphone: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-dobby-500/30 outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm text-gray-600 mb-1">Dirección</label>
                <input
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-dobby-500/30 outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm text-gray-600 mb-1">Colonia</label>
                <input
                  value={form.colonia}
                  onChange={(e) => setForm((f) => ({ ...f, colonia: e.target.value }))}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-dobby-500/30 outline-none"
                />
              </div>
              {modal === "create" ? (
                <div className="sm:col-span-2">
                  <label className="block text-sm text-gray-600 mb-1">Correo</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-dobby-500/30 outline-none"
                    required
                  />
                  <p className="text-xs text-gray-500 mt-0.5">
                    El acceso a la app es con celular y OTP; no se usa contraseña.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Correo</label>
                    <input
                      type="email"
                      value={form.email}
                      readOnly
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 bg-gray-50 text-gray-600"
                    />
                    <p className="text-xs text-gray-500 mt-0.5">El correo no se puede cambiar.</p>
                  </div>
                </>
              )}

              <div>
                <label className="block text-sm text-gray-600 mb-1">Identificación (anverso)</label>
                <input
                  ref={idFrontRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  onChange={(e) => e.target.files?.[0] && handleIdUpload("front", e.target.files[0])}
                  disabled={idFrontUploading}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-dobby-50 file:text-dobby-700"
                />
                {idFrontUploading && <p className="mt-1 text-xs text-gray-500">Subiendo…</p>}
                {form.idImageFrontUrl && (
                  <div className="mt-2 flex items-center gap-2">
                    <img
                      src={uploadsUrl(form.idImageFrontUrl)}
                      alt="ID anverso"
                      className="w-20 h-14 rounded object-cover border bg-gray-100"
                    />
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, idImageFrontUrl: "" }))}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Identificación (reverso)</label>
                <input
                  ref={idBackRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  onChange={(e) => e.target.files?.[0] && handleIdUpload("back", e.target.files[0])}
                  disabled={idBackUploading}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-dobby-50 file:text-dobby-700"
                />
                {idBackUploading && <p className="mt-1 text-xs text-gray-500">Subiendo…</p>}
                {form.idImageBackUrl && (
                  <div className="mt-2 flex items-center gap-2">
                    <img
                      src={uploadsUrl(form.idImageBackUrl)}
                      alt="ID reverso"
                      className="w-20 h-14 rounded object-cover border bg-gray-100"
                    />
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, idImageBackUrl: "" }))}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm text-gray-600 mb-1">Comprobante de domicilio</label>
                <input
                  ref={addressProofRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  onChange={(e) =>
                    e.target.files?.[0] && handleAddressProofUpload(e.target.files[0])
                  }
                  disabled={addressProofUploading}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-dobby-50 file:text-dobby-700"
                />
                {addressProofUploading && <p className="mt-1 text-xs text-gray-500">Subiendo…</p>}
                {form.addressProofUrl && (
                  <div className="mt-2 flex items-center gap-2">
                    <img
                      src={uploadsUrl(form.addressProofUrl)}
                      alt="Comprobante de domicilio"
                      className="w-20 h-14 rounded object-cover border bg-gray-100"
                    />
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, addressProofUrl: "" }))}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </div>

              <div className="sm:col-span-2 border-t border-gray-100 pt-3 mt-1">
                <p className="text-sm font-medium text-gray-700 mb-2">Referencia</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Nombre</label>
                    <input
                      value={form.referenceName}
                      onChange={(e) => setForm((f) => ({ ...f, referenceName: e.target.value }))}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-dobby-500/30"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Teléfono</label>
                    <input
                      type="tel"
                      value={form.referencePhone}
                      onChange={(e) => setForm((f) => ({ ...f, referencePhone: e.target.value }))}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-dobby-500/30"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-gray-600 mb-1">Dirección</label>
                    <input
                      value={form.referenceAddress}
                      onChange={(e) => setForm((f) => ({ ...f, referenceAddress: e.target.value }))}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-dobby-500/30"
                    />
                  </div>
                </div>
              </div>

              <label className="sm:col-span-2 border-t border-gray-100 pt-3 mt-1 flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isDemo}
                  onChange={(e) => setForm((f) => ({ ...f, isDemo: e.target.checked }))}
                  className="mt-0.5 w-4 h-4 rounded border-gray-300 text-dobby-600"
                />
                <span>
                  <span className="block text-sm font-medium text-gray-700">Repartidor demo</span>
                  <span className="block text-xs text-gray-500 mt-0.5">
                    Además de los pedidos reales, recibe los de tiendas demo. Las entregas demo no cuentan en sus ganancias ni en su efectivo.
                  </span>
                </span>
              </label>

              </fieldset>
              <div className="sm:col-span-2 flex gap-2 pt-2">
                <WriteOnly>
                  <button
                    type="submit"
                    className="bg-dobby-600 hover:bg-dobby-700 text-white px-5 py-2 rounded-lg font-medium transition-colors"
                  >
                    {modal === "create" ? "Crear repartidor" : "Guardar"}
                  </button>
                </WriteOnly>
                <button
                  type="button"
                  onClick={() => {
                    setModal("closed");
                    setEditId(null);
                    setForm(defaultForm);
                  }}
                  className="border border-gray-200 px-5 py-2 rounded-lg hover:bg-gray-50 text-gray-700"
                >
                  {canWrite ? "Cancelar" : "Cerrar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
