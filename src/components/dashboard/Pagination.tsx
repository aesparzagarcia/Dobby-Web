"use client";

import { useState } from "react";

/** Números a mostrar: siempre la primera y la última, la actual con sus vecinas, y «…» en los huecos. */
export function pageItems(current: number, total: number): (number | "gap")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, "gap", total];
  if (current >= total - 3) return [1, "gap", total - 4, total - 3, total - 2, total - 1, total];
  return [1, "gap", current - 1, current, current + 1, "gap", total];
}

type Props = {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  /** Total de elementos y tamaño de página, para el texto «Mostrando X–Y de N». */
  totalItems?: number;
  pageSize?: number;
  itemLabel?: string;
};

const arrowClass =
  "w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:pointer-events-none";

export default function Pagination({ page, totalPages, onChange, totalItems, pageSize, itemLabel }: Props) {
  const [jump, setJump] = useState("");
  if (totalPages <= 1) return null;
  const current = Math.min(Math.max(1, page), totalPages);
  const go = (n: number) => onChange(Math.min(Math.max(1, n), totalPages));

  const from = totalItems != null && pageSize ? (current - 1) * pageSize + 1 : null;
  const to = totalItems != null && pageSize ? Math.min(current * pageSize, totalItems) : null;

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-8">
      <p className="text-sm text-gray-500">
        {from != null && to != null
          ? `Mostrando ${from}–${to} de ${totalItems!.toLocaleString("es-MX")}${itemLabel ? ` ${itemLabel}` : ""}`
          : `Página ${current} de ${totalPages}`}
      </p>
      <nav className="flex items-center gap-1" aria-label="Paginación">
        <button type="button" disabled={current <= 1} onClick={() => go(current - 1)} className={arrowClass} aria-label="Página anterior">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        {pageItems(current, totalPages).map((n, i) =>
          n === "gap" ? (
            <span key={`gap-${i}`} className="w-9 text-center text-gray-400 select-none">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              onClick={() => go(n)}
              aria-current={n === current ? "page" : undefined}
              className={`min-w-[36px] h-9 px-2 rounded-lg text-sm font-medium tabular-nums ${
                n === current ? "bg-dobby-600 text-white" : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              {n}
            </button>
          ),
        )}
        <button type="button" disabled={current >= totalPages} onClick={() => go(current + 1)} className={arrowClass} aria-label="Página siguiente">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </button>
        {totalPages > 7 && (
          <form
            className="flex items-center gap-1 ml-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(jump);
              if (Number.isInteger(n) && n >= 1) go(n);
              setJump("");
            }}
          >
            <label htmlFor="pagination-jump" className="text-sm text-gray-500 whitespace-nowrap">
              Ir a
            </label>
            <input
              id="pagination-jump"
              type="number"
              min={1}
              max={totalPages}
              value={jump}
              onChange={(e) => setJump(e.target.value)}
              placeholder={String(current)}
              className="w-16 h-9 px-2 rounded-lg border border-gray-200 text-sm tabular-nums"
            />
          </form>
        )}
      </nav>
    </div>
  );
}
