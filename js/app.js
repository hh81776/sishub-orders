// Entry point: auth, navigation, bootstrapping
import { sb, state, $, $$, toast, fail, loadProducts, loadSettings } from "./state.js";
import { initBuilders, builders } from "./builder.js";
import { initHistory, loadHistory } from "./history.js";
import { initAdmin, fillSettings, loadUsers } from "./admin.js";

const screens = ["login", "pending", "reset", "app"];
function show(id) { screens.forEach((s) => $("#" + s).classList.toggle("hidden", s !== id)); }

// ── login form ─────────────────────────────────────────────────────────────
let signup = false;
const msg = (t, ok = false) => { const m = $("#login-msg"); m.textContent = t; m.classList.toggle("ok", ok); };
$("#toggle-signup").addEventListener("click", (e) => {
  e.preventDefault(); signup = !signup;
  $("#login-btn").textContent = signup ? "建立帳號" : "登入";
  e.target.textContent = signup ? "已有帳號？登入" : "建立帳號";
  $("#login-pass").autocomplete = signup ? "new-password" : "current-password";
  msg("");
});
$("#forgot").addEventListener("click", async (e) => {
  e.preventDefault();
  const email = $("#login-email").value.trim();
  if (!email) return msg("請先輸入 Email");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  error ? msg(error.message) : msg("已寄出重設密碼信，請查看信箱", true);
});
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#login-email").value.trim(), password = $("#login-pass").value;
  const btn = $("#login-btn"); btn.disabled = true; msg("");
  try {
    if (signup) {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      if (!data.session) msg("帳號已建立，請到信箱點選確認連結後再登入", true);
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (err) {
    msg(/Invalid login/i.test(err.message) ? "Email 或密碼錯誤" : /not confirmed/i.test(err.message) ? "請先到信箱完成 Email 確認" : err.message);
  } finally { btn.disabled = false; }
});
$("#reset-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { error } = await sb.auth.updateUser({ password: $("#reset-pass").value });
  if (error) { $("#reset-msg").textContent = error.message; return; }
  history.replaceState(null, "", location.pathname);
  recovering = false;
  toast("✅ 密碼已更新"); start();
});
const logout = async () => { await sb.auth.signOut(); location.reload(); };
$("#logout").addEventListener("click", logout);
$("#pending-logout").addEventListener("click", logout);

// ── navigation ─────────────────────────────────────────────────────────────
function goTo(view) {
  $$("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  $$(".view").forEach((v) => v.classList.toggle("hidden", v.id !== "view-" + view));
  if (view === "history") loadHistory();
  if (view === "settings") { fillSettings(); loadUsers(); }
  if (view === "quote") builders.Q?.refreshNext();
  if (view === "po") builders.PO?.refreshNext();
  location.hash = view;
}
$("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) goTo(b.dataset.view); });

// ── bootstrap ──────────────────────────────────────────────────────────────
let started = false, recovering = false;
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return show("login");
  if (recovering) return show("reset");
  if (started) return;
  state.email = (session.user.email || "").toLowerCase();
  try {
    await sb.rpc("claim_first_admin");
    const { data: me, error } = await sb.from("app_users").select("role").eq("email", state.email).maybeSingle();
    if (error) throw error;
    if (!me) { $("#pending-email").textContent = state.email; return show("pending"); }
    started = true;
    state.role = me.role;
    document.body.classList.toggle("is-admin", me.role === "admin");
    $("#user-email").textContent = state.email;
    await Promise.all([loadSettings(), loadProducts()]);
    show("app");
    initBuilders(); initHistory(goTo); initAdmin();
    document.dispatchEvent(new CustomEvent("products-changed"));
    const v = location.hash.slice(1);
    goTo(["quote", "po", "history", "products", "settings"].includes(v) && (v !== "settings" || me.role === "admin") ? v : "quote");
  } catch (e) { fail(e); show("login"); }
}

sb.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") { recovering = true; show("reset"); return; }
  if (event === "SIGNED_IN" && !recovering) setTimeout(start, 0);
  if (event === "SIGNED_OUT") { started = false; show("login"); }
});
start();
