export const CURRENCIES = ["USD", "RMB", "NTD"];
export const CUR_SYMBOL = { USD: "$", RMB: "¥", NTD: "NT$" };
export const CUR_FIELD = { USD: "price_usd", RMB: "cost_rmb", NTD: "price_ntd" };

export const isZh = (cur) => cur === "RMB" || cur === "NTD";

/** "RMB0" = RMB with no decimals (used for PO cost columns, as in the original system) */
export function fmtMoney(amount, cur) {
  const n = Number(amount) || 0;
  if (cur === "RMB0") return `¥ ${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  const d = cur === "NTD" ? 0 : 2;
  return `${CUR_SYMBOL[cur]} ${n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function priceFor(p, cur) { return Number(p[CUR_FIELD[cur]] || 0); }

export function todayPlus(days) {
  const d = new Date(Date.now() + days * 864e5);
  return d.toISOString().slice(0, 10);
}

export const store = {
  get(k, dflt) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : dflt; } catch { return dflt; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
