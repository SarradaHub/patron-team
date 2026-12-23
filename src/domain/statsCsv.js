/**
 * CSV para Excel pt-BR: UTF-8 com BOM, separador `;`, aspas só quando preciso.
 */

const BOM = '\uFEFF';
const SEPARATOR = ';';

function cell(value) {
  const text = value == null ? '' : String(value);
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @param {{ label: string, value: (row: object) => unknown }[]} columns
 * @param {object[]} rows
 */
export function buildStatsCsv(columns, rows) {
  const lines = [
    columns.map((col) => cell(col.label)).join(SEPARATOR),
    ...rows.map((row) => columns.map((col) => cell(col.value(row))).join(SEPARATOR)),
  ];
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

export function downloadCsv(filename, csv) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function csvFilename(prefix, date = new Date()) {
  return `${prefix}-${date.toISOString().slice(0, 10)}.csv`;
}
