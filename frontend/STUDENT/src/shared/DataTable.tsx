// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import { useId, useMemo, useState, type ReactNode } from "react";
import { VsIcon } from "./icons";
import { EmptyState, ErrorState, LoadingState } from "./components";
import { useSharedText } from "./text";

export interface Column<T> {
  key: string;
  header: string;
  /** cell content; defaults to the plain value */
  render?: (row: T) => ReactNode;
  /** plain text for search, sorting and CSV; defaults to String(row[key]) */
  text?: (row: T) => string;
  sortable?: boolean;
  /** right-align (numbers, amounts) */
  numeric?: boolean;
}

function plain<T>(col: Column<T>, row: T): string {
  if (col.text) return col.text(row);
  const v = (row as Record<string, unknown>)[col.key];
  return v === null || v === undefined ? "" : String(v);
}

function csvCell(s: string): string {
  // Quote every cell; neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * A table with search, sorting, pagination and CSV export, over rows already
 * loaded. Filters (selects etc.) are passed in by the screen and rendered above
 * the table. On phones each row becomes a stacked card (labels from headers),
 * so the page never scrolls sideways.
 */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  errorReference,
  empty,
  filters,
  searchable = true,
  pageSize = 10,
  exportName,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[] | null;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  errorReference?: string | null;
  empty?: ReactNode;
  filters?: ReactNode;
  searchable?: boolean;
  pageSize?: number;
  /** file name without extension; no export button when omitted */
  exportName?: string;
}) {
  const { st } = useSharedText();
  const ids = useId();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const all = rows ?? [];
    const q = query.trim().toLowerCase();
    const hit = q ? all.filter((r) => columns.some((c) => plain(c, r).toLowerCase().includes(q))) : all;
    if (!sort) return hit;
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return hit;
    return [...hit].sort((a, b) => {
      const x = plain(col, a);
      const y = plain(col, b);
      const nx = Number(x);
      const ny = Number(y);
      const cmp = col.numeric && !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
      return cmp * sort.dir;
    });
  }, [rows, query, sort, columns]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * pageSize, current * pageSize + pageSize);

  const exportCsv = () => {
    const lines = [columns.map((c) => csvCell(c.header)).join(","), ...filtered.map((r) => columns.map((c) => csvCell(plain(c, r))).join(","))];
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportName}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const toolbar = (searchable || exportName || filters) && (
    <div className="vs-table-toolbar">
      {filters && (
        <div className="vs-table-filters" role="group" aria-label={st("table.filters")}>
          {filters}
        </div>
      )}
      {searchable && (
        <div className="vs-field vs-table-search">
          <label htmlFor={`${ids}-q`}>{st("table.search")}</label>
          <span className="vs-input-icon">
            <VsIcon name="search" size={18} />
            <input
              id={`${ids}-q`}
              type="search"
              value={query}
              placeholder={st("table.searchPlaceholder")}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
          </span>
        </div>
      )}
      {exportName && (
        <button type="button" className="vs-btn vs-btn-secondary" onClick={exportCsv} disabled={!filtered.length}>
          <VsIcon name="download" size={18} />
          {st("table.export")}
        </button>
      )}
    </div>
  );

  let body: ReactNode;
  if (loading) body = <LoadingState />;
  else if (error) body = <ErrorState onRetry={onRetry} reference={errorReference} />;
  else if (!filtered.length) body = empty ?? <EmptyState title={st("table.empty")} />;
  else
    body = (
      <>
        <table className="vs-table">
          <caption className="vs-sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => {
                const dir = sort?.key === c.key ? sort.dir : 0;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={c.numeric ? "is-num" : undefined}
                    aria-sort={dir === 1 ? "ascending" : dir === -1 ? "descending" : undefined}
                  >
                    {c.sortable ? (
                      <button
                        type="button"
                        className="vs-sort"
                        onClick={() => setSort(dir === 1 ? { key: c.key, dir: -1 } : { key: c.key, dir: 1 })}
                      >
                        {c.header}
                        <VsIcon name="chevronDown" size={14} className={dir === -1 ? "is-desc" : dir === 1 ? "is-asc" : "is-none"} />
                        <span className="vs-sr-only">
                          {dir === 1 ? st("table.sortedAsc") : dir === -1 ? st("table.sortedDesc") : st("table.sortBy", { column: c.header })}
                        </span>
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={rowKey(r)}>
                {columns.map((c) => (
                  <td key={c.key} data-label={c.header} className={c.numeric ? "is-num" : undefined}>
                    {c.render ? c.render(r) : plain(c, r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="vs-table-footer">
          <p aria-live="polite">
            {st("table.showing", {
              from: current * pageSize + 1,
              to: current * pageSize + shown.length,
              total: filtered.length,
            })}
          </p>
          {pages > 1 && (
            <nav className="vs-pager" aria-label={st("table.pagination")}>
              <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" onClick={() => setPage(current - 1)} disabled={current === 0}>
                <VsIcon name="chevronLeft" size={16} />
                {st("table.prev")}
              </button>
              <span>{st("table.page", { n: current + 1, total: pages })}</span>
              <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" onClick={() => setPage(current + 1)} disabled={current >= pages - 1}>
                {st("table.next")}
                <VsIcon name="chevronRight" size={16} />
              </button>
            </nav>
          )}
        </div>
      </>
    );

  return (
    <div className="vs-datatable">
      {toolbar}
      {body}
    </div>
  );
}
