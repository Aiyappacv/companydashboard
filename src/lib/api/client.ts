export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000/api/v1";

let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (!headers.has("Content-Type") && init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  if (res.status === 401) {
    // try refresh once
    const refreshed = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    if (refreshed.ok) {
      const data = await refreshed.json();
      accessToken = data.accessToken;
      const retryHeaders = new Headers(init.headers || {});
      if (!retryHeaders.has("Content-Type") && init.body && !(init.body instanceof FormData)) {
        retryHeaders.set("Content-Type", "application/json");
      }
      if (accessToken) retryHeaders.set("Authorization", `Bearer ${accessToken}`);
      const retry = await fetch(`${API_BASE}${path}`, { ...init, headers: retryHeaders, credentials: "include" });
      if (!retry.ok) throw await toApiError(retry);
      if (retry.status === 204) return undefined as T;
      return retry.json() as Promise<T>;
    }
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export type DownloadedFile = { blob: Blob; filename: string | null };

function filenameFromResponse(res: Response): string | null {
  const disposition = res.headers.get("Content-Disposition") || "";
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      return utf8[1];
    }
  }
  const quoted = /filename="?([^";]+)"?/i.exec(disposition);
  return quoted?.[1] ?? null;
}

async function fetchWithAuth(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  if (res.status !== 401) return res;
  const refreshed = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    credentials: "include",
  });
  if (!refreshed.ok) return res;
  const data = await refreshed.json();
  accessToken = data.accessToken;
  const retryHeaders = new Headers(init.headers || {});
  if (accessToken) retryHeaders.set("Authorization", `Bearer ${accessToken}`);
  return fetch(`${API_BASE}${path}`, { ...init, headers: retryHeaders, credentials: "include" });
}

/**
 * Fetch an authenticated binary response (for example an .xlsx export).
 * Uses the same token refresh flow as ``apiFetch`` and reads the download
 * filename returned by the backend via Content-Disposition.
 */
export async function apiFetchBlob(path: string, init: RequestInit = {}): Promise<DownloadedFile> {
  const res = await fetchWithAuth(path, init);
  if (!res.ok) throw await toApiError(res);
  const blob = await res.blob();
  return { blob, filename: filenameFromResponse(res) };
}

async function toApiError(res: Response) {
  let body: unknown = null;
  try { body = await res.json(); } catch {}
  const message =
    typeof body === "object" && body !== null && "error" in body && typeof (body as { error?: { message?: string } }).error?.message === "string"
      ? (body as { error: { message: string } }).error.message
      : typeof body === "object" && body !== null && "detail" in body && typeof (body as { detail?: string }).detail === "string"
        ? (body as { detail: string }).detail
        : `Request failed (${res.status})`;
  const err = new Error(message) as Error & { status?: number; body?: unknown };
  err.status = res.status;
  err.body = body;
  return err;
}
