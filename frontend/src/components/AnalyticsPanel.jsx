import { useEffect, useState } from "react";
import { useFeature, useFlagDevTools } from "../flagsmith";
import { apiFetch } from "../lib/api";
import { humanizeKey } from "../lib/format";

const PLACEHOLDER_STATS = [
  { label: "Total tasks", value: "128" },
  { label: "Completed", value: "96" },
  { label: "Completion rate", value: "75%" },
  { label: "Active this week", value: "42" },
];

/**
 * Flattens the analytics response into `{label, value}` cards. The backend
 * contract only promises "MongoDB task stats", so we accept any object and
 * render its primitive fields (one level of nesting is flattened).
 */
function toStatCards(data) {
  if (!data || typeof data !== "object") return [];
  const cards = [];
  const visit = (obj, prefix) => {
    for (const [key, val] of Object.entries(obj)) {
      if (val === null || val === undefined) continue;
      const label = humanizeKey(prefix ? `${prefix} ${key}` : key);
      if (typeof val === "number") {
        const isRate = /rate|percent|pct|ratio/i.test(key);
        const shown = isRate && val <= 1 ? `${Math.round(val * 100)}%` : isRate ? `${Math.round(val)}%` : val.toLocaleString();
        cards.push({ label, value: shown });
      } else if (typeof val === "string" || typeof val === "boolean") {
        cards.push({ label, value: String(val) });
      } else if (Array.isArray(val)) {
        cards.push({ label, value: val.length.toLocaleString() });
      } else if (!prefix && typeof val === "object") {
        visit(val, key);
      }
    }
  };
  visit(data, "");
  return cards.slice(0, 8);
}

function StatCard({ label, value }) {
  return (
    <div className="animate-fade-in rounded-xl border border-white/10 bg-white/3 p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="accent-transition mt-2 truncate text-2xl font-bold text-(--accent)">{value}</p>
    </div>
  );
}

/**
 * `pro_analytics` (boolean): when ON fetch GET /api/analytics (protected by
 * requireFlag("pro_analytics") on the server); when OFF show a locked card.
 */
export default function AnalyticsPanel({ refreshKey }) {
  const { enabled, loading: flagsLoading } = useFeature("pro_analytics");
  const { activeUserId, users, setActiveUser } = useFlagDevTools();

  const [state, setState] = useState({ status: "idle", data: null, error: null });

  useEffect(() => {
    if (!enabled) {
      setState({ status: "idle", data: null, error: null });
      return;
    }
    // While switching users the old user's flags are still in state; wait for
    // the new evaluation so we don't hit the guard with a stale "ON".
    if (flagsLoading) return;
    const abort = new AbortController();
    setState((s) => ({ ...s, status: "loading", error: null }));
    apiFetch("/api/analytics", { params: { userId: activeUserId }, signal: abort.signal })
      .then((data) => setState({ status: "ready", data, error: null }))
      .catch((err) => {
        if (abort.signal.aborted) return;
        setState({ status: err.status === 403 ? "forbidden" : "error", data: null, error: err.message });
      });
    return () => abort.abort();
  }, [enabled, flagsLoading, activeUserId, refreshKey]);

  const proUser = users.find((u) => u.traits?.plan === "pro" && !u.traits?.betaTester) || users.find((u) => u.traits?.plan === "pro");
  const cards = toStatCards(state.data);

  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-6 shadow-xl shadow-black/20">
      <header className="mb-5 flex items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            Pro Analytics
            <span className="accent-transition rounded-md bg-[color-mix(in_oklab,var(--accent)_20%,transparent)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-(--accent)">
              Pro
            </span>
          </h2>
          <p className="mt-0.5 text-sm text-slate-400">MongoDB aggregate stats from GET /api/analytics</p>
        </div>
        <code className={`rounded-full px-2.5 py-1 font-mono text-[11px] ${enabled ? "bg-emerald-500/10 text-emerald-300" : "bg-slate-700/40 text-slate-400"}`}>
          pro_analytics: {enabled ? "ON" : "OFF"}
        </code>
      </header>

      {!enabled ? (
        // ---------- Locked state ----------
        <div className="relative min-h-50 overflow-hidden rounded-xl">
          <div aria-hidden className="pointer-events-none grid select-none grid-cols-2 gap-3 opacity-40 blur-[6px] lg:grid-cols-4">
            {PLACEHOLDER_STATS.map((s) => (
              <StatCard key={s.label} {...s} />
            ))}
          </div>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/40 p-4 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-lg">🔒</div>
            <p className="text-sm font-semibold text-white">
              {flagsLoading ? "Checking your plan…" : "Upgrade to Pro to unlock analytics"}
            </p>
            <p className="max-w-sm text-xs text-slate-400">
              Or enable <code className="font-mono text-slate-200">pro_analytics</code> in Flagsmith. Segment overrides on the{" "}
              <code className="font-mono text-slate-200">plan</code> trait unlock it per user.
            </p>
            {proUser && activeUserId !== proUser.id && (
              <button
                onClick={() => setActiveUser(proUser.id)}
                className="accent-transition mt-1 rounded-lg bg-(--accent) px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
              >
                Switch to {proUser.name}
              </button>
            )}
          </div>
        </div>
      ) : state.status === "loading" && !state.data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-22 animate-pulse rounded-xl bg-white/5" />
          ))}
        </div>
      ) : state.status === "forbidden" ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          The backend's <code className="font-mono">requireFlag("pro_analytics")</code> guard rejected this request ({state.error}). The server
          evaluates flags independently, so it may disagree for a moment while caches sync.
        </p>
      ) : state.status === "error" ? (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          Analytics unavailable: {state.error}
        </p>
      ) : cards.length ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cards.map((c) => (
            <StatCard key={c.label} {...c} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-slate-400">No analytics data yet.</p>
      )}
    </section>
  );
}
