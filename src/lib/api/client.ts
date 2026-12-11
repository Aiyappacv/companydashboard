const LOCAL_API_BASE = "http://localhost:8000/api/v1";
const SAME_ORIGIN_API_BASE = "/api/v1";

function resolveApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
  const isProductionBuild = process.env.NODE_ENV === "production";

  if (configured) {
    const isRelativePath = configured.startsWith("/");
    const isHttpUrl = /^https?:\/\/[^\s/]+/i.test(configured);
    const isLocalhost = /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(?:\/|$)/i.test(
      configured,
    );

    if (!isRelativePath && !isHttpUrl) {
      console.error(
        "NEXT_PUBLIC_API_URL is not a valid URL or path. Expected something like https://api.example.com/api/v1 or /api/v1. Falling back to same-origin /api/v1.",
      );
    } else if (isProductionBuild && isLocalhost) {
      console.error(
        "NEXT_PUBLIC_API_URL points to localhost in a production build. Falling back to same-origin /api/v1.",
      );
    } else {
      return configured;
    }
  }

  // Local development fallback only.
  if (!isProductionBuild) return LOCAL_API_BASE;

  // Production must never fall back to a dead host. Same-origin /api/v1 keeps
  // working with the Vercel Services rewrite to the FastAPI backend.
  return SAME_ORIGIN_API_BASE;
}

export const API_BASE = resolveApiBase();

let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export type AuthSession = {
  accessToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: "SUPERUSER" | "ADMIN" | "VIEWER";
    employeeId: string | null;
    permissions: string[];
  };
};

async function requestRefresh(): Promise<AuthSession | null> {
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    if (!res.ok) {
      setAccessToken(null);
      return null;
    }
    const data = (await res.json()) as AuthSession;
    setAccessToken(data.accessToken ?? null);
    return data;
  } catch {
    setAccessToken(null);
    return null;
  }
}

/**
 * Refreshes the access token using the HttpOnly refresh cookie.
 * Used by AuthProvider bootstrap and by 401 retries.
 */
export async function refreshSession(): Promise<AuthSession | null> {
  return requestRefresh();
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
    const refreshed = await requestRefresh();
    if (refreshed?.accessToken) {
      const retryHeaders = new Headers(init.headers || {});
      if (!retryHeaders.has("Content-Type") && init.body && !(init.body instanceof FormData)) {
        retryHeaders.set("Content-Type", "application/json");
      }
      retryHeaders.set("Authorization", `Bearer ${refreshed.accessToken}`);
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
  const refreshed = await requestRefresh();
  if (!refreshed?.accessToken) return res;
  const retryHeaders = new Headers(init.headers || {});
  retryHeaders.set("Authorization", `Bearer ${refreshed.accessToken}`);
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
