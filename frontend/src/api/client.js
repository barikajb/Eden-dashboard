const BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
const TOKEN_STORAGE = "eden.token";
const LEGACY_KEY_STORAGE = "eden.accessKey"; // older builds stored the shared access key here

export const UNAUTHORIZED_EVENT = "eden:unauthorized";

function storageGet(key) {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function storageSet(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* storage unavailable: lives only for this session */
  }
}

export const getToken = () => storageGet(TOKEN_STORAGE);
export const setToken = (t) => storageSet(TOKEN_STORAGE, t);

/** Returns (and forgets) an access key saved by an older dashboard build, for a one-time silent sign-in. */
export function takeLegacyAccessKey() {
  const key = storageGet(LEGACY_KEY_STORAGE);
  if (key) storageSet(LEGACY_KEY_STORAGE, "");
  return key;
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = "GET", body, auth = true } = {}) {
  const headers = {};
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server. It may be waking up — try again in a moment.");
  }

  if (res.status === 401 && auth) {
    setToken("");
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data.detail === "string") message = data.detail;
      else if (Array.isArray(data.detail)) message = data.detail.map((d) => d.msg).join("; ");
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(res.status, message);
  }
  return res.json();
}

function toQuery(params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const api = {
  // auth & team
  login: (payload) => request("/api/auth/login", { method: "POST", body: payload, auth: false }),
  me: () => request("/api/auth/me"),
  listUsers: () => request("/api/users"),
  createUser: (payload) => request("/api/users", { method: "POST", body: payload }),
  updateUser: (id, patch) => request(`/api/users/${id}`, { method: "PATCH", body: patch }),

  // lead finder (existing)
  listBatches: () => request("/api/batches"),
  pull: (payload) => request("/api/batches/pull", { method: "POST", body: payload }),
  progress: (batchId) => request(`/api/batches/${batchId}/progress`),
  listBusinesses: (params) => request(`/api/businesses${toQuery(params)}`),
  facets: () => request("/api/businesses/facets"),
  updateBusiness: (placeId, patch) =>
    request(`/api/businesses/${encodeURIComponent(placeId)}`, { method: "PATCH", body: patch }),

  // pipeline
  listDeals: (params) => request(`/api/deals${toQuery(params)}`),
  createDeal: (payload) => request("/api/deals", { method: "POST", body: payload }),
  updateDeal: (id, patch) => request(`/api/deals/${id}`, { method: "PATCH", body: patch }),
  listCallLogs: (businessId) => request(`/api/call-logs/${encodeURIComponent(businessId)}`),
  createCallLog: (payload) => request("/api/call-logs", { method: "POST", body: payload }),
  commissions: () => request("/api/commissions/summary"),
  listBookings: (businessId) => request(`/api/bookings/${encodeURIComponent(businessId)}`),

  // email outreach
  gmailStatus: () => request("/api/auth/gmail/status"),
  gmailLoginUrl: () => request("/api/auth/gmail/login"),
  syncReplies: () => request("/api/emails/sync-replies", { method: "POST" }),
  listEmailTemplates: () => request("/api/email-templates"),
  sendEmail: (payload) => request("/api/emails/send", { method: "POST", body: payload }),
  businessEmails: (businessId) => request(`/api/businesses/${encodeURIComponent(businessId)}/emails`),

  // Google lookup + AI audit
  quickSearch: (query) => request("/api/places/quick-search", { method: "POST", body: { query } }),
  importPlace: (place) => request("/api/places/import", { method: "POST", body: place }),
  getBusiness: (placeId) => request(`/api/businesses/${encodeURIComponent(placeId)}`),
  analyzeBusiness: (placeId) => request(`/api/businesses/${encodeURIComponent(placeId)}/analyze`, { method: "POST" }),
  analyzeBulk: (batchId, { force = false } = {}) =>
    request(`/api/batches/${batchId}/analyze-bulk${force ? "?force=true" : ""}`, { method: "POST" }),
  auditStatus: (batchId) => request(`/api/batches/${batchId}/audit-status`),

  // demo site + walkthrough video
  latestDemo: (businessId) => request(`/api/demos${toQuery({ business_id: businessId })}`),
  generateDemo: (payload) => request("/api/demos/generate", { method: "POST", body: payload }),
  demoContent: (jobId) => request(`/api/demos/${jobId}/content`),
  previewDemo: (jobId, content) => request(`/api/demos/${jobId}/preview`, { method: "POST", body: { content } }),
  publishDemo: (jobId, content) => request(`/api/demos/${jobId}/content`, { method: "PUT", body: { content } }),
  aiEditDemo: (jobId, payload) => request(`/api/demos/${jobId}/ai-edit`, { method: "POST", body: payload }),
  rerecordDemo: (jobId) => request(`/api/demos/${jobId}/rerecord`, { method: "POST" }),
};
