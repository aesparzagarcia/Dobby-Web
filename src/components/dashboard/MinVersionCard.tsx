"use client";

import { useEffect, useState } from "react";
import { apiFetch, authHeaders } from "@/lib/api";
import { useAdminAccess } from "@/contexts/AdminAccessContext";

const PLATFORMS = [
  { key: "MIN_VERSION_IOS", name: "iPhone", store: "App Store" },
  { key: "MIN_VERSION_ANDROID", name: "Android", store: "Google Play" },
] as const;

type PlatformKey = (typeof PLATFORMS)[number]["key"];
type Versions = Record<PlatformKey, string>;

const EMPTY: Versions = { MIN_VERSION_IOS: "", MIN_VERSION_ANDROID: "" };
/** Mismo formato que valida el backend. */
const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}(\.\d{1,4})?$/;

/** Versión mínima de Dobbi. Con una menor, el cliente solo puede actualizar. */
export function MinVersionCard() {
  const { canWrite } = useAdminAccess();
  const [saved, setSaved] = useState<Versions>(EMPTY);
  const [draft, setDraft] = useState<Versions>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/api/admin/app-config", { headers: authHeaders() })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const rows = (await r.json()) as { key: string; value: string }[];
        const versions = { ...EMPTY };
        for (const { key } of PLATFORMS) {
          versions[key] = rows.find((row) => row.key === key)?.value ?? "";
        }
        setSaved(versions);
        setDraft(versions);
        setLoaded(true);
      })
      .catch(() => setError("No se pudo cargar la versión mínima. Recarga la página."));
  }, []);

  const changed = PLATFORMS.filter(({ key }) => draft[key].trim() !== saved[key]);

  async function save() {
    setMessage(null);
    setError(null);
    const invalid = changed.find(({ key }) => draft[key].trim() && !VERSION_PATTERN.test(draft[key].trim()));
    if (invalid) {
      setError(`${invalid.name}: escribe la versión con el formato 1.2.0, o déjala vacía para apagarla.`);
      return;
    }
    const required = changed.filter(({ key }) => draft[key].trim());
    if (required.length > 0) {
      const lines = required.map(
        ({ key, name, store }) => `• ${name}: menores a ${draft[key].trim()}. Revisa que ya esté publicada en ${store}.`
      );
      const ok = window.confirm(
        `Quienes tengan una versión menor no podrán usar Dobbi hasta actualizar:\n\n${lines.join("\n")}\n\n¿Guardar?`
      );
      if (!ok) return;
    }
    setSaving(true);
    try {
      const items = changed.map(({ key }) => ({ key, value: draft[key].trim() }));
      const res = await apiFetch("/api/admin/app-config", {
        method: "PUT",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "No se pudo guardar");
      const next = { ...saved };
      for (const { key } of changed) next[key] = draft[key].trim();
      setSaved(next);
      setDraft(next);
      setMessage("Versión mínima guardada.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-10 bg-white rounded-2xl border border-gray-100 shadow-sm p-6 lg:p-7">
      <h2 className="text-base font-semibold text-gray-900">Actualización obligatoria de Dobbi</h2>
      <p className="mt-1 text-sm text-gray-500 max-w-xl">
        Quien tenga una versión menor a esta solo podrá actualizar, no podrá pedir. Déjala vacía para no
        obligar a nadie. Ponla solo cuando la versión ya esté publicada en la tienda.
      </p>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
        {PLATFORMS.map(({ key, name }) => (
          <label key={key} className="block">
            <span className="text-sm font-medium text-gray-700">{name}</span>
            <input
              value={draft[key]}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, [key]: e.target.value }));
                setMessage(null);
                setError(null);
              }}
              disabled={!loaded || saving || !canWrite}
              inputMode="decimal"
              autoComplete="off"
              placeholder="Ej. 1.2.0"
              className="mt-1.5 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm disabled:bg-gray-50"
            />
            <span className="mt-1 block text-xs text-gray-500">
              {!loaded ? "\u00A0" : saved[key] ? `Obligatoria desde la ${saved[key]}` : "Apagada"}
            </span>
          </label>
        ))}
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-red-600">{error}</p> : null}
      {message ? <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p> : null}
      {canWrite ? (
        <button
          type="button"
          onClick={save}
          disabled={!loaded || saving || changed.length === 0}
          className="mt-4 block rounded-xl bg-dobby-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-dobby-700 disabled:opacity-50"
        >
          {saving ? "Guardando…" : "Guardar versión mínima"}
        </button>
      ) : null}
    </section>
  );
}
