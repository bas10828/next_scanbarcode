// Turns the rows of an inventory sheet into title lines, column headers and data rows.
// Layout expected (as in the inventory template):
//   title rows (e.g. "INVENTORY", customer name) -> header row (NO., Device Type, ...) -> data rows

export type ParsedSheet = {
  titles: string[];
  header: string[];
  rows: string[][];
};

const HEADER_RE = /device\s*type|serial|serail|mac\s*address|ip\s*address|device\s*name/i;

export function cellText(c: unknown): string {
  if (c === null || c === undefined || c === false) return "";
  if (c instanceof Date) {
    return c.toLocaleDateString("en-GB");
  }
  return String(c).trim();
}

export function parseSheet(raw: unknown[][]): ParsedSheet {
  const rows = raw.map((r) => r.map(cellText));
  const filled = (r: string[]) => r.filter((c) => c !== "").length;

  // Header row: first row with several values where at least two look like inventory headers.
  let headerIdx = rows.findIndex(
    (r) => filled(r) >= 3 && r.filter((c) => HEADER_RE.test(c)).length >= 2,
  );
  if (headerIdx < 0) {
    // Fallback: the fullest row among the first 10.
    headerIdx = 0;
    rows.slice(0, 10).forEach((r, i) => {
      if (filled(r) > filled(rows[headerIdx] ?? [])) headerIdx = i;
    });
  }
  const headerRow = rows[headerIdx] ?? [];
  let lastCol = headerRow.length - 1;
  while (lastCol > 0 && headerRow[lastCol] === "") lastCol--;

  const titles = rows
    .slice(0, headerIdx)
    .map((r) => r.filter((c) => c !== "").join(" "))
    .filter((t) => t !== "");

  const header = headerRow.slice(0, lastCol + 1);
  const data = rows
    .slice(headerIdx + 1)
    .map((r) => {
      const cells = r.slice(0, lastCol + 1);
      while (cells.length < header.length) cells.push("");
      return cells;
    })
    .filter((r) => filled(r) > 0);

  return { titles, header, rows: data };
}
