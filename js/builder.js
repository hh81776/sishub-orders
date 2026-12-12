// Quotation & Purchase Order builders
import { sb, state, $, $$, toast, fail } from "./state.js";
import { esc, fmtMoney, priceFor, store, todayPlus } from "./util.js";
import { buildQuotation, buildPurchaseOrder, downloadBlob, DEFAULT_TERMS } from "./docx-export.js";

const TERM_KEYS = [["payment", "付款條件 Payment"], ["lead_time", "交貨期 Lead Time"], ["validity", "有效期 Validity"], ["warranty", "保固 Warranty"], ["notes", "備注 Notes"]];

// ── catalog (one per builder view) ─────────────────────────────────────────
function setupCatalog(view, getCurrency, mode, onPick) {
  const search = $("[data-cat-search]", view), grpSel = $("[data-cat-group]", view), list = $("[data-cat-list]", view);
  function render() {
    const q = search.value.trim().toLowerCase(), g = grpSel.value, cur = getCurrency();
    let html = "", last = null;
    for (const p of state.products) {
      if (!p.active) continue;
      if (g && p.grp !== g) continue;
      if (q && !(p.model + " " + p.descr + " " + p.grp).toLowerCase().includes(q)) continue;
      if (p.grp !== last) { last = p.grp; html += `<div class="cat-group">${esc(p.grp || "未分類")}</div>`; }
      const v = mode === "PO" ? p.cost_rmb : priceFor(p, cur);
      const ptxt = v > 0 ? fmtMoney(v, mode === "PO" ? "RMB0" : cur) : "— N/A";
      html += `<div class="cat-item" data-id="${p.id}" title="${esc(p.descr)}"><b>${esc(p.model)}</b><span class="price ${v > 0 ? "" : "na"}">${ptxt}</span><span class="d">${esc(p.descr.split("\n")[0])}</span></div>`;
    }
    list.innerHTML = html || `<p class="empty">找不到產品</p>`;
  }
  function renderGroups() {
    const groups = [...new Set(state.products.filter((p) => p.active).map((p) => p.grp))];
    const cur = grpSel.value;
    grpSel.innerHTML = `<option value="">全部群組</option>` + groups.map((g) => `<option${g === cur ? " selected" : ""}>${esc(g)}</option>`).join("");
  }
  search.addEventListener("input", render);
  grpSel.addEventListener("change", render);
  list.addEventListener("click", (e) => {
    const el = e.target.closest(".cat-item"); if (!el) return;
    const p = state.products.find((x) => x.id === el.dataset.id);
    if (p) { onPick(p); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 250); }
  });
  document.addEventListener("products-changed", () => { renderGroups(); render(); });
  return { render };
}

// ── generic builder ────────────────────────────────────────────────────────
function makeBuilder(type) {
  const P = type === "Q" ? "q" : "po";
  const view = $(type === "Q" ? "#view-quote" : "#view-po");
  const KEY = `sishub.draft.${type}`;
  const fieldIds = type === "Q"
    ? { customer: "q-customer", contact: "q-contact", sales_rep: "q-sales-rep" }
    : { supplier: "po-supplier", req_date: "po-req-date", payment: "po-payment", delivery: "po-delivery", notes: "po-notes" };
  const defaults = type === "Q" ? {} : { payment: "T/T 30 days", delivery: "FOB" };

  let draft = store.get(KEY, null) || { currency: "USD", items: [], meta: {}, terms: {} };
  const curSel = $(`#${P}-currency`);
  const tbody = $(`#${P}-items`);
  const termsBox = $(`#${P}-terms`);

  const save = () => store.set(KEY, draft);
  const lang = () => (draft.currency === "USD" ? "en" : "zh");

  function loadForm() {
    curSel.value = draft.currency;
    for (const [k, id] of Object.entries(fieldIds)) $("#" + id).value = draft.meta[k] ?? defaults[k] ?? (k === "req_date" ? todayPlus(28) : "");
    renderTerms();
  }
  function renderTerms() {
    const d = DEFAULT_TERMS[type][lang()];
    termsBox.innerHTML = TERM_KEYS.map(([k, lb]) =>
      `<label>${lb}<input data-term="${k}" value="${esc(draft.terms[lang()]?.[k] ?? d[k])}"></label>`).join("");
  }
  termsBox.addEventListener("input", (e) => {
    const k = e.target.dataset.term; if (!k) return;
    (draft.terms[lang()] ||= {})[k] = e.target.value; save();
  });
  for (const [k, id] of Object.entries(fieldIds)) $("#" + id).addEventListener("input", (e) => { draft.meta[k] = e.target.value; save(); });

  curSel.addEventListener("change", () => {
    draft.currency = curSel.value;
    if (type === "Q") draft.items.forEach((it) => { it.price = priceFor(it, draft.currency); });
    save(); render(); renderTerms(); catalog.render();
  });

  function add(p) {
    const ex = draft.items.find((x) => x.pid === p.id);
    if (ex) ex.qty += 1;
    else draft.items.push({ pid: p.id, model: p.model, desc: p.descr, grp: p.grp, cost_rmb: p.cost_rmb, price_usd: p.price_usd, price_ntd: p.price_ntd,
      price: priceFor(p, draft.currency), qty: 1, remarks: "" });
    save(); render();
  }

  function render() {
    const cur = draft.currency;
    tbody.innerHTML = draft.items.map((it, i) => {
      const unitVal = type === "Q" ? it.price : it.cost_rmb;
      const sub = unitVal * it.qty;
      return `<tr data-i="${i}">
        <td class="muted">${String(i + 1).padStart(2, "0")}</td>
        <td class="model">${esc(it.model)}</td>
        <td class="desc">${esc(it.desc)}</td>
        <td class="r"><input class="num" type="number" min="0" step="${type === "Q" && cur === "NTD" ? 1 : 0.01}" data-f="${type === "Q" ? "price" : "cost_rmb"}" value="${unitVal}"></td>
        <td class="c"><input class="qty" type="number" min="1" step="1" data-f="qty" value="${it.qty}"></td>
        <td class="r sub">${fmtMoney(sub, type === "Q" ? cur : "RMB0")}</td>
        <td><input class="rem" data-f="remarks" value="${esc(it.remarks)}" placeholder="備註"></td>
        <td><button class="icon-btn" data-del title="刪除">✕</button></td></tr>`;
    }).join("");
    $(`#${P}-empty`).classList.toggle("hidden", draft.items.length > 0);
    totals();
  }

  function totals() {
    const cur = draft.currency;
    if (type === "Q") {
      $("#q-total").textContent = fmtMoney(draft.items.reduce((s, it) => s + it.price * it.qty, 0), cur);
      return;
    }
    const rmb = draft.items.reduce((s, it) => s + it.cost_rmb * it.qty, 0);
    const sell = draft.items.reduce((s, it) => s + it.price_usd * it.qty, 0);
    const fx = Number(state.settings.fx_rate) || 0.1389;
    const costUsd = rmb * fx;
    $("#po-total").textContent = fmtMoney(rmb, "RMB0");
    $("#s-cost-rmb").textContent = draft.items.length ? fmtMoney(rmb, "RMB0") : "—";
    $("#s-fx").textContent = `@ ${fx}`;
    $("#s-cost-usd").textContent = draft.items.length ? fmtMoney(costUsd, "USD") : "—";
    $("#s-sell").textContent = sell ? fmtMoney(sell, "USD") : "—";
    const mEl = $("#s-margin");
    if (sell) { const m = ((sell - costUsd) / sell) * 100; mEl.textContent = m.toFixed(1) + " %"; mEl.className = m >= 0 ? "pos" : "neg"; }
    else { mEl.textContent = "—"; mEl.className = ""; }
  }

  tbody.addEventListener("input", (e) => {
    const tr = e.target.closest("tr"), f = e.target.dataset.f; if (!tr || !f) return;
    const it = draft.items[+tr.dataset.i];
    if (f === "remarks") it.remarks = e.target.value;
    else if (f === "qty") it.qty = Math.max(1, parseInt(e.target.value, 10) || 1);
    else it[f] = Math.max(0, parseFloat(e.target.value) || 0);
    save();
    if (f !== "remarks") {
      const unit = type === "Q" ? it.price : it.cost_rmb;
      tr.querySelector(".sub").textContent = fmtMoney(unit * it.qty, type === "Q" ? draft.currency : "RMB0");
      totals();
    }
  });
  tbody.addEventListener("change", (e) => { if (e.target.dataset.f === "qty") render(); });
  tbody.addEventListener("click", (e) => {
    if (!e.target.closest("[data-del]")) return;
    draft.items.splice(+e.target.closest("tr").dataset.i, 1); save(); render();
  });

  $(`#${P}-clear`).addEventListener("click", () => {
    if (draft.items.length && !confirm(type === "Q" ? "清空報價單？" : "清空採購單？")) return;
    reset();
  });
  function reset() {
    draft = { currency: draft.currency, items: [], meta: {}, terms: {} };
    save(); loadForm(); render();
  }

  async function refreshNext() {
    const { data } = await sb.rpc("peek_doc_no", { p_type: type });
    if (data) $(`#${P}-next`).textContent = `下一號：${data} · ${draft.items.length} items`;
  }

  $(`#${P}-export`).addEventListener("click", async (e) => {
    if (!draft.items.length) return toast("請先加入產品", true);
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const { data: docNo, error: e1 } = await sb.rpc("next_doc_no", { p_type: type });
      if (e1) throw e1;
      const meta = { ...defaults, ...draft.meta, terms: { ...DEFAULT_TERMS[type][lang()], ...(draft.terms[lang()] || {}) } };
      if (type === "PO" && !meta.req_date) meta.req_date = todayPlus(28);
      const items = draft.items.map(({ model, desc, grp, cost_rmb, price_usd, price_ntd, price, qty, remarks }) =>
        ({ model, desc, grp, cost_rmb, price_usd, price_ntd, price, qty, remarks }));
      const total = type === "Q" ? items.reduce((s, it) => s + it.price * it.qty, 0) : items.reduce((s, it) => s + it.cost_rmb * it.qty, 0);
      const totalCost = items.reduce((s, it) => s + it.cost_rmb * it.qty, 0);
      const row = { doc_type: type, doc_no: docNo, currency: draft.currency, party: (type === "Q" ? meta.customer : meta.supplier) || "",
        meta, items, total, total_cost_rmb: totalCost };
      const { data: saved, error: e2 } = await sb.from("documents").insert(row).select().single();
      if (e2) throw e2;
      await downloadDoc(saved);
      toast(`✅ 已建立 ${docNo}`);
      reset(); refreshNext();
    } catch (err) { fail(err); } finally { btn.disabled = false; }
  });

  function loadFrom(doc) {
    const l = doc.currency === "USD" ? "en" : "zh";
    const { terms, ...meta } = doc.meta || {};
    draft = { currency: doc.currency, items: doc.items.map((it) => ({ ...it, pid: state.products.find((p) => p.model === it.model && p.grp === it.grp)?.id || crypto.randomUUID() })),
      meta, terms: terms ? { [l]: terms } : {} };
    save(); loadForm(); render(); catalog.render();
  }

  const catalog = setupCatalog(view, () => draft.currency, type, add);
  loadForm(); render();
  return { refreshNext, loadFrom, totals };
}

export async function downloadDoc(doc) {
  const blob = doc.doc_type === "Q" ? await buildQuotation(doc, state.settings) : await buildPurchaseOrder(doc, state.settings);
  const name = doc.doc_type === "Q" ? `Quotation_${doc.doc_no}_${doc.currency}.docx` : `PO_${doc.doc_no}_${doc.currency}.docx`;
  downloadBlob(blob, name);
}

export const builders = {};
export function initBuilders() {
  builders.Q = makeBuilder("Q");
  builders.PO = makeBuilder("PO");
  builders.Q.refreshNext(); builders.PO.refreshNext();
}
