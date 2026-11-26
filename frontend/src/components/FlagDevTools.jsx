/**
 * Flagsmith DevTools drawer: a collapsible panel pinned to the bottom of the
 * screen (z-50, above the maintenance overlay) that shows:
 *   - connection badge (LIVE_SSE / OFFLINE_FALLBACK / CONNECTING)
 *   - every flag with an ON/OFF pill and live value preview
 *   - the Webhook -> SSE event stream with propagation latency in ms
 *   - a MongoDB user identity switcher that re-evaluates flags per user
 */
import { useEffect, useState } from "react";
import { CONNECTION, FLAG_SCHEMA, useFlagDevTools } from "../flagsmith";
import { ANONYMOUS_USER } from "../flagsmith/fallbackUsers";
import { API_URL, FLAGSMITH_DASHBOARD_URL } from "../config";
import { formatClock, previewValue } from "../lib/format";

const OPEN_STORAGE_KEY = "flagkit.devtoolsOpen";
const FLASH_MS = 1600;

function ConnectionBadge({ status }) {
  const styles = {
    [CONNECTION.LIVE_SSE]: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40",
    [CONNECTION.OFFLINE_FALLBACK]: "bg-amber-500/15 text-amber-300 ring-amber-500/40",
    [CONNECTION.CONNECTING]: "bg-slate-500/15 text-slate-300 ring-slate-500/40",
  };
  const dot = {
    [CONNECTION.LIVE_SSE]: "bg-emerald-400 animate-pulse",
    [CONNECTION.OFFLINE_FALLBACK]: "bg-amber-400",
    [CONNECTION.CONNECTING]: "bg-slate-400 animate-pulse",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ${styles[status]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot[status]}`} />
      {status}
    </span>
  );
}

function latencyClass(ms) {
  if (ms === null || ms === undefined) return "text-slate-500";
  if (ms < 50) return "text-emerald-300";
  if (ms < 250) return "text-amber-300";
  return "text-rose-300";
}

function Panel({ title, right, children, className = "" }) {
  return (
    <section className={`flex min-h-0 flex-col rounded-lg border border-white/10 bg-slate-900/70 ${className}`}>
      <header className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title}</h3>
        {right}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </section>
  );
}

function FlagsTable({ flags, changedAt }) {
  // Re-render periodically so the "just changed" highlight expires cleanly.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const now = Date.now();

  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 bg-slate-900 text-[10px] uppercase tracking-wider text-slate-500">
        <tr>
          <th className="px-3 py-2 font-medium">Flag</th>
          <th className="px-3 py-2 font-medium">State</th>
          <th className="px-3 py-2 font-medium">Value</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries(flags).map(([name, flag]) => {
          const recentlyChanged = changedAt[name] && now - changedAt[name] < FLASH_MS;
          const type = FLAG_SCHEMA[name]?.type ?? "unknown";
          return (
            <tr
              key={`${name}-${changedAt[name] ?? 0}`}
              className={`border-t border-white/5 align-top ${recentlyChanged ? "animate-flash" : ""}`}
              title={FLAG_SCHEMA[name]?.description}
            >
              <td className="px-3 py-2">
                <div className="font-mono text-slate-200">{name}</div>
                <div className="text-[10px] text-slate-500">{type}</div>
              </td>
              <td className="px-3 py-2">
                <span
                  className={`inline-block rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                    flag.enabled ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-600/30 text-slate-400"
                  }`}
                >
                  {flag.enabled ? "ON" : "OFF"}
                </span>
              </td>
              <td className="max-w-[16rem] px-3 py-2">
                <code className="block truncate font-mono text-[11px] text-sky-200" title={previewValue(flag.value)}>
                  {previewValue(flag.value)}
                </code>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function EventStream({ eventLog }) {
  if (!eventLog.length) {
    return (
      <p className="px-3 py-6 text-center text-xs leading-relaxed text-slate-500">
        Waiting for events. Toggle a flag in Flagsmith and the webhook arrives here over SSE.
      </p>
    );
  }
  return (
    <ol className="divide-y divide-white/5 font-mono text-[11px]">
      {eventLog.map((evt) => (
        <li key={evt.id} className="animate-fade-in flex items-center gap-2 px-3 py-1.5">
          <span className="text-slate-500">{formatClock(evt.receivedAt)}</span>
          <span
            className={`rounded px-1 text-[10px] ${
              evt.trigger === "webhook" ? "bg-violet-500/20 text-violet-300" : "bg-slate-600/30 text-slate-400"
            }`}
          >
            {evt.trigger}
          </span>
          <span className="min-w-0 flex-1 truncate text-slate-200" title={evt.changedFlags.join(", ")}>
            {evt.changedFlag ?? <span className="text-slate-500">no change</span>}
            {evt.changedFlags.length > 1 && <span className="text-slate-500"> +{evt.changedFlags.length - 1}</span>}
          </span>
          <span className={`tabular-nums ${latencyClass(evt.latencyMs)}`}>{evt.latencyMs !== null ? `${evt.latencyMs}ms` : "—"}</span>
        </li>
      ))}
    </ol>
  );
}

function UserSwitcher({ users, usersSource, activeUserId, setActiveUser }) {
  const options = [ANONYMOUS_USER, ...users];
  return (
    <ul className="space-y-1 p-2" role="radiogroup" aria-label="Active user identity">
      {options.map((user) => {
        const selected = (user.id ?? null) === (activeUserId ?? null);
        return (
          <li key={user.id ?? "anonymous"}>
            <button
              role="radio"
              aria-checked={selected}
              onClick={() => setActiveUser(user.id)}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition ${
                selected ? "bg-[color-mix(in_oklab,var(--accent)_22%,transparent)] text-white ring-1 ring-(--accent)" : "text-slate-300 hover:bg-white/5"
              }`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${selected ? "bg-(--accent)" : "bg-slate-600"}`} />
              <span className="flex-1 truncate">{user.name}</span>
              {user.traits?.plan && <span className="font-mono text-[10px] text-slate-400">{user.traits.plan}</span>}
              {user.traits?.betaTester && <span className="font-mono text-[10px] text-sky-300">β</span>}
            </button>
          </li>
        );
      })}
      <li className="px-2 pt-1 text-[10px] text-slate-500">{usersSource === "api" ? "Loaded from MongoDB · GET /api/users" : "Local fallback list (backend offline)"}</li>
    </ul>
  );
}

export default function FlagDevTools() {
  const {
    flags,
    status,
    source,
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
  } = useFlagDevTools();

  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_STORAGE_KEY) !== "false";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(OPEN_STORAGE_KEY, String(open));
    } catch {
      /* ignore */
    }
  }, [open]);

  const lastWebhook = eventLog.find((e) => e.trigger === "webhook" && e.latencyMs !== null);
  const enabledCount = Object.values(flags).filter((f) => f.enabled).length;

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 text-slate-200">
      <div className="mx-auto max-w-7xl px-2 sm:px-4">
        <div className="overflow-hidden rounded-t-xl border border-b-0 border-white/15 bg-slate-950/95 shadow-[0_-10px_40px_rgba(0,0,0,.5)] backdrop-blur-xl">
          {/* ---------- Collapsed bar (always visible) ---------- */}
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="flag-devtools-body"
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-white/3"
          >
            <span className="accent-transition flex h-6 w-6 items-center justify-center rounded-md bg-(--accent) text-[11px] font-bold text-white">⚑</span>
            <span className="text-sm font-semibold">Flagsmith DevTools</span>
            <ConnectionBadge status={status} />
            <span className="hidden text-xs text-slate-400 md:inline">
              {enabledCount}/{Object.keys(flags).length} flags on · as <span className="text-slate-200">{activeUser.name}</span>
            </span>
            {lastWebhook && (
              <span className={`hidden font-mono text-xs md:inline ${latencyClass(lastWebhook.latencyMs)}`}>
                last webhook → UI: {lastWebhook.latencyMs}ms
              </span>
            )}
            <span className="ml-auto text-slate-400">
              <svg viewBox="0 0 20 20" className={`h-4 w-4 transition-transform ${open ? "" : "rotate-180"}`} fill="currentColor">
                <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
              </svg>
            </span>
          </button>

          {/* ---------- Expanded body ---------- */}
          {open && (
            <div id="flag-devtools-body" className="border-t border-white/10 p-3">
              <div className="grid h-[min(42vh,340px)] gap-3 overflow-auto lg:grid-cols-[1.35fr_1.1fr_0.85fr] lg:overflow-hidden">
                <Panel
                  title="Flags"
                  right={
                    <span className="font-mono text-[10px] text-slate-500">
                      source: <span className="text-slate-300">{source}</span> · {formatClock(evaluatedAt)}
                    </span>
                  }
                >
                  <FlagsTable flags={flags} changedAt={changedAt} />
                </Panel>

                <Panel
                  title="Webhook → SSE event stream"
                  right={
                    eventLog.length > 0 && (
                      <button onClick={clearEventLog} className="text-[10px] text-slate-500 hover:text-slate-300">
                        clear ({eventLog.length})
                      </button>
                    )
                  }
                >
                  <EventStream eventLog={eventLog} />
                </Panel>

                <div className="flex min-h-0 flex-col gap-3">
                  <Panel title="MongoDB user identity" className="flex-1">
                    <UserSwitcher users={users} usersSource={usersSource} activeUserId={activeUserId} setActiveUser={setActiveUser} />
                  </Panel>
                  <div className="space-y-1.5 rounded-lg border border-white/10 bg-slate-900/70 p-3 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">API</span>
                      <code className="truncate font-mono text-slate-300">{API_URL}</code>
                    </div>
                    {status === CONNECTION.OFFLINE_FALLBACK && (
                      <p className="text-amber-300/90" title={lastError ?? ""}>
                        Using schema defaults. Retry #{retryAttempt} scheduled.
                      </p>
                    )}
                    <div className="flex gap-2 pt-1">
                      <button onClick={reconnect} className="flex-1 rounded-md bg-white/5 px-2 py-1 text-slate-300 hover:bg-white/10">
                        Reconnect
                      </button>
                      <a
                        href={FLAGSMITH_DASHBOARD_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-1 rounded-md bg-white/5 px-2 py-1 text-center text-slate-300 hover:bg-white/10"
                      >
                        Open Flagsmith ↗
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
