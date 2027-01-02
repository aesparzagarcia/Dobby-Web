import { apiFetch, authHeaders } from "@/lib/api";

/**
 * Pide confirmación y suspende o reactiva a un cliente.
 * Devuelve la fecha de suspensión (null si quedó activo), o undefined si no hubo cambio.
 */
export async function confirmClientSuspension(
  id: string,
  name: string,
  suspend: boolean
): Promise<string | null | undefined> {
  const question = suspend
    ? `¿Suspender a ${name}? Se cerrará su sesión y no podrá entrar a Dobbi hasta que lo reactives.`
    : `¿Reactivar a ${name}? Podrá volver a iniciar sesión en Dobbi.`;
  if (!window.confirm(question)) return undefined;
  const fallback = "No se pudo cambiar el estado del cliente";
  try {
    const res = await apiFetch(`/api/clients/${encodeURIComponent(id)}/suspension`, {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify({ suspended: suspend }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error || fallback);
      return undefined;
    }
    return data.suspendedAt ?? null;
  } catch {
    alert(fallback);
    return undefined;
  }
}
