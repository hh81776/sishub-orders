// Products, settings and users
import { sb, state, $, toast, fail, loadProducts, loadSettings } from "./state.js";
import { esc, fmtMoney } from "./util.js";

const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm";

// ── PRODUCTS ───────────────────────────────────────────────────────────────
function renderProducts() {
  const q = $("#p-search").value.trim().toLowerCase();
  const admin = state.role === "admin";
  $("#p-rows").innerHTML = state.products
    .filter((p) => !q || (p.model + " " + p.descr + " " + p.grp).toLowerCase().includes(q))
    .map((p) => `<tr data-id="${p.id}">
      <td>${esc(p.grp)}</td><td class="model"><b>${esc(p.model)}</b></td><td class="d">${esc(p.descr)}</td>
      <td class="r mono">${fmtMoney(p.cost_rmb, "RMB0")}</td><td class="r mono">${p.price_usd ? fmtMoney(p.price_usd, "USD") : "—"}</td>
      <td class="r mono">${p.price_ntd ? fmtMoney(p.price_ntd, "NTD") : "—"}</td>
      ${admin ? `<td class="actions"><button class="btn small" data-act="edit">編輯</button><button class="btn small danger ghost" data-act="del">🗑</button></td>` : ""}
    </tr>`).join("");
  $("#grp-list").innerHTML = [...new Set(state.products.map((p) => p.grp))].map((g) => `<option value="${esc(g)}">`).join("");
}

function openEditor(p) {
  const dlg = $("#p-dialog"), f = $("#p-form");
  $("#p-dialog-title").textContent = p ? `編輯 ${p.model}` : "新增產品";
  for (const k of ["grp", "model", "descr", "cost_rmb", "price_usd", "price_ntd"]) f.elements[k].value = p ? p[k] : (k.startsWith("cost") || k.startsWith("price") ? 0 : "");
  dlg.onclose = async () => {
    if (dlg.returnValue !== "save") return;
    const row = { grp: f.elements.grp.value.trim(), model: f.elements.model.value.trim(), descr: f.elements.descr.value.trim(),
      cost_rmb: +f.elements.cost_rmb.value || 0, price_usd: +f.elements.price_usd.value || 0, price_ntd: +f.elements.price_ntd.value || 0 };
    if (!row.model) return;
    try {
      if (p) { const { error } = await sb.from("products").update(row).eq("id", p.id); if (error) throw error; }
      else {
        const same = state.products.filter((x) => x.grp === row.grp);
        row.sort = same.length ? Math.max(...same.map((x) => x.sort)) : Math.max(0, ...state.products.map((x) => x.sort)) + 1;
        const { error } = await sb.from("products").insert(row); if (error) throw error;
      }
      await loadProducts(); toast("✅ 產品已儲存");
    } catch (e) { fail(e); }
  };
  dlg.returnValue = ""; dlg.showModal();
}

/** Parse SiSHUB 成本報價表: A=Model B=Desc C=Cost(RMB) D/E=Orig/New USD F/G=Orig/New NTD; group header rows have B–G empty. */
function parsePriceSheet(rows) {
  const SKIP = new Set(["model", "currency", "fob shenzhen", "sishub inc.", "成本組合及報價", "none", ""]);
  const out = []; let group = "";
  const num = (v) => { const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")); return isNaN(n) ? 0 : n; };
  for (const row of rows) {
    if (!row || !row.some((v) => v !== null && v !== undefined && v !== "")) continue;
    const a = String(row[0] ?? "").trim(); if (!a) continue;
    const lo = a.toLowerCase();
    if (SKIP.has(lo) || lo.startsWith("fob")) continue;
    const bg = [1, 2, 3, 4, 5, 6].map((i) => row[i]);
    if (bg.every((v) => v === null || v === undefined || v === "")) { if (!lo.includes("sishub")) group = a; continue; }
    if (lo === "redishow") { group = a; continue; }
    let model, desc = String(row[1] ?? "").trim();
    if (!desc && row[2] != null) {
      const m = a.match(/^([A-Z0-9=\-]+)\s+(.*)$/);
      model = (m ? m[1] : a).replace(/=/g, "-"); desc = m ? m[2].trim() : "";
    } else model = a.replace(/=/g, "-");
    const cost = num(row[2]), usd = num(row[4]), ntd = num(row[6]);
    if (!model || (!desc && !cost && !usd && !ntd)) continue;
    out.push({ model, descr: desc, cost_rmb: cost, price_usd: usd, price_ntd: ntd, grp: group, sort: out.length });
  }
  return out;
}

async function importExcel(file) {
  const XLSX = await import(XLSX_URL);
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null, raw: true });
  const products = parsePriceSheet(rows);
  if (!products.length) return toast("找不到有效產品，請確認 Excel 格式正確", true);
  const groups = {}; products.forEach((p) => { groups[p.grp || "未分類"] = (groups[p.grp || "未分類"] || 0) + 1; });
  const summary = Object.entries(groups).map(([g, n]) => `  • ${g}：${n} 項`).join("\n");
  if (!confirm(`讀到 ${products.length} 筆產品：\n${summary}\n\n匯入會「取代」目前全部 ${state.products.length} 筆產品資料（已開立的訂單不受影響）。確定？`)) return;
  const ids = state.products.map((p) => p.id);
  const { error: e1 } = await sb.from("products").insert(products);
  if (e1) throw e1;
  if (ids.length) { const { error: e2 } = await sb.from("products").delete().in("id", ids); if (e2) throw e2; }
  await loadProducts();
  toast(`✅ 成功匯入 ${products.length} 筆產品`);
}

async function exportExcel() {
  const XLSX = await import(XLSX_URL);
  const aoa = [["Model", "Description", "Cost(RMB)", "Original Price(USD)", "New Price(USD)", "Original Price(NTD)", "New Price(NTD)"]];
  let last = null;
  for (const p of state.products) {
    if (p.grp !== last) { last = p.grp; aoa.push([p.grp || "未分類"]); }
    aoa.push([p.model, p.descr, p.cost_rmb, null, p.price_usd, null, p.price_ntd]);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Products");
  XLSX.writeFile(wb, `SiSHUB_products_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

// ── SETTINGS & USERS ───────────────────────────────────────────────────────
const SETTING_KEYS = ["company_name", "company_tagline", "company_address", "company_phone", "company_email", "company_website", "signer", "fx_rate"];
let pendingLogo;

export function fillSettings() {
  const f = $("#settings-form");
  for (const k of SETTING_KEYS) f.elements[k].value = state.settings[k] ?? "";
  pendingLogo = state.settings.logo || "";
  $("#logo-preview").src = pendingLogo || "assets/logo.png";
}

function resizeImage(file, maxW = 600) {
  return new Promise((ok, bad) => {
    const im = new Image();
    im.onload = () => {
      const s = Math.min(1, maxW / im.naturalWidth);
      const c = document.createElement("canvas");
      c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(im.src); ok(c.toDataURL("image/png"));
    };
    im.onerror = bad; im.src = URL.createObjectURL(file);
  });
}

export async function loadUsers() {
  const { data, error } = await sb.from("app_users").select("*").order("created_at");
  if (error) return fail(error);
  $("#u-rows").innerHTML = data.map((u) => `<tr data-email="${esc(u.email)}">
    <td>${esc(u.email)}${u.email === state.email ? ' <span class="muted small">(你)</span>' : ""}</td>
    <td>${u.role === "admin" ? "管理員" : "一般"}</td>
    <td class="actions">${u.email === state.email ? "" : '<button class="btn small danger ghost" data-del>移除</button>'}</td></tr>`).join("");
}

export function initAdmin() {
  $("#p-search").addEventListener("input", renderProducts);
  document.addEventListener("products-changed", renderProducts);
  $("#p-add").addEventListener("click", () => openEditor(null));
  $("#p-rows").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const p = state.products.find((x) => x.id === b.closest("tr").dataset.id);
    if (b.dataset.act === "edit") return openEditor(p);
    if (!confirm(`刪除產品 ${p.model}（${p.grp}）？`)) return;
    const { error } = await sb.from("products").delete().eq("id", p.id);
    if (error) return fail(error);
    await loadProducts(); toast("已刪除");
  });
  $("#p-import").addEventListener("change", async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (file) try { await importExcel(file); } catch (err) { fail(err); }
  });
  $("#p-export").addEventListener("click", () => exportExcel().catch(fail));

  $("#logo-file").addEventListener("change", async (e) => {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    pendingLogo = await resizeImage(file); $("#logo-preview").src = pendingLogo;
  });
  $("#logo-reset").addEventListener("click", () => { pendingLogo = ""; $("#logo-preview").src = "assets/logo.png"; });
  $("#settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, data = { ...state.settings };
    for (const k of SETTING_KEYS) data[k] = k === "fx_rate" ? (+f.elements[k].value || 0.1389) : f.elements[k].value.trim();
    if (pendingLogo) data.logo = pendingLogo; else delete data.logo;
    const { error } = await sb.from("settings").upsert({ id: 1, data });
    if (error) return fail(error);
    await loadSettings(); toast("✅ 設定已儲存");
  });

  $("#user-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#u-email").value.trim().toLowerCase();
    const { error } = await sb.from("app_users").upsert({ email, role: $("#u-role").value });
    if (error) return fail(error);
    $("#u-email").value = ""; loadUsers(); toast(`已加入 ${email}`);
  });
  $("#u-rows").addEventListener("click", async (e) => {
    if (!e.target.closest("[data-del]")) return;
    const email = e.target.closest("tr").dataset.email;
    if (!confirm(`移除 ${email} 的使用權限？`)) return;
    const { error } = await sb.from("app_users").delete().eq("email", email);
    if (error) return fail(error);
    loadUsers();
  });
}
