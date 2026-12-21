/**
 * src/services/api.js  - every call to the Django API lives here.
 *
 *  tokens        : where login tokens are kept (localStorage is fine for learning;
 *                  real banks use httpOnly cookies so scripts can never read them).
 *  request()     : adds the token, refreshes it once on 401, turns failures into ApiError.
 *  auth / bank   : customer endpoints.
 *  admin         : admin endpoints (full CRUD).
 *  submitMoney() : THE safe way to send money. Survives a dropped connection without
 *                  double sending or losing track (see comments inside).
 */
const BASE = import.meta.env.VITE_API_URL || "http://localhost:8000/api/v1";

export const tokens = {
  get access() { return localStorage.getItem("bank.access"); },
  get refresh() { return localStorage.getItem("bank.refresh"); },
  set(access, refresh) {
    if (access) localStorage.setItem("bank.access", access);
    if (refresh) localStorage.setItem("bank.refresh", refresh);
  },
  clear() { localStorage.removeItem("bank.access"); localStorage.removeItem("bank.refresh"); },
};

export class ApiError extends Error {
  constructor({ status = 0, code = "error", detail = "Something went wrong.", data = null, network = false } = {}) {
    super(detail);
    Object.assign(this, { status, code, detail, data, network });
  }
}

function messageFrom(data, fallback) {
  if (!data || typeof data !== "object") return fallback;
  if (data.detail) return data.detail;
  const [field, val] = Object.entries(data)[0] || [];
  const text = Array.isArray(val) ? val[0] : typeof val === "string" ? val : null;
  if (!text) return fallback;
  return field === "non_field_errors" ? text : `${field.replace(/_/g, " ")}: ${text}`;
}

let refreshing = null; // one refresh at a time, even if five requests fail together
function refreshAccess() {
  if (!refreshing) {
    refreshing = (async () => {
      const res = await fetch(`${BASE}/auth/refresh/`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh: tokens.refresh }),
      });
      if (!res.ok) throw new Error("refresh failed");
      const d = await res.json();
      tokens.set(d.access, d.refresh);
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function request(path, { method = "GET", body, params, auth = true, retried = false } = {}) {
  const clean = params ? Object.entries(params).filter(([, v]) => v !== "" && v != null) : [];
  const qs = clean.length ? `?${new URLSearchParams(clean)}` : "";
  let res;
  try {
    res = await fetch(`${BASE}${path}${qs}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(auth && tokens.access ? { Authorization: `Bearer ${tokens.access}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError({ network: true, code: "network", detail: "No connection. Check your internet and try again." });
  }
  if (res.status === 401 && auth && !retried && tokens.refresh) {
    try { await refreshAccess(); return request(path, { method, body, params, auth, retried: true }); }
    catch { tokens.clear(); window.dispatchEvent(new Event("auth:logout")); }
  }
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError({ status: res.status, code: data?.error || "error", detail: messageFrom(data, `Request failed (${res.status}).`), data });
  return data;
}

const get = (p, params) => request(p, { params });
const post = (p, body) => request(p, { method: "POST", body: body ?? {} });
const patch = (p, body) => request(p, { method: "PATCH", body });
const del = (p) => request(p, { method: "DELETE" });

// ---------------------------------------------------------------- auth
export const auth = {
  login: (username, password) => request("/auth/login/", { method: "POST", body: { username, password }, auth: false }),
  register: (payload) => request("/auth/register/", { method: "POST", body: payload, auth: false }),
  logout: () => post("/auth/logout/", { refresh: tokens.refresh }),
  me: () => get("/auth/me/"),
};

// ------------------------------------------------------------ customer
export const bank = {
  dashboard: () => get("/dashboard/"),
  account: () => get("/account/"),
  lookupAccount: (number) => get(`/accounts/lookup/${number}/`),
  transactions: (params) => get("/transactions/", params),
  transaction: (slug) => get(`/transactions/${slug}/`),
  txByKey: (key) => get(`/transactions/by-key/${key}/`),
  requestReversal: (transaction_slug, reason) => post("/reversals/", { transaction_slug, reason }),
  reversals: (params) => get("/reversals/", params),
  notifications: (params) => get("/notifications/", params),
  unreadCount: () => get("/notifications/unread-count/"),
  markRead: (slug) => post(`/notifications/${slug}/read/`),
  markAllRead: () => post("/notifications/mark-all-read/"),
};

// --------------------------------------------------------------- admin
export const admin = {
  dashboard: () => get("/admin/dashboard/"),
  users: {
    list: (params) => get("/admin/users/", params),
    create: (body) => post("/admin/users/", body),
    update: (slug, body) => patch(`/admin/users/${slug}/`, body),
    remove: (slug) => del(`/admin/users/${slug}/`),
  },
  accounts: {
    list: (params) => get("/admin/accounts/", params),
    update: (slug, body) => patch(`/admin/accounts/${slug}/`, body),
    remove: (slug) => del(`/admin/accounts/${slug}/`),
    statement: (slug, params) => get(`/admin/accounts/${slug}/statement/`, params),
  },
  transactions: {
    list: (params) => get("/admin/transactions/", params),
    remove: (slug) => del(`/admin/transactions/${slug}/`),
    expireStale: () => post("/admin/transactions/expire-stale/"),
  },
  reversals: {
    list: (params) => get("/admin/reversals/", params),
    approve: (slug, note) => post(`/admin/reversals/${slug}/approve/`, { note }),
    reject: (slug, note) => post(`/admin/reversals/${slug}/reject/`, { note }),
  },
  notifications: {
    list: (params) => get("/admin/notifications/", params),
    create: (body) => post("/admin/notifications/", body),
    remove: (slug) => del(`/admin/notifications/${slug}/`),
    broadcast: (body) => post("/admin/notifications/broadcast/", body),
  },
};

// ------------------------------------------------- safe money movement
export const newKey = () =>
  crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const UNCONFIRMED = "bank.unconfirmed";
export const unconfirmed = {
  get: () => { try { return JSON.parse(localStorage.getItem(UNCONFIRMED)); } catch { return null; } },
  set: (v) => localStorage.setItem(UNCONFIRMED, JSON.stringify(v)),
  clear: () => localStorage.removeItem(UNCONFIRMED),
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const definite = (e) => e instanceof ApiError && !e.network && e.status > 0 && e.status < 500;

/**
 * submitMoney("/transactions/transfer/", { ...fields, idempotency_key }, onPhase)
 *
 * 1. POST the request.
 * 2. Clear answer (201 done / 4xx refused / 422 failed)? Return or throw it. Done.
 * 3. Connection lost, timeout, or 5xx?  The answer is UNKNOWN, so never guess and never
 *    send with a new key. Ask the server "what happened to this key?" with backoff:
 *      - PENDING / found    -> keep asking until it is COMPLETED or FAILED
 *      - 404 NOT_FOUND      -> the server never saw it, so it is safe to re-send with the SAME key
 *      - still offline      -> keep trying, then report "unconfirmed" (key is saved so the
 *                              dashboard can re-check later)
 */
export async function submitMoney(path, payload, onPhase = () => {}) {
  const key = payload.idempotency_key;
  let tx = null;
  onPhase("sending");
  try {
    tx = (await post(path, payload)).transaction;
  } catch (e) {
    if (definite(e)) throw e;
  }
  for (let i = 0; (!tx || tx.status === "PENDING") && i < 8; i++) {
    onPhase("checking");
    await wait(Math.min(1000 * 2 ** i, 8000));
    try {
      tx = (await bank.txByKey(key)).transaction;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404 && e.data?.status === "NOT_FOUND") {
        try { tx = (await post(path, payload)).transaction; } catch (e2) { if (definite(e2)) throw e2; }
      } else if (definite(e)) {
        throw e;
      } // else: still offline, loop again
    }
  }
  if (!tx || tx.status === "PENDING") {
    throw new ApiError({ code: "unconfirmed", detail: "We could not confirm this transaction yet. Do not send it again. Check your transactions in a moment.", data: { key } });
  }
  if (tx.status === "FAILED") {
    throw new ApiError({ status: 422, code: "transaction_failed", detail: tx.failure_reason || "Transaction failed.", data: { transaction: tx } });
  }
  return tx;
}

export default { auth, bank, admin, submitMoney };
