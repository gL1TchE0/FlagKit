// Central runtime config. Vite only exposes env vars prefixed with VITE_.
export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:4000").replace(/\/+$/, "");

// How long to wait on a REST call before treating the backend as unreachable.
export const REQUEST_TIMEOUT_MS = 4000;

// Self-hosted Flagsmith dashboard (linked from the DevTools drawer).
export const FLAGSMITH_DASHBOARD_URL = import.meta.env.VITE_FLAGSMITH_URL || "http://localhost:8000";
