import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

export const state = {
  email: "",
  role: "staff",
  settings: {},
  products: [],
};

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
export function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("err", err);
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), err ? 6000 : 3000);
}

export function fail(e) {
  console.error(e);
  toast("錯誤：" + (e?.message || e), true);
}

export async function loadProducts() {
  const { data, error } = await sb.from("products").select("*").order("sort").order("model");
  if (error) throw error;
  state.products = data.map((p) => ({ ...p, cost_rmb: +p.cost_rmb, price_usd: +p.price_usd, price_ntd: +p.price_ntd }));
  document.dispatchEvent(new CustomEvent("products-changed"));
}

export async function loadSettings() {
  const { data, error } = await sb.from("settings").select("data").eq("id", 1).maybeSingle();
  if (error) throw error;
  state.settings = data?.data || {};
}
