// Word (.docx) generation — mirrors the layout of the original desktop system
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun,
  WidthType, ShadingType, AlignmentType, VerticalAlign, BorderStyle,
} from "https://cdn.jsdelivr.net/npm/docx@8.5.0/+esm";
import { fmtMoney, isZh } from "./util.js";

const CM = 567; // twips per cm
const FONT = { ascii: "Calibri", hAnsi: "Calibri", eastAsia: "Microsoft JhengHei", cs: "Calibri" };
const CONTENT_W = 16.6; // A4 width (21cm) minus 2.2cm margins each side
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const GRID = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const GRID_BORDERS = { top: GRID, bottom: GRID, left: GRID, right: GRID, insideHorizontal: GRID, insideVertical: GRID };

const A = { L: AlignmentType.LEFT, C: AlignmentType.CENTER, R: AlignmentType.RIGHT };

function runs(text, { bold = false, size = 9, color = "1A1A1A" } = {}) {
  const lines = String(text ?? "").split(/\r?\n/);
  return lines.map((t, i) => new TextRun({ text: t, bold, size: size * 2, color, font: FONT, break: i ? 1 : 0 }));
}

function para(text, opts = {}) {
  const { align = A.L, sb = 0, sa = 6 } = opts;
  return new Paragraph({ alignment: align, spacing: { before: sb * 20, after: sa * 20 }, children: runs(text, opts) });
}

function spacer(after = 6) {
  return new Paragraph({ spacing: { after: after * 20 }, children: [] });
}

function cell(text, { w, align = A.L, bold = false, color = "1A1A1A", bg, size = 9, span, extra = [], borders } = {}) {
  return new TableCell({
    width: w ? { size: Math.round(w * CM), type: WidthType.DXA } : undefined,
    columnSpan: span,
    shading: bg ? { type: ShadingType.CLEAR, color: "auto", fill: bg } : undefined,
    verticalAlign: VerticalAlign.CENTER,
    borders,
    children: [
      new Paragraph({ alignment: align, spacing: { before: 20, after: 20 }, children: runs(text, { bold, size, color }) }),
      ...extra,
    ],
  });
}

function table(rows, widths, borders = GRID_BORDERS) {
  return new Table({
    width: { size: Math.round(widths.reduce((a, b) => a + b, 0) * CM), type: WidthType.DXA },
    columnWidths: widths.map((w) => Math.round(w * CM)),
    borders,
    rows,
  });
}

function scale(widths) {
  const sum = widths.reduce((a, b) => a + b, 0);
  return widths.map((w) => (w * CONTENT_W) / sum);
}

async function loadImage(src) {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const blobUrl = URL.createObjectURL(new Blob([buf]));
    const dims = await new Promise((ok) => {
      const im = new Image();
      im.onload = () => ok({ w: im.naturalWidth, h: im.naturalHeight });
      im.onerror = () => ok(null);
      im.src = blobUrl;
    });
    URL.revokeObjectURL(blobUrl);
    return dims ? { buf, ...dims } : null;
  } catch { return null; }
}

async function letterhead(settings, title) {
  const logo = await loadImage(settings.logo || "assets/logo.png");
  const leftChildren = [];
  if (logo) {
    const width = 113; // ≈ 3cm at 96dpi
    leftChildren.push(new Paragraph({ children: [new ImageRun({ data: logo.buf, transformation: { width, height: Math.round((width * logo.h) / logo.w) } })] }));
  } else {
    leftChildren.push(new Paragraph({ children: runs(settings.company_name || "SiSHUB Inc.", { bold: true, size: 22, color: "1F4E79" }) }));
  }

  const info = [];
  if (settings.company_name) info.push([settings.company_name, true, 12, "1F4E79"]);
  if (settings.company_tagline) info.push([settings.company_tagline, false, 9, "555555"]);
  for (const [k, pre] of [["company_address", ""], ["company_phone", "Tel: "], ["company_email", ""], ["company_website", ""]]) {
    const v = (settings[k] || "").trim();
    if (v) info.push([pre + v, false, 9, "374151"]);
  }
  const rightChildren = info.map(([t, b, s, c]) =>
    new Paragraph({ alignment: A.R, spacing: { after: 20 }, children: runs(t, { bold: b, size: s, color: c }) }));

  const w = scale([5.5, 12.0]);
  const head = table([
    new TableRow({ children: [
      new TableCell({ width: { size: Math.round(w[0] * CM), type: WidthType.DXA }, borders: NO_BORDERS, verticalAlign: VerticalAlign.CENTER, children: leftChildren }),
      new TableCell({ width: { size: Math.round(w[1] * CM), type: WidthType.DXA }, borders: NO_BORDERS, verticalAlign: VerticalAlign.CENTER, children: rightChildren.length ? rightChildren : [new Paragraph("")] }),
    ] }),
  ], w, NO_BORDERS);

  const titleBar = table([
    new TableRow({ children: [new TableCell({
      width: { size: Math.round(CONTENT_W * CM), type: WidthType.DXA },
      shading: { type: ShadingType.CLEAR, color: "auto", fill: "1F4E79" },
      verticalAlign: VerticalAlign.CENTER,
      children: [new Paragraph({ alignment: A.C, spacing: { before: 80, after: 80 }, children: runs(title, { bold: true, size: 15, color: "FFFFFF" }) })],
    })] }),
  ], [CONTENT_W]);

  return [head, spacer(3), titleBar, spacer(6)];
}

function metaTable(fields) {
  const w = scale([4.5, 13.0]);
  return table(fields.map(([lb, vl], i) => new TableRow({ children: [
    cell(lb, { w: w[0], bold: true, color: "1F4E79", bg: i % 2 === 0 ? "D6E4F0" : "EBF3FB" }),
    cell(vl, { w: w[1], color: "1A1A1A", bg: i % 2 ? "EBF3FB" : "FFFFFF" }),
  ] })), w);
}

function termsTable(terms) {
  const w = scale([4.5, 13.0]);
  return table(terms.map(([lb, vl], i) => new TableRow({ children: [
    cell(lb, { w: w[0], bold: true, color: "1F4E79", bg: i % 2 === 0 ? "D6E4F0" : "EBF3FB" }),
    cell(vl, { w: w[1], color: "1A1A1A", bg: "FFFFFF" }),
  ] })), w);
}

function headerRow(headers, widths, fobCol) {
  return new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, {
    w: widths[i], align: A.C, bold: true, color: "FFFFFF", bg: "1F4E79",
    extra: i === fobCol ? [new Paragraph({ alignment: A.C, spacing: { after: 20 }, children: runs("FOB Shenzhen", { size: 7, color: "BDD7EE" }) })] : [],
  })) });
}

function totalRow(label, value, widths) {
  const spanW = widths.slice(0, 5).reduce((a, b) => a + b, 0);
  return new TableRow({ children: [
    cell(label, { w: spanW, span: 5, align: A.R, bold: true, color: "FFFFFF", bg: "2E75B6", size: 10 }),
    cell(value, { w: widths[5], align: A.R, bold: true, color: "92400E", bg: "FFF2CC", size: 10 }),
    cell("", { w: widths[6], bg: "FFFFFF" }),
  ] });
}

export function fmtDocDate(d, zh) {
  const dt = new Date(d);
  if (zh) return `${dt.getFullYear()}年${String(dt.getMonth() + 1).padStart(2, "0")}月${String(dt.getDate()).padStart(2, "0")}日`;
  return dt.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "2-digit" });
}

export const DEFAULT_TERMS = {
  Q: {
    en: { payment: "T/T In advance", lead_time: "4–6 weeks upon PO confirmation", validity: "30 days from date of issue",
      warranty: "12 months for rediShow receiver, 24 months for rediPod from delivery", notes: "Prices exclude freight, insurance and taxes." },
    zh: { payment: "預先電匯", lead_time: "訂單確認後 4–6 週", validity: "報價日起 30 天內有效",
      warranty: "rediShow 接收器 12 個月，rediPod 自交貨起 24 個月", notes: "以上報價不含運費、保險及稅費。" },
  },
  PO: {
    en: { payment: "Open Account Pay next week", lead_time: "2 weeks", validity: "30 days from date of issue",
      warranty: "2 years from delivery", notes: "Price exclude freight, insurance and taxes." },
    zh: { payment: "下週付款（記帳）", lead_time: "2 週", validity: "報價日起 30 天內有效",
      warranty: "自交貨日起 2 年", notes: "以上報價不含運費、保險及稅費。" },
  },
};

const TERM_LABELS = {
  en: { payment: "Payment Terms", lead_time: "Lead Time", validity: "Validity", warranty: "Warranty", notes: "Notes" },
  zh: { payment: "付款條件", lead_time: "交貨期", validity: "報價有效期", warranty: "保固", notes: "備注" },
};

function termRows(type, zh, terms) {
  const lang = zh ? "zh" : "en";
  const t = { ...DEFAULT_TERMS[type][lang], ...(terms || {}) };
  return ["payment", "lead_time", "validity", "warranty", "notes"].map((k) => [TERM_LABELS[lang][k], t[k] || ""]);
}

/** doc: { doc_no, currency, created_at, meta, items } */
export async function buildQuotation(doc, settings) {
  const cur = doc.currency, zh = isZh(cur), m = doc.meta || {};
  const L = zh
    ? { title: "報價單", no: "報價單號", date: "日期", customer: "客戶名稱", contact: "聯絡人", rep: "業務",
        h: ["項次", "型號", "產品說明", `單價 (${cur})`, "數量", `小計 (${cur})`, "備註"], total: "合計", terms: "交易條款",
        thanks: "感謝您的惠顧，如有任何問題請隨時聯繫我們。" }
    : { title: "QUOTATION", no: "Quote No.", date: "Date", customer: "Customer", contact: "Contact Person", rep: "Sales Representative",
        h: ["No.", "Model", "Description", `Unit Price (${cur})`, "Qty", `Subtotal (${cur})`, "Remarks"], total: "TOTAL",
        terms: "Terms & Conditions", thanks: "Thank you for your business. Please don't hesitate to contact us." };
  const blank = "___________________________";
  const date = fmtDocDate(doc.created_at, zh);

  const widths = scale([0.9, 2.0, 6.5, 2.2, 0.9, 2.2, 2.1]);
  let total = 0;
  const rows = [headerRow(L.h, widths, 3)];
  doc.items.forEach((it, i) => {
    const sub = it.price * it.qty; total += sub;
    const bg = i % 2 ? "EBF3FB" : "FFFFFF";
    rows.push(new TableRow({ children: [
      cell(String(i + 1).padStart(2, "0"), { w: widths[0], align: A.C, color: "555555", bg }),
      cell(it.model, { w: widths[1], align: A.C, bold: true, color: "0C4A6E", bg }),
      cell(it.desc, { w: widths[2], color: "374151", bg }),
      cell(fmtMoney(it.price, cur), { w: widths[3], align: A.R, bg }),
      cell(String(it.qty), { w: widths[4], align: A.C, bg }),
      cell(fmtMoney(sub, cur), { w: widths[5], align: A.R, bold: true, color: "92400E", bg }),
      cell(it.remarks || "", { w: widths[6], color: "374151", bg }),
    ] }));
  });
  rows.push(totalRow(L.total, fmtMoney(total, cur), widths));

  const signer = settings.signer || "";
  const children = [
    ...(await letterhead(settings, L.title)),
    metaTable([[L.no, doc.doc_no], [L.date, date], [L.customer, m.customer || blank], [L.contact, m.contact || blank], [L.rep, m.sales_rep || blank]]),
    spacer(6),
    table(rows, widths),
    spacer(6),
    para(L.terms, { bold: true, size: 11, color: "1F4E79", sa: 4 }),
    termsTable(termRows("Q", zh, m.terms)),
    spacer(12),
    para(zh ? `授權簽名：${signer}    日期：${date}` : `Authorized Signature: ${signer}    Date: ${date}`, { size: 10, sb: 4 }),
    para(L.thanks, { size: 9, color: "888888", align: A.C }),
  ];
  return pack(children);
}

export async function buildPurchaseOrder(doc, settings) {
  const cur = doc.currency, zh = isZh(cur), m = doc.meta || {};
  const L = zh
    ? { title: "採購單", no: "採購單號", date: "日期", supplier: "供應商", req: "需求日期", pay: "付款條件", del: "交貨條件",
        h: ["項次", "型號", "產品說明", "Price (RMB)", "數量", "小計 (RMB)", "備註"], total: "合計", notes: "備注 / 特殊要求", terms: "交易條款" }
    : { title: "PURCHASE ORDER", no: "PO Number", date: "Date", supplier: "Supplier", req: "Required Date", pay: "Payment Terms", del: "Delivery Term",
        h: ["No.", "Model", "Description", "Price (RMB)", "Qty", "Subtotal (RMB)", "Remarks"], total: "TOTAL", notes: "Notes / Special Requirements", terms: "Terms & Conditions" };
  const blank = "___________________________";
  const date = fmtDocDate(doc.created_at, zh);

  const widths = scale([0.9, 1.8, 6.5, 2.2, 1.0, 2.4, 2.5]);
  let totalRmb = 0;
  const rows = [headerRow(L.h, widths, 3)];
  doc.items.forEach((it, i) => {
    const sub = it.cost_rmb * it.qty; totalRmb += sub;
    const bg = i % 2 ? "EBF3FB" : "FFFFFF";
    rows.push(new TableRow({ children: [
      cell(String(i + 1).padStart(2, "0"), { w: widths[0], align: A.C, color: "555555", bg }),
      cell(it.model, { w: widths[1], align: A.C, bold: true, color: "0C4A6E", bg }),
      cell(it.desc, { w: widths[2], color: "374151", bg }),
      cell(fmtMoney(it.cost_rmb, "RMB0"), { w: widths[3], align: A.R, color: "374151", bg }),
      cell(String(it.qty), { w: widths[4], align: A.C, bg }),
      cell(fmtMoney(sub, "RMB0"), { w: widths[5], align: A.R, bold: true, color: "92400E", bg }),
      cell(it.remarks || "", { w: widths[6], color: "374151", bg }),
    ] }));
  });
  rows.push(totalRow(L.total, fmtMoney(totalRmb, "RMB0"), widths));

  const signer = settings.signer || "";
  const children = [
    ...(await letterhead(settings, L.title)),
    metaTable([[L.no, doc.doc_no], [L.date, date], [L.supplier, m.supplier || blank], [L.req, m.req_date || blank],
      [L.pay, m.payment || "T/T 30 days"], [L.del, m.delivery || "FOB"]]),
    spacer(6),
    table(rows, widths),
    spacer(6),
  ];
  if ((m.notes || "").trim()) {
    children.push(spacer(5), para(L.notes, { bold: true, size: 11, color: "1F4E79", sa: 3 }), para(m.notes.trim(), { size: 10, color: "374151" }));
  }
  children.push(
    spacer(6),
    para(L.terms, { bold: true, size: 11, color: "1F4E79", sa: 4 }),
    termsTable(termRows("PO", zh, m.terms)),
    spacer(12),
    para(zh ? `授權簽名：${signer}    日期：${date}` : `Authorized Signature: ${signer}    Date: ${date}`, { size: 10, sb: 4 }),
  );
  return pack(children);
}

function pack(children) {
  const d = new Document({
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: Math.round(1.8 * CM), bottom: Math.round(1.8 * CM), left: Math.round(2.2 * CM), right: Math.round(2.2 * CM) } } },
      children,
    }],
  });
  return Packer.toBlob(d);
}

export function downloadBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
