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
  /** Con valor: el admin lo desconectó y no puede conectarse desde DobbyGo. */
  adminDisconnectedAt: string | null;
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
};

const STATUS_LABELS: Record<string, string> = {
  OFFLINE: "Desconectado",
  ONLINE: "En línea",
  ON_DELIVERY: "En reparto",
};

const ADMIN_DISCONNECTED_FILTER = "ADMIN_DISCONNECTED";

const STATUS_BADGE: Record<string, string> = {
  OFFLINE: "bg-gray-800/75 text-white",
  ONLINE: "bg-emerald-500/95 text-white",
  ON_DELIVERY: "bg-amber-500/95 text-white",
};

function StarIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
    </svg>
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
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [connectionUpdatingId, setConnectionUpdatingId] = useState<string | null>(null);
  const [profilePhotoUploading, setProfilePhotoUploading] = useState(false);
  const [idFrontUploading, setIdFrontUploading] = useState(false);
  const [idBackUploading, setIdBackUploading] = useState(false);
  const [addressProofUploading, setAddressProofUploading] = useState(false);
  const profilePhotoRef = useRef<HTMLInputElement>(null);
  const idFrontRef = useRef<HTMLInputElement>(null);
  const idBackRef = useRef<HTMLInputElement>(null);
  const addressProofRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpenId(null);
      }
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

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
    });
    setModal("edit");
    setMenuOpenId(null);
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
        `¿Desconectar a ${name}? No podrá conectarse ni tomar pedidos hasta que lo vuelvas a conectar. Si lleva un pedido en curso, podrá terminarlo.`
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
        alert(data.error || "No se pudo cambiar la conexión");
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
      alert("No se pudo cambiar la conexión");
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
            Lista de personal de reparto. Haz clic en una tarjeta para editar. Si desconectas a un repartidor, no podrá conectarse desde DobbyGo hasta que lo vuelvas a conectar.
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
              <option value={ADMIN_DISCONNECTED_FILTER}>Desconectado por el admin</option>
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
              <article
                key={d.id}
                className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden hover:shadow-md transition-shadow"
              >
                <div className="relative h-44 bg-gray-100">
                  {d.profilePhotoUrl ? (
                    <img
                      src={uploadsUrl(d.profilePhotoUrl)}
                      alt={d.name}
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-gray-400 text-sm">
                      Sin foto
                    </div>
                  )}
                  <span
                    className={`absolute top-3 left-3 px-2.5 py-1 rounded-md text-xs font-semibold backdrop-blur-sm ${
                      STATUS_BADGE[d.status] ?? STATUS_BADGE.OFFLINE
                    }`}
                  >
                    {STATUS_LABELS[d.status] ?? d.status}
                  </span>
                  <div className="absolute top-3 right-3" ref={menuOpenId === d.id ? menuRef : undefined}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuOpenId(menuOpenId === d.id ? null : d.id);
                      }}
                      className="w-8 h-8 rounded-full bg-white/90 shadow border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-white"
                      aria-label="Opciones"
                    >
                      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden>
                        <path d="M10 6a2 2 0 110-4 2 2 0 010 4zm0 4a2 2 0 110-4 2 2 0 010 4zm0 4a2 2 0 110-4 2 2 0 010 4z" />
                      </svg>
                    </button>
                    {menuOpenId === d.id ? (
                      <div className="absolute right-0 mt-1 w-44 bg-white rounded-lg shadow-lg border border-gray-100 py-1 z-10">
                        <Link
                          href={`/dashboard/repartidores/${d.id}/ganancias`}
                          className="block w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                          onClick={() => setMenuOpenId(null)}
                        >
                          Reporte
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEdit(d)}
                          className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                        >
                          {canWrite ? "Editar" : "Ver"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="px-4 pt-4 pb-3">
                  <h2 className="font-semibold text-gray-900 truncate" title={d.name}>
                    {d.name || "—"}
                  </h2>
                  <p className="text-sm text-gray-500 truncate mt-0.5" title={d.user?.email}>
                    {d.user?.email ?? "—"}
                  </p>
                  <p className="text-sm text-gray-600 mt-2">
                    Debe traer hoy:{" "}
                    <span className="font-semibold text-gray-900">
                      {d.cashToday?.expectedCash == null ? "Sin fondo" : formatMoney(d.cashToday.expectedCash)}
                    </span>
                  </p>
                  {d.adminDisconnectedAt && (
                    <p className="text-sm font-medium text-red-600 mt-2">
                      {d.status === "OFFLINE"
                        ? "Desconectado por el admin"
                        : "Se desconectará al terminar su pedido"}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-3 border-t border-gray-100 mx-4 py-3 gap-2 text-center">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-gray-400 font-medium">Pedidos</p>
                    <p className="text-lg font-bold text-gray-900 mt-0.5">{d.totalDeliveries}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-gray-400 font-medium">Calificación</p>
                    <p className="text-lg font-bold text-gray-900 mt-0.5 flex items-center justify-center gap-0.5">
                      {d.rating != null ? (
                        <>
                          <StarIcon className="w-4 h-4 text-amber-400" />
                          {d.rating.toFixed(1)}
                        </>
                      ) : (
                        "—"
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-gray-400 font-medium">Entregas</p>
                    <p className="text-lg font-bold text-gray-900 mt-0.5">
                      {d.deliverySuccessRate != null ? `${d.deliverySuccessRate}%` : "—"}
                    </p>
                  </div>
                </div>

                <WriteOnly>
                  <div className="px-4 pb-4">
                    <button
                      type="button"
                      disabled={connectionUpdatingId === d.id}
                      onClick={() => setConnection(d, d.adminDisconnectedAt != null)}
                      className={`w-full rounded-lg border py-2 text-sm font-medium transition-colors disabled:opacity-50 ${
                        d.adminDisconnectedAt
                          ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          : "border-red-200 text-red-600 hover:bg-red-50"
                      }`}
                    >
                      {connectionUpdatingId === d.id
                        ? "Guardando…"
                        : d.adminDisconnectedAt
                          ? "Volver a conectar"
                          : "Desconectar"}
                    </button>
                  </div>
                </WriteOnly>

                <div className="grid grid-cols-2 border-t border-gray-100">
                  <Link
                    href={`/dashboard/repartidores/${d.id}/ganancias`}
                    className="flex items-center justify-center gap-1 py-3 text-sm font-medium text-dobby-600 hover:bg-dobby-50 border-r border-gray-100 transition-colors"
                  >
                    Reporte
                  </Link>
                  <button
                    type="button"
                    onClick={() => openEdit(d)}
                    className="flex items-center justify-center gap-1 py-3 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors"
                  >
                    {canWrite ? "Editar" : "Ver"}
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
              </article>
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
