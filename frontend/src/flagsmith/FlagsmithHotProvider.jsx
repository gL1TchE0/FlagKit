/**
 * <FlagsmithHotProvider>
 *
 * Keeps React in sync with the Express flag hub with zero polling:
 *
 *   1. REST snapshot   GET /api/flags?userId=...         (fast first paint)
 *   2. Live stream     GET /api/flags/stream?userId=...  (EventSource / SSE)
 *      Every `flag_update` event replaces the flag state, records the
 *      webhook -> browser propagation latency and is appended to the event log.
 *   3. Offline mode    If the backend is unreachable or the stream drops, flags
 *      fall back to shared/flags.schema.json defaults, status becomes
 *      OFFLINE_FALLBACK, and the stream is retried with exponential backoff.
 *
 * Changing the active user tears everything down and reconnects so flags are
 * re-evaluated against that MongoDB user's traits (identity segmentation).
 */
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, apiUrl } from "../lib/api";
import { getDefaultFlags, normalizeFlags } from "./schemaDefaults";
import { ANONYMOUS_USER, FALLBACK_USERS } from "./fallbackUsers";

export const CONNECTION = Object.freeze({
  CONNECTING: "CONNECTING",
  LIVE_SSE: "LIVE_SSE",
  OFFLINE_FALLBACK: "OFFLINE_FALLBACK",
});

export const SOURCE = Object.freeze({
  LOCAL_CACHE: "local_cache", // REST snapshot evaluated from the backend's local-eval cache
  LIVE_SSE: "live_sse", // pushed over the SSE stream
  OFFLINE_FALLBACK: "offline_fallback", // schema defaults (backend or Flagsmith unreachable)
});

const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];
const MAX_LOG_ENTRIES = 100;
const ACTIVE_USER_STORAGE_KEY = "flagkit.activeUserId";

export const FlagsmithContext = createContext(null);

/** Names of flags whose enabled/value differ between two flag maps. */
function diffFlags(prev, next) {
  const names = new Set([...Object.keys(prev || {}), ...Object.keys(next || {})]);
  return [...names].filter((n) => JSON.stringify(prev?.[n]) !== JSON.stringify(next?.[n]));
}

function readStoredUserId() {
  try {
    return localStorage.getItem(ACTIVE_USER_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function FlagsmithHotProvider({ children, initialUserId }) {
  const [activeUserId, setActiveUserId] = useState(() => initialUserId ?? readStoredUserId());
  const [flags, setFlags] = useState(getDefaultFlags);
  const [source, setSource] = useState(SOURCE.OFFLINE_FALLBACK);
  const [status, setStatus] = useState(CONNECTION.CONNECTING);
  const [loading, setLoading] = useState(true);
  const [evaluatedAt, setEvaluatedAt] = useState(null);
  const [lastError, setLastError] = useState(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [eventLog, setEventLog] = useState([]);
  const [changedAt, setChangedAt] = useState({}); // { flagName: ms } for UI highlight
  const [users, setUsers] = useState(FALLBACK_USERS);
  const [usersSource, setUsersSource] = useState("fallback");
  const [connectNonce, setConnectNonce] = useState(0);

  // Mirror of `flags` so event handlers can diff without stale closures.
  const flagsRef = useRef(flags);
  const applyFlags = useCallback((next) => {
    const changed = diffFlags(flagsRef.current, next);
    flagsRef.current = next;
    setFlags(next);
    if (changed.length) {
      const now = Date.now();
      setChangedAt((prev) => ({ ...prev, ...Object.fromEntries(changed.map((n) => [n, now])) }));
    }
    return changed;
  }, []);

  // ---- Persist the chosen identity across reloads --------------------------
  useEffect(() => {
    try {
      if (activeUserId) localStorage.setItem(ACTIVE_USER_STORAGE_KEY, activeUserId);
      else localStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
    } catch {
      /* storage unavailable (private mode) – not critical */
    }
  }, [activeUserId]);

  // ---- REST snapshot + SSE stream (re-run on user switch / manual reconnect)
  useEffect(() => {
    let disposed = false;
    let eventSource = null;
    let retryTimer = null;
    let attempt = 0;
    let gotLiveEvent = false; // once SSE has delivered, ignore a late REST snapshot
    const abort = new AbortController();

    setLoading(true);
    setStatus(CONNECTION.CONNECTING);
    setRetryAttempt(0);

    const goOffline = (reason) => {
      if (disposed) return;
      applyFlags(getDefaultFlags());
      setSource(SOURCE.OFFLINE_FALLBACK);
      setStatus(CONNECTION.OFFLINE_FALLBACK);
      setEvaluatedAt(Date.now());
      setLastError(reason);
      setLoading(false);
    };

    // 1) REST snapshot for a fast first paint.
    apiFetch("/api/flags", { params: { userId: activeUserId }, signal: abort.signal })
      .then((data) => {
        if (disposed || gotLiveEvent) return;
        applyFlags(normalizeFlags(data?.flags));
        setSource(data?.source || SOURCE.LOCAL_CACHE);
        setEvaluatedAt(data?.evaluatedAt ?? Date.now());
        setLoading(false);
      })
      .catch((err) => {
        if (disposed || abort.signal.aborted || gotLiveEvent) return;
        goOffline(`GET /api/flags failed: ${err.message}`);
      });

    // 2) Live SSE stream.
    const handleFlagUpdate = (event) => {
      const receivedAt = Date.now();
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch {
        console.warn("[FlagKit] Ignoring malformed flag_update payload", event.data);
        return;
      }
      gotLiveEvent = true;

      const changedFlags = applyFlags(normalizeFlags(payload.flags));
      const serverTimestamp = typeof payload.serverTimestamp === "number" ? payload.serverTimestamp : null;
      const latencyMs = serverTimestamp !== null ? Math.max(0, receivedAt - serverTimestamp) : null;

      setSource(SOURCE.LIVE_SSE);
      setStatus(CONNECTION.LIVE_SSE);
      setEvaluatedAt(serverTimestamp ?? receivedAt);
      setLastError(null);
      setLoading(false);

      setEventLog((log) =>
        [
          {
            id: `${receivedAt}-${Math.random().toString(36).slice(2, 8)}`,
            receivedAt,
            serverTimestamp,
            latencyMs,
            trigger: payload.trigger || "unknown",
            changedFlag: payload.changedFlag || changedFlags[0] || null,
            changedFlags,
            userId: activeUserId,
          },
          ...log,
        ].slice(0, MAX_LOG_ENTRIES),
      );
    };

    const connect = () => {
      if (disposed) return;
      eventSource = new EventSource(apiUrl("/api/flags/stream", { userId: activeUserId }));

      eventSource.onopen = () => {
        attempt = 0;
        setRetryAttempt(0);
        setStatus(CONNECTION.LIVE_SSE);
        setLastError(null);
      };

      eventSource.addEventListener("flag_update", handleFlagUpdate);

      // EventSource gives no detail on errors. We close it ourselves (a non-200
      // response would otherwise leave it permanently CLOSED) and retry with
      // backoff; the server's initial flag_update restores live state.
      eventSource.onerror = () => {
        eventSource?.close();
        eventSource = null;
        if (disposed) return;
        gotLiveEvent = false;
        goOffline("SSE stream disconnected – using shared/flags.schema.json defaults");
        const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
        attempt += 1;
        setRetryAttempt(attempt);
        retryTimer = setTimeout(connect, delay);
      };
    };
    connect();

    return () => {
      disposed = true;
      abort.abort();
      clearTimeout(retryTimer);
      eventSource?.close();
    };
  }, [activeUserId, connectNonce, applyFlags]);

  // ---- Demo users for the identity switcher --------------------------------
  // Fetched on mount, and again once the stream goes live in case the backend
  // came up after the page loaded.
  const backendLive = status === CONNECTION.LIVE_SSE;
  useEffect(() => {
    if (usersSource === "api") return;
    const abort = new AbortController();
    apiFetch("/api/users", { signal: abort.signal })
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.users;
        if (Array.isArray(list) && list.length) {
          setUsers(list.map((u) => ({ ...u, id: u.id ?? u._id })));
          setUsersSource("api");
        }
      })
      .catch(() => {
        /* keep the local fallback list */
      });
    return () => abort.abort();
  }, [backendLive, usersSource]);

  // ---- Public actions -------------------------------------------------------
  // `loading` is flipped in the same batched update as the user/nonce change.
  // Child effects run before this provider's effects, so without this a
  // consumer could act on (new user + previous user's flags + loading=false).
  const activeUserIdRef = useRef(activeUserId);
  activeUserIdRef.current = activeUserId;
  const setActiveUser = useCallback((userOrId) => {
    const id = (userOrId && typeof userOrId === "object" ? userOrId.id : userOrId) || null;
    if (id === activeUserIdRef.current) return;
    setLoading(true);
    setActiveUserId(id);
  }, []);

  const reconnect = useCallback(() => {
    setLoading(true);
    setConnectNonce((n) => n + 1);
  }, []);
  const clearEventLog = useCallback(() => setEventLog([]), []);

  const activeUser = useMemo(
    () => (activeUserId ? users.find((u) => u.id === activeUserId) || { ...ANONYMOUS_USER, id: activeUserId, name: activeUserId } : ANONYMOUS_USER),
    [activeUserId, users],
  );

  const value = useMemo(
    () => ({
      flags,
      source,
      status,
      loading,
      evaluatedAt,
      lastError,
      retryAttempt,
      eventLog,
      changedAt,
      users,
      usersSource,
      activeUser,
      activeUserId,
      setActiveUser,
      reconnect,
      clearEventLog,
    }),
    [flags, source, status, loading, evaluatedAt, lastError, retryAttempt, eventLog, changedAt, users, usersSource, activeUser, activeUserId, setActiveUser, reconnect, clearEventLog],
  );

  return <FlagsmithContext.Provider value={value}>{children}</FlagsmithContext.Provider>;
}
