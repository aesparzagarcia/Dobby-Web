"use client";

import { useEffect, useState } from "react";
import { apiFetch, authHeaders } from "@/lib/api";
import { useAdminAccess } from "@/contexts/AdminAccessContext";

const DEMO_PHONES_KEY = "DEMO_PHONES";

/** Celulares que pueden ver y pedir en las tiendas demo. Se guarda aparte de las tarifas. */
export function DemoPhonesCard() {
  const { canWrite } = useAdminAccess();
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/api/admin/app-config/demo-phones", { headers: authHeaders() })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data = (await r.json()) as { phones: string[] };
        setText(data.phones.join("\n"));
        setLoaded(true);
      })
      .catch(() => setError("No se pudieron cargar los celulares demo. Recarga la página."));
  }, []);

  async function save() {
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch("/api/admin/app-config", {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ items: [{ key: DEMO_PHONES_KEY, value: text }] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "No se pudo guardar");
      setMessage("Celulares guardados.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-10 bg-white rounded-2xl border border-gray-100 shadow-sm p-6 lg:p-7">
      <h2 className="text-base font-semibold text-gray-900">Acceso a tiendas demo</h2>
      <p className="mt-1 text-sm text-gray-500 max-w-xl">
        Solo estos celulares ven las tiendas demo en Dobbi y pueden pedir en ellas. Usa el número con el
        que cada persona inicia sesión, uno por línea.
      </p>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setMessage(null);
        }}
        disabled={!loaded || !canWrite}
        rows={5}
        aria-label="Celulares con acceso a tiendas demo"
        placeholder="10 dígitos por línea"
        className="mt-4 w-full max-w-sm border border-gray-200 rounded-xl px-3 py-2.5 text-sm disabled:bg-gray-50"
      />
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
      {message ? <p className="mt-2 text-sm text-emerald-700">{message}</p> : null}
      {canWrite ? (
        <button
          type="button"
          onClick={save}
          disabled={!loaded || saving}
          className="mt-3 block rounded-xl bg-dobby-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-dobby-700 disabled:opacity-50"
        >
          {saving ? "Guardando…" : "Guardar celulares"}
        </button>
      ) : null}
    </section>
  );
}
