"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import readXlsxFile from "read-excel-file";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import { parseSheet, type ParsedSheet } from "./parseSheet";
import {
  MARGIN_MM,
  MIN_FONT_PX,
  PAPER_MM,
  PX_PER_MM,
  contentSizeMm,
  layoutPages,
  type LayoutResult,
  type Orientation,
} from "./layout";

// Inventory sheet -> PDF whose table always fits the page WIDTH (font shrinks;
// cells wrap only as a last resort). Rows that do not fit vertically go to the
// next page with the header repeated. The PDF is made in the browser: each page
// is rendered to an image (so Thai text is shaped by the browser) and saved.

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function buildHtml(sheet: ParsedSheet, orientation: Orientation): string {
  const paper = PAPER_MM[orientation];
  const content = contentSizeMm(orientation);
  const cols = sheet.header.length;
  const titleRows = sheet.titles
    .map((t) => `<tr><td class="title" colspan="${cols}">${esc(t)}</td></tr>`)
    .join("");
  const head = sheet.header.map((h) => `<th>${esc(h)}</th>`).join("");
  const body = sheet.rows
    .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
    .join("");

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; background: transparent; }
  body { font-family: Sarabun, "TH Sarabun New", Tahoma, "Leelawadee UI", sans-serif; color: #000; padding: 4mm 0; }
  #sheet { font-size: 12px; }
  #measure { width: ${content.w}mm; }
  table { width: 100%; border-collapse: collapse; table-layout: auto; background: #fff; }
  td, th { border: 1px solid #555; padding: 0.25em 0.5em; text-align: center;
           vertical-align: middle; white-space: nowrap; line-height: 1.25; }
  th { font-weight: 700; }
  td.title { font-weight: 700; padding: 0.35em 0.5em; }
  #sheet.wrap td, #sheet.wrap th { white-space: normal; overflow-wrap: anywhere; }
  tr.bar-top td { background: #ffc000; height: 1.2em; padding: 0; }
  tr.bar-bottom td { background: #4d4d4d; height: 1.2em; padding: 0; }
  .paper { width: ${paper.w}mm; height: ${paper.h}mm; padding: ${MARGIN_MM}mm; margin: 0 auto 6mm;
           background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.35); }
  .page { width: ${content.w}mm; background: #fff; }
</style></head>
<body><div id="sheet">
<div id="measure"><table id="main">
<thead>${titleRows}<tr>${head}</tr></thead>
<tbody><tr class="bar-top"><td colspan="${cols}"></td></tr>${body}<tr class="bar-bottom"><td colspan="${cols}"></td></tr></tbody>
</table></div>
<div id="pages"></div>
</div></body></html>`;
}

export default function InventoryPdf() {
  const [fileName, setFileName] = useState("");
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [error, setError] = useState("");
  const [orientation, setOrientation] = useState<Orientation>("landscape");
  const [maxFont, setMaxFont] = useState(12);
  const [layout, setLayout] = useState<LayoutResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const baseName = fileName.replace(/\.xlsx$/i, "") || "Inventory";

  const loadFile = (file: File) => {
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setError("รองรับเฉพาะไฟล์ .xlsx");
      return;
    }
    setError("");
    setLayout(null);
    readXlsxFile(file)
      .then((rows) => {
        const parsed = parseSheet(rows as unknown[][]);
        if (parsed.header.length === 0 || parsed.rows.length === 0) {
          setError("ไม่พบหัวตาราง/ข้อมูลในไฟล์นี้");
          setSheet(null);
          return;
        }
        setFileName(file.name);
        setSheet(parsed);
      })
      .catch((err) => setError(`อ่านไฟล์ไม่ได้: ${err instanceof Error ? err.message : err}`));
  };

  const html = useMemo(() => (sheet ? buildHtml(sheet, orientation) : ""), [sheet, orientation]);

  const relayout = useCallback(async () => {
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc || !doc.getElementById("main")) return;
    try {
      await doc.fonts.ready;
    } catch {
      /* measure with whatever font is loaded */
    }
    const res = layoutPages(doc, maxFont, contentSizeMm(orientation).h * PX_PER_MM);
    setLayout(res);
    frame.style.height = `${doc.documentElement.scrollHeight + 8}px`;
  }, [maxFont, orientation]);

  // Re-run when the font limit changes (the frame itself does not reload).
  useEffect(() => {
    if (sheet) void relayout();
  }, [relayout, sheet]);

  const downloadPdf = async () => {
    const doc = frameRef.current?.contentDocument;
    if (!doc) return;
    const pages = Array.from(doc.querySelectorAll<HTMLElement>(".page"));
    if (pages.length === 0) return;
    setBusy(true);
    setError("");
    try {
      const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
        import("jspdf"),
        import("html2canvas-pro"),
      ]);
      const content = contentSizeMm(orientation);
      const pdf = new jsPDF({ orientation, unit: "mm", format: "a4", compress: true });
      for (let i = 0; i < pages.length; i++) {
        const canvas = await html2canvas(pages[i], {
          scale: 3,
          backgroundColor: "#ffffff",
          logging: false,
        });
        if (i > 0) pdf.addPage("a4", orientation);
        const h = (canvas.height / canvas.width) * content.w;
        pdf.addImage(canvas, "PNG", MARGIN_MM, MARGIN_MM, content.w, h, undefined, "FAST");
      }
      pdf.save(`${baseName}.pdf`);
    } catch (err) {
      setError(`สร้าง PDF ไม่สำเร็จ: ${err instanceof Error ? err.message : err}`);
    } finally {
      setBusy(false);
    }
  };

  const paper = PAPER_MM[orientation];

  return (
    <Box>
      <Typography variant="h6" gutterBottom sx={{ fontWeight: 700 }}>
        Inventory → PDF
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        เลือกไฟล์ Inventory .xlsx → ตารางย่อให้กว้างพอดีหน้าอัตโนมัติ (ยาวเกินขึ้นหน้าใหม่, หัวตารางซ้ำทุกหน้า) →
        กด Download PDF
      </Typography>

      <Box
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = Array.from(e.dataTransfer.files).find((x) =>
            x.name.toLowerCase().endsWith(".xlsx"),
          );
          if (f) loadFile(f);
          else setError("รองรับเฉพาะไฟล์ .xlsx");
        }}
        onClick={() => inputRef.current?.click()}
        sx={{
          border: "2px dashed",
          borderColor: dragging ? "primary.main" : "divider",
          borderRadius: 2,
          p: 3,
          textAlign: "center",
          cursor: "pointer",
          bgcolor: dragging ? "action.hover" : "background.default",
          mb: 2,
        }}
      >
        <CloudUploadIcon sx={{ fontSize: 36, color: "primary.light" }} />
        <Typography variant="body2" color="text.secondary">
          {fileName ? fileName : "ลากไฟล์ .xlsx มาวาง หรือคลิกเพื่อเลือก"}
        </Typography>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) loadFile(f);
            e.target.value = "";
          }}
        />
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {sheet && (
        <>
          <Stack direction="row" sx={{ gap: 2, alignItems: "center", flexWrap: "wrap", mb: 2 }}>
            <TextField
              select
              size="small"
              label="แนวกระดาษ (A4)"
              value={orientation}
              onChange={(e) => setOrientation(e.target.value as Orientation)}
              sx={{ width: 170 }}
            >
              <MenuItem value="landscape">แนวนอน</MenuItem>
              <MenuItem value="portrait">แนวตั้ง</MenuItem>
            </TextField>
            <TextField
              select
              size="small"
              label="ขนาดตัวอักษรสูงสุด"
              value={maxFont}
              onChange={(e) => setMaxFont(Number(e.target.value))}
              sx={{ width: 170 }}
            >
              {[9, 10, 11, 12, 13, 14, 16].map((s) => (
                <MenuItem key={s} value={s}>
                  {s}px
                </MenuItem>
              ))}
            </TextField>
            <Button
              variant="contained"
              disabled={busy || !layout}
              startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <PictureAsPdfIcon />}
              onClick={downloadPdf}
            >
              {busy ? "กำลังสร้าง PDF..." : `Download PDF (${baseName}.pdf)`}
            </Button>
            <Typography variant="body2" color="text.secondary">
              {sheet.rows.length} แถว · {sheet.header.length} คอลัมน์
              {layout && ` · ตัวอักษร ${layout.fontPx}px · ${layout.pages} หน้า`}
            </Typography>
          </Stack>
          {layout?.wrapped && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              ย่อถึง {MIN_FONT_PX}px แล้วยังกว้างเกิน — ข้อความยาวจะถูกตัดขึ้นบรรทัดใหม่ในช่อง (ตารางยังพอดีหน้า)
            </Alert>
          )}
          <Typography variant="caption" color="text.secondary">
            ตัวอย่างหน้า PDF (A4 {orientation === "landscape" ? "แนวนอน" : "แนวตั้ง"} {paper.w}×{paper.h} mm)
          </Typography>
          <Box sx={{ overflowX: "auto", bgcolor: "grey.300", borderRadius: 1, mt: 0.5 }}>
            <Box
              component="iframe"
              ref={frameRef}
              title="inventory-preview"
              srcDoc={html}
              onLoad={() => void relayout()}
              sx={{
                display: "block",
                mx: "auto",
                width: `${paper.w + 10}mm`,
                minHeight: `${paper.h}mm`,
                border: 0,
              }}
            />
          </Box>
        </>
      )}
    </Box>
  );
}
