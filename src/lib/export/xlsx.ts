import * as XLSX from "xlsx";

type ExportCell = string | number | boolean | Date | null | undefined;
export type ExportRow = Record<string, ExportCell>;

/** Apply standard workbook formatting supported by SheetJS community build. */
export function formatWorksheet(
  ws: XLSX.WorkSheet,
  headers: string[],
  rows: ExportRow[],
) {
  // Column widths based on header + content length (capped).
  const widths = headers.map((header) => {
    let max = header.length;
    for (const row of rows) {
      const value = row[header];
      const len = value == null ? 0 : String(value).length;
      if (len > max) max = len;
    }
    const capped = Math.min(Math.max(max + 2, 12), 42);
    return { wch: capped };
  });
  ws["!cols"] = widths;
  ws["!freeze"] = { xSplit: 0, ySplit: 1, topLeftCell: "A2", activePane: "bottomLeft", state: "frozen" } as unknown as XLSX.WorkSheet["!freeze"];
  // SheetJS community uses !autofilter.ref
  const lastCol = XLSX.utils.encode_col(Math.max(headers.length - 1, 0));
  const lastRow = Math.max(rows.length + 1, 1);
  (ws as XLSX.WorkSheet & { "!autofilter"?: { ref: string } })["!autofilter"] = {
    ref: `A1:${lastCol}${lastRow}`,
  };
}

export type ExportSheet = {
  name: string;
  rows: ExportRow[];
  headers: string[];
};

function toSafeRows(rows: ExportRow[], headers: string[]) {
  return rows.map((row) => {
    const out: ExportRow = {};
    for (const header of headers) {
      const v = row[header];
      out[header] = v == null ? "" : v;
    }
    return out;
  });
}

/** Download a workbook containing multiple formatted sheets. */
export function downloadXlsxWorkbook(sheets: ExportSheet[], filename: string) {
  const wb = XLSX.utils.book_new();
  let rowCount = 0;
  for (const sheet of sheets) {
    const safeRows = toSafeRows(sheet.rows, sheet.headers);
    const ws = XLSX.utils.json_to_sheet(safeRows, { header: sheet.headers });
    formatWorksheet(ws, sheet.headers, safeRows);
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
    rowCount += safeRows.length;
  }
  const outName = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, outName);
  return { filename: outName, rowCount };
}

export function downloadXlsx(
  rows: ExportRow[],
  headers: string[],
  filename: string,
  sheetName = "Export",
) {
  return downloadXlsxWorkbook([{ name: sheetName, rows, headers }], filename);
}
