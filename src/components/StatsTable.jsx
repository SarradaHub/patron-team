import React, { useMemo, useState } from 'react';

function compare(column, a, b) {
  const va = column.value(a);
  const vb = column.value(b);
  if (column.text) return String(va || '').localeCompare(String(vb || ''), 'pt-BR');
  return (Number(va) || 0) - (Number(vb) || 0);
}

/**
 * Tabela ordenável; abaixo de 768px cada linha vira card com todas as métricas (data-label).
 * `columns[].text` ordena como texto; `columns[].sortable === false` desliga o clique.
 */
export default function StatsTable({ columns, rows, rowKey, initialSort, rowClassName, caption }) {
  const [sortBy, setSortBy] = useState(initialSort.key);
  const [sortDir, setSortDir] = useState(initialSort.dir);
  const byKey = Object.fromEntries(columns.map((col) => [col.key, col]));

  const sorted = useMemo(() => {
    const column = byKey[sortBy];
    if (!column) return rows;
    const sign = sortDir === 'asc' ? 1 : -1;
    return [...rows].sort(
      (a, b) =>
        sign * compare(column, a, b) ||
        String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sortBy, sortDir, columns]);

  const handleSort = (column) => {
    if (sortBy === column.key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortBy(column.key);
    setSortDir(column.text ? 'asc' : 'desc');
  };

  const ariaSort = (key) => {
    if (sortBy !== key) return 'none';
    return sortDir === 'asc' ? 'ascending' : 'descending';
  };

  const sortable = columns.filter((col) => col.sortable !== false);

  return (
    <>
      <label className="stats-sort">
        Ordenar por
        <select
          aria-label="Ordenar por"
          value={`${sortBy}:${sortDir}`}
          onChange={(e) => {
            const [key, dir] = e.target.value.split(':');
            setSortBy(key);
            setSortDir(dir);
          }}
        >
          {sortable.map((col) =>
            col.text ? (
              <React.Fragment key={col.key}>
                <option value={`${col.key}:asc`}>{col.label} (A–Z)</option>
                <option value={`${col.key}:desc`}>{col.label} (Z–A)</option>
              </React.Fragment>
            ) : (
              <React.Fragment key={col.key}>
                <option value={`${col.key}:desc`}>{col.label} (maior primeiro)</option>
                <option value={`${col.key}:asc`}>{col.label} (menor primeiro)</option>
              </React.Fragment>
            )
          )}
        </select>
      </label>
      <div className="stats-table-wrapper">
        <table className="stats-table stats-table-cards">
          {caption ? <caption className="visually-hidden">{caption}</caption> : null}
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`${col.text ? 'stats-th-name' : 'stats-th-stat'}${
                    col.sortable === false ? '' : ' sortable'
                  }`}
                  aria-sort={col.sortable === false ? undefined : ariaSort(col.key)}
                >
                  {col.sortable === false ? (
                    col.label
                  ) : (
                    <button type="button" className="th-sort-btn" onClick={() => handleSort(col)}>
                      {col.label}
                      <span
                        className={`sort-mark sort-mark--${sortBy === col.key ? sortDir : 'none'}`}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={rowKey(row)} className={rowClassName?.(row)}>
                {columns.map((col) =>
                  col.primary ? (
                    <td key={col.key} className="stats-name">
                      {col.render ? col.render(row) : col.value(row)}
                    </td>
                  ) : (
                    <td
                      key={col.key}
                      className={`stats-value${col.emphasis ? ' stats-total' : ''}`}
                      data-label={col.label}
                    >
                      {col.render ? col.render(row) : col.value(row)}
                    </td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
