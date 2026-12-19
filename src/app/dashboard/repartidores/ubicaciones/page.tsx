"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch, authHeaders } from "@/lib/api";

const CouriersMap = dynamic(() => import("@/components/CouriersMap").then((m) => m.CouriersMap), {
  ssr: false,
  loading: () => <div className="h-full bg-gray-100 animate-pulse" />,
});

const POLL_MS = 5_000;
/** Después de esto la posición ya no se considera en vivo. */
const STALE_SECONDS = 2 * 60;

type CourierLocation = {
  id: string;
  name: string;
  status: string;
  lat: number | null;
  lng: number | null;
  locationAgeSeconds: number | null;
};

/** Sin acentos ni mayúsculas: "montano" encuentra "Montaño". */
function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

function isStale(c: CourierLocation) {
  return c.locationAgeSeconds == null || c.locationAgeSeconds > STALE_SECONDS;
}

function locationLabel(c: CourierLocation) {
  if (c.lat == null || c.lng == null) return "Sin ubicación";
  const age = c.locationAgeSeconds;
  if (age == null) return "Última ubicación, hora desconocida";
  if (age <= STALE_SECONDS) return "En vivo";
  const minutes = Math.round(age / 60);
  if (minutes < 60) return `Hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Hace ${hours} h`;
  const days = Math.round(hours / 24);
  return `Hace ${days} ${days === 1 ? "día" : "días"}`;
}

export default function CourierLocationsPage() {
  const [couriers, setCouriers] = useState<CourierLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    let active = true;
    let busy = false;

    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const res = await apiFetch("/api/delivery-men/locations", { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        if (!active) return;
        setCouriers(data);
        setError(null);
      } catch {
        if (active) setError("No se pudieron actualizar las ubicaciones. Se reintenta en unos segundos.");
      } finally {
        busy = false;
        if (active) setLoading(false);
      }
    }

    load();
    const interval = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  const query = normalize(search);
  const visible = couriers.filter((c) => normalize(c.name || "Repartidor").includes(query));

  const points = couriers.flatMap((c) =>
    c.lat != null && c.lng != null
      ? [{ id: c.id, name: c.name || "Repartidor", lat: c.lat, lng: c.lng, stale: isStale(c) }]
      : []
  );

  return (
    <div className="p-6 lg:p-8 max-w-[1400px]">
      <Link
        href="/dashboard/repartidores"
        className="inline-flex text-sm text-gray-500 hover:text-dobby-600 mb-4"
      >
        ← Repartidores
      </Link>
      <h1 className="text-2xl font-bold text-gray-900">Ubicar repartidores</h1>
      <p className="text-sm text-gray-500 mt-1 mb-6 max-w-2xl">
        Repartidores conectados. DobbiGo envía la ubicación mientras tienen la app abierta; si la cierran o bloquean
        el teléfono, se muestra la última que enviaron.
      </p>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 mb-4">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-y-auto max-h-[50vh] lg:max-h-none lg:h-[70vh]">
          <div className="sticky top-0 bg-white p-3 border-b border-gray-100">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar repartidor"
              aria-label="Buscar repartidor"
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-dobby-500"
            />
          </div>
          {loading ? (
            <p className="p-4 text-sm text-gray-500">Cargando ubicaciones…</p>
          ) : couriers.length === 0 ? (
            !error && <p className="p-4 text-sm text-gray-500">No hay repartidores conectados.</p>
          ) : visible.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">Ningún repartidor conectado coincide con la búsqueda.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {visible.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={c.lat == null || c.lng == null}
                    onClick={() => {
                      if (c.lat == null || c.lng == null) return;
                      setSelectedId(c.id);
                      setFocus({ lat: c.lat, lng: c.lng });
                    }}
                    className="w-full text-left px-4 py-3 hover:bg-gray-50 disabled:hover:bg-white"
                  >
                    <span className="block text-sm font-semibold text-gray-900 truncate">
                      {c.name || "Repartidor"}
                    </span>
                    <span className="block text-xs text-gray-500 mt-0.5">
                      {c.status === "ON_DELIVERY" ? "En reparto" : "En línea"} ·{" "}
                      <span className={isStale(c) ? "" : "font-medium text-emerald-600"}>{locationLabel(c)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="relative z-0 h-[70vh] rounded-xl overflow-hidden border border-gray-200">
          <CouriersMap
            couriers={points}
            focus={focus}
            selectedId={selectedId}
            onToggle={(id) => setSelectedId((current) => (current === id ? null : id))}
          />
        </div>
      </div>
    </div>
  );
}
