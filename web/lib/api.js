export const API_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

export function getToken() {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("buildos_token");
}

export function setToken(token) {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem("buildos_token", token);
  } else {
    window.localStorage.removeItem("buildos_token");
  }
}

export function getWsUrl(path) {
  const wsBase = API_URL.replace(/^http/, "ws");
  return `${wsBase}${path}`;
}

export function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}`, ...extra } : { ...extra };
}

export async function apiRequest(path, { method = "GET", body, isFormData = false } = {}) {
  const headers = isFormData
    ? authHeaders()
    : authHeaders(body !== undefined ? { "Content-Type": "application/json" } : {});

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
    });
  } catch {
    const isHosted =
      typeof window !== "undefined" &&
      !["localhost", "127.0.0.1"].includes(window.location.hostname);
    if (isHosted && API_URL.includes("localhost")) {
      throw new Error(
        "Backend API is not connected yet. Set NEXT_PUBLIC_API_URL in Netlify Environment Variables to your live backend URL and redeploy."
      );
    }
    throw new Error("Cannot reach BuildOS server. Please check your internet or backend server.");
  }

  if (res.status === 204) return null;

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message =
      (data && typeof data.detail === "string" && data.detail) ||
      `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function formatINR(amount) {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export function formatDateTime(value, lang = "en") {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString(lang === "ta" ? "ta-IN" : "en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return String(value);
  }
}

export function formatDate(value, lang = "en") {
  if (!value) return "—";
  try {
    return new Date(`${value}T00:00:00`).toLocaleDateString(
      lang === "ta" ? "ta-IN" : "en-IN",
      {
        day: "numeric",
        month: "short",
        year: "numeric",
      }
    );
  } catch {
    return String(value);
  }
}
