"use client";

import { useEffect, useState } from "react";
import { apiFetch, authHeaders } from "@/lib/api";
import { WriteOnly } from "./WriteOnly";

type Courier = { id: string; name: string; celphone: string | null; busy: boolean };

type Props = {
  order: {
    id: string;
    status: string;
    pickedUp: boolean;
    deliveryManId: string | null;
    deliveryMan: { name: string } | null;
    shop: { type?: string } | null;
  };
  onChanged: () => void;
};

const FINAL = ["DELIVERED", "CANCELLED"];
const COURIER_STATUSES = ["READY_FOR_PICKUP", "ASSIGNED", "ON_DELIVERY"];

/** Cancelar un pedido y cambiar su repartidor, desde el detalle. */
export function OrderActions({ order, onChanged }: Props) {
  const [panel, setPanel] = useState<"courier" | "cancel" | null>(null);
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [selected, setSelected] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasCourier = order.deliveryManId != null;
  const canChangeCourier = COURIER_STATUSES.includes(order.status) && order.shop?.type !== "CAR_WASH";
  const courierName = order.deliveryMan?.name || "El repartidor";

  useEffect(() => {
    if (panel !== "courier") return;
    let current = true;
    setCouriers(null);
    setSelected("");
    apiFetch(`/api/admin/orders/${order.id}/couriers`, { headers: authHeaders() })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const list = (await r.json()) as Courier[];
        if (current) setCouriers(list);
      })
      .catch(() => {
        if (!current) return;
        setCouriers([]);
        setError("No se pudieron cargar los repartidores.");
      });
    return () => {
      current = false;
    };
  }, [panel, order.id]);

  if (FINAL.includes(order.status)) return null;

  function open(next: "courier" | "cancel") {
    setError(null);
    setPanel((p) => (p === next ? null : next));
  }

  async function send(path: "courier" | "cancel", body: object) {
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/orders/${order.id}/${path}`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(typeof data?.error === "string" ? data.error : "No se pudo guardar el cambio.");
        // Si el pedido cambió mientras tanto, muestra su estado actual.
        if (res.status === 409) onChanged();
        return;
      }
      setPanel(null);
      onChanged();
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  const secondary =
    "rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50";

  return (
    <WriteOnly>
      <div className="border-t border-gray-100 pt-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {canChangeCourier ? (
            <button type="button" className={secondary} disabled={saving} onClick={() => open("courier")}>
              {hasCourier ? "Cambiar repartidor" : "Asignar repartidor"}
            </button>
          ) : null}
          <button
            type="button"
            disabled={saving}
            onClick={() => open("cancel")}
            className="rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            Cancelar pedido
          </button>
        </div>

        {panel === "courier" && canChangeCourier ? (
          <div className="rounded-xl border border-gray-200 p-4 space-y-3">
            {order.pickedUp ? (
              <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
                {courierName} ya recogió los productos. Antes de cambiarlo, coordina que se los entregue al nuevo
                repartidor y que este le pague lo que puso en el comercio: el efectivo del pedido pasa a la cuenta
                del nuevo.
              </p>
            ) : null}
            {couriers == null ? (
              <p className="text-sm text-gray-500">Cargando repartidores…</p>
            ) : couriers.length === 0 ? (
              <p className="text-sm text-gray-500">No hay otros repartidores conectados.</p>
            ) : (
              <label className="block text-sm text-gray-600">
                Pasar el pedido a
                <select
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800"
                >
                  <option value="">Elige un repartidor</option>
                  {couriers.map((c) => (
                    <option key={c.id} value={c.id} disabled={c.busy}>
                      {c.name || c.celphone || "Sin nombre"}
                      {c.busy ? " (con pedido en curso)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!selected || saving}
                onClick={() => send("courier", { deliveryManId: selected })}
                className="rounded-lg bg-dobby-600 px-3 py-2 text-sm font-medium text-white hover:bg-dobby-700 disabled:opacity-50"
              >
                {saving ? "Guardando…" : "Asignar"}
              </button>
              {hasCourier && !order.pickedUp ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => send("courier", { deliveryManId: null })}
                  className={secondary}
                >
                  Regresar a la lista de disponibles
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {panel === "cancel" ? (
          <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 space-y-3">
            <p className="text-sm text-gray-700">
              Se cancela el pedido y se avisa al cliente, al comercio y al repartidor si ya tiene uno. No se puede
              deshacer.
              {order.pickedUp
                ? ` ${courierName} ya recogió los productos: acuerda con él y con el comercio qué pasa con ellos y con el dinero.`
                : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => send("cancel", {})}
                className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {saving ? "Cancelando…" : "Sí, cancelar pedido"}
              </button>
              <button type="button" disabled={saving} onClick={() => setPanel(null)} className={secondary}>
                No cancelar
              </button>
            </div>
          </div>
        ) : null}

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
      </div>
    </WriteOnly>
  );
}
