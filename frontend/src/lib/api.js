import { API_URL, REQUEST_TIMEOUT_MS } from "../config";

/** Error carrying the HTTP status + parsed JSON body (if any). */
export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** Builds `${API_URL}${path}?a=b`, skipping null/undefined/empty params. */
export function apiUrl(path, params = {}) {
  const url = new URL(API_URL + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, value);
  }
  return url.toString();
}

/**
 * fetch() wrapper with a timeout and JSON handling.
 * Network failures / timeouts throw ApiError with status 0.
 */
export async function apiFetch(path, { params, method = "GET", body, signal, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("Timeout", "TimeoutError")), timeoutMs);
  const onOuterAbort = () => controller.abort(signal.reason);
  signal?.addEventListener("abort", onOuterAbort);

  try {
    const res = await fetch(apiUrl(path, params), {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const message = (data && (data.error || data.message)) || `Request failed (${res.status})`;
      throw new ApiError(message, res.status, data);
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (signal?.aborted) throw err; // caller cancelled: propagate untouched
    throw new ApiError("Backend unreachable", 0, null);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onOuterAbort);
  }
}
