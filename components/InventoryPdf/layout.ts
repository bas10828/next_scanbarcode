// Page layout for the inventory PDF, run against the document built by buildHtml().
//  1. shrink the font until the full table (#main) fits the printable width;
//     still too wide at the minimum size -> let cells wrap
//  2. split the body rows into pages by measured height, copying the header and
//     the fitted column widths to every page (.page elements inside #pages)

export type Orientation = "landscape" | "portrait";

export const PAPER_MM: Record<Orientation, { w: number; h: number }> = {
  landscape: { w: 297, h: 210 },
  portrait: { w: 210, h: 297 },
};
export const MARGIN_MM = 8;
export const MIN_FONT_PX = 6;
export const PX_PER_MM = 96 / 25.4;

/** Printable area, with 1mm spare on each axis for rounding. */
export function contentSizeMm(o: Orientation) {
  return { w: PAPER_MM[o].w - MARGIN_MM * 2 - 1, h: PAPER_MM[o].h - MARGIN_MM * 2 - 1 };
}

export type LayoutResult = { fontPx: number; wrapped: boolean; pages: number };

export function layoutPages(doc: Document, maxFontPx: number, contentHeightPx: number): LayoutResult | null {
  const sheet = doc.getElementById("sheet");
  const measure = doc.getElementById("measure");
  const table = doc.getElementById("main") as HTMLTableElement | null;
  const pagesEl = doc.getElementById("pages");
  if (!sheet || !measure || !table || !pagesEl || !table.tHead || !table.tBodies[0]) return null;

  // Reset a previous run.
  pagesEl.replaceChildren();
  measure.style.display = "";
  sheet.classList.remove("wrap");

  // 1. fit width
  const avail = measure.clientWidth;
  let size = maxFontPx;
  sheet.style.fontSize = `${size}px`;
  while (table.offsetWidth > avail + 0.5 && size > MIN_FONT_PX) {
    size = Math.max(MIN_FONT_PX, size - 0.25);
    sheet.style.fontSize = `${size}px`;
  }
  const wrapped = table.offsetWidth > avail + 0.5;
  if (wrapped) sheet.classList.add("wrap");

  // 2. measure
  const head = table.tHead;
  const colRow = head.rows[head.rows.length - 1];
  const colWidths = Array.from(colRow.cells).map((c) => c.getBoundingClientRect().width);
  const headH = head.getBoundingClientRect().height;
  const rows = Array.from(table.tBodies[0].rows);
  const heights = rows.map((r) => r.getBoundingClientRect().height);

  // 3. split rows into pages
  const room = contentHeightPx - headH;
  const pages: number[][] = [[]];
  let used = 0;
  rows.forEach((_, i) => {
    const page = pages[pages.length - 1];
    if (used + heights[i] > room && page.length > 0) {
      pages.push([i]);
      used = heights[i];
    } else {
      page.push(i);
      used += heights[i];
    }
  });
  // Never leave the closing bar alone on a page: take the last data row with it.
  const last = pages[pages.length - 1];
  if (pages.length > 1 && last.length === 1) {
    const prev = pages[pages.length - 2];
    if (prev.length > 1) last.unshift(prev.pop() as number);
  }

  // 4. build one table per page with fixed column widths
  for (const idx of pages) {
    const page = doc.createElement("div");
    page.className = "page";
    const t = doc.createElement("table");
    t.style.tableLayout = "fixed";
    t.style.width = `${colWidths.reduce((a, b) => a + b, 0)}px`;
    const cg = doc.createElement("colgroup");
    for (const w of colWidths) {
      const col = doc.createElement("col");
      col.style.width = `${w}px`;
      cg.appendChild(col);
    }
    t.appendChild(cg);
    t.appendChild(head.cloneNode(true));
    const tb = doc.createElement("tbody");
    for (const i of idx) tb.appendChild(rows[i].cloneNode(true));
    t.appendChild(tb);
    page.appendChild(t);
    const paper = doc.createElement("div");
    paper.className = "paper";
    paper.appendChild(page);
    pagesEl.appendChild(paper);
  }
  measure.style.display = "none";
  return { fontPx: size, wrapped, pages: pages.length };
}
