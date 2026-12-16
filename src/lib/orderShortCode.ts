/** Número corto del pedido: hash de 5 dígitos del id (no es un folio guardado). */
export function orderShortCode(id: string): string {
  let n = 0;
  for (let i = 0; i < id.length; i++) n = (n * 33 + id.charCodeAt(i)) >>> 0;
  return String(10000 + (n % 90000));
}
