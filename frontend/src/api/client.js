const BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
const KEY_STORAGE = "eden.accessKey";

export const UNAUTHORIZED_EVENT = "eden:unauthorized";

export function getAccessKey() {
  try {
    return localStorage.getItem(KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setAccessKey(key) {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    /* storage unavailable: key lives only for this session */
  }
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = "GET", body, key } = {}) {
  const headers = { "X-API-Key": key ?? getAccessKey() };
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

  if (res.status === 401 && key === undefined) {
    setAccessKey("");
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

function toQuery(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const api = {
  checkKey: (key) => request("/api/auth/check", { key }),
  listBatches: () => request("/api/batches"),
  pull: (payload) => request("/api/batches/pull", { method: "POST", body: payload }),
  progress: (batchId) => request(`/api/batches/${batchId}/progress`),
  listBusinesses: (params) => request(`/api/businesses${toQuery(params)}`),
  facets: () => request("/api/businesses/facets"),
  updateBusiness: (placeId, patch) =>
    request(`/api/businesses/${encodeURIComponent(placeId)}`, { method: "PATCH", body: patch }),
};
