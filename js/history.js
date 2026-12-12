// Order history
import { sb, state, $, toast, fail } from "./state.js";
import { esc, fmtMoney } from "./util.js";
import { downloadDoc, builders } from "./builder.js";

const STATUS = { draft: "草稿", issued: "已開立", confirmed: "已確認", completed: "已完成", cancelled: "已取消" };
const PAGE = 50;
let rows = [], page = 0, hasMore = false;

function fmtDate(s) { return new Date(s).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" }); }

function query() {
  let q = sb.from("documents").select("*").order("created_at", { ascending: false });
  const t = $("#h-type").value, st = $("#h-status").value, s = $("#h-search").value.trim().replace(/[,%()]/g, " ");
  if (t) q = q.eq("doc_type", t);
  if (st) q = q.eq("status", st);
  if (s) q = q.or(`doc_no.ilike.%${s}%,party.ilike.%${s}%`);
  return q;
}

export async function loadHistory(more = false) {
  try {
    if (!more) { page = 0; rows = []; }
    const { data, error } = await query().range(page * PAGE, page * PAGE + PAGE);
    if (error) throw error;
    hasMore = data.length > PAGE;
    rows = rows.concat(data.slice(0, PAGE));
    page++;
    render();
  } catch (e) { fail(e); }
}

function render() {
  $("#h-rows").innerHTML = rows.map((d, i) => {
    const amt = d.doc_type === "Q" ? fmtMoney(d.total, d.currency) : fmtMoney(d.total, "RMB0");
    const opts = Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${k === d.status ? " selected" : ""}>${v}</option>`).join("");
    return `<tr data-i="${i}">
      <td class="mono"><b>${esc(d.doc_no)}</b></td>
      <td><span class="badge ${d.doc_type}">${d.doc_type === "Q" ? "報價單" : "採購單"}</span> <span class="muted small">${d.currency}</span></td>
      <td>${fmtDate(d.created_at)}</td>
      <td>${esc(d.party) || '<span class="muted">—</span>'}</td>
      <td class="r sub">${amt}</td>
      <td><select class="status" data-act="status">${opts}</select></td>
      <td class="muted small">${esc(d.created_by)}</td>
      <td class="actions">
        <button class="btn small" data-act="dl" title="重新下載 Word">⬇ Word</button>
        <button class="btn small" data-act="copy" title="複製到編輯器建立新單">⧉ 複製</button>
        ${state.role === "admin" ? '<button class="btn small danger ghost" data-act="del" title="刪除">🗑</button>' : ""}
      </td></tr>`;
  }).join("");
  $("#h-empty").classList.toggle("hidden", rows.length > 0);
  $("#h-more").classList.toggle("hidden", !hasMore);
}

export function initHistory(goTo) {
  $("#h-status").innerHTML = `<option value="">全部狀態</option>` + Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  let t;
  $("#h-search").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => loadHistory(), 300); });
  $("#h-type").addEventListener("change", () => loadHistory());
  $("#h-status").addEventListener("change", () => loadHistory());
  $("#h-more").addEventListener("click", () => loadHistory(true));

  $("#h-rows").addEventListener("change", async (e) => {
    if (e.target.dataset.act !== "status") return;
    const d = rows[+e.target.closest("tr").dataset.i];
    const { error } = await sb.from("documents").update({ status: e.target.value }).eq("id", d.id);
    if (error) { fail(error); e.target.value = d.status; return; }
    d.status = e.target.value; toast(`${d.doc_no} → ${STATUS[d.status]}`);
  });

  $("#h-rows").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]"); if (!b || b.tagName === "SELECT") return;
    const d = rows[+b.closest("tr").dataset.i];
    if (b.dataset.act === "dl") {
      b.disabled = true;
      try { await downloadDoc(d); } catch (err) { fail(err); } finally { b.disabled = false; }
    } else if (b.dataset.act === "copy") {
      builders[d.doc_type].loadFrom(d);
      goTo(d.doc_type === "Q" ? "quote" : "po");
      toast(`已複製 ${d.doc_no} 的內容，建立時會取得新單號`);
    } else if (b.dataset.act === "del") {
      if (!confirm(`永久刪除 ${d.doc_no}？此動作無法復原。（建議改用「已取消」狀態）`)) return;
      const { error } = await sb.from("documents").delete().eq("id", d.id);
      if (error) return fail(error);
      loadHistory(); toast(`已刪除 ${d.doc_no}`);
    }
  });

  $("#h-csv").addEventListener("click", async () => {
    try {
      const { data, error } = await query().limit(5000);
      if (error) throw error;
      const head = ["單號", "類型", "幣別", "日期", "客戶/供應商", "金額", "成本RMB", "狀態", "建立者", "品項"];
      const lines = [head, ...data.map((d) => [d.doc_no, d.doc_type === "Q" ? "報價單" : "採購單", d.currency, fmtDate(d.created_at), d.party, d.total, d.total_cost_rmb,
        STATUS[d.status], d.created_by, d.items.map((it) => `${it.model} x${it.qty}`).join("; ")])];
      const csv = "﻿" + lines.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      a.download = `SiSHUB_orders_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    } catch (err) { fail(err); }
  });
}
