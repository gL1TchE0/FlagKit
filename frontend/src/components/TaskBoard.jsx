import { useCallback, useEffect, useState } from "react";
import { CONNECTION, useFlagDevTools } from "../flagsmith";
import { useAppConfig } from "../hooks/useAppConfig";
import { apiFetch } from "../lib/api";

const OFFLINE_STORAGE_KEY = "flagkit.offlineTasks";

/** Accepts either `[...]` or `{ tasks: [...] }` and normalises each task. */
function normalizeTasks(data) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.tasks) ? data.tasks : [];
  return list.map((t, i) => ({
    id: t._id ?? t.id ?? `task-${i}`,
    title: t.title ?? t.name ?? t.text ?? "Untitled task",
    completed: Boolean(t.completed ?? t.done),
    createdAt: t.createdAt ?? null,
  }));
}

function loadOfflineTasks() {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

/**
 * MongoDB task list (GET/POST /api/tasks) showcasing `app_config`:
 *   - `maxItems` caps task creation (enforced in the UI *and* by the backend)
 *   - `accentColor` themes the progress bar and buttons live
 * When the backend is unreachable, tasks live in localStorage instead.
 */
export default function TaskBoard({ onTasksChanged }) {
  const { activeUserId, status } = useFlagDevTools();
  const { maxItems } = useAppConfig();

  const [tasks, setTasks] = useState([]);
  const [mode, setMode] = useState("loading"); // "loading" | "api" | "offline"
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const backendLive = status === CONNECTION.LIVE_SSE;

  const loadTasks = useCallback(
    async (signal) => {
      try {
        const data = await apiFetch("/api/tasks", { params: { userId: activeUserId }, signal });
        setTasks(normalizeTasks(data));
        setMode("api");
      } catch (err) {
        if (signal?.aborted) return;
        setTasks(loadOfflineTasks());
        setMode("offline");
      }
    },
    [activeUserId],
  );

  // Reload on user switch, and whenever the backend (re)connects.
  useEffect(() => {
    const abort = new AbortController();
    loadTasks(abort.signal);
    return () => abort.abort();
  }, [loadTasks, backendLive]);

  const atLimit = tasks.length >= maxItems;
  const usedPct = maxItems > 0 ? Math.min(100, (tasks.length / maxItems) * 100) : 100;

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || atLimit) return;
    setSubmitting(true);
    setError(null);

    try {
      if (mode === "api") {
        await apiFetch("/api/tasks", { method: "POST", body: { title: trimmed, userId: activeUserId } });
        await loadTasks();
      } else {
        const next = [...tasks, { id: `local-${Date.now()}`, title: trimmed, completed: false, createdAt: new Date().toISOString() }];
        setTasks(next);
        localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify(next));
      }
      setTitle("");
      onTasksChanged?.();
    } catch (err) {
      // Surfaces the backend's own maxItems enforcement message (e.g. 403/422).
      setError(err.status ? err.message : "Could not reach the backend. Try again in a moment.");
    } finally {
      setSubmitting(false);
    }
  }

  function clearOfflineTasks() {
    localStorage.removeItem(OFFLINE_STORAGE_KEY);
    setTasks([]);
    setError(null);
    onTasksChanged?.();
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-6 shadow-xl shadow-black/20">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Tasks</h2>
          <p className="mt-0.5 text-sm text-slate-400">
            {mode === "offline" ? "Offline sandbox: saved in this browser only" : "Stored in MongoDB via /api/tasks"}
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 font-mono text-[11px] ${
            mode === "api" ? "bg-emerald-500/10 text-emerald-300" : mode === "offline" ? "bg-amber-500/10 text-amber-300" : "bg-slate-700/40 text-slate-400"
          }`}
        >
          {mode === "api" ? "MongoDB" : mode === "offline" ? "localStorage" : "loading…"}
        </span>
      </header>

      {/* Limit meter driven by app_config.maxItems */}
      <div className="mt-5">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-slate-400">
            <code className="font-mono text-slate-300">app_config.maxItems</code> limit
          </span>
          <span className={`font-mono ${atLimit ? "text-rose-300" : "text-slate-300"}`}>
            {tasks.length} / {maxItems}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-white/5">
          <div
            className="accent-transition h-full rounded-full transition-[width] duration-500"
            style={{ width: `${usedPct}%`, backgroundColor: atLimit ? "#f43f5e" : "var(--accent)" }}
          />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 flex gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={atLimit || mode === "loading"}
          placeholder={atLimit ? "Task limit reached" : "What needs doing?"}
          maxLength={120}
          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-(--accent) focus:outline-none focus:ring-2 focus:ring-[color-mix(in_oklab,var(--accent)_35%,transparent)] disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={atLimit || submitting || !title.trim() || mode === "loading"}
          className="accent-transition rounded-lg bg-(--accent) px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-[color-mix(in_oklab,var(--accent)_30%,transparent)] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {submitting ? "Adding…" : "Add task"}
        </button>
      </form>

      {atLimit && (
        <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          You've hit the limit of {maxItems} tasks set by <code className="font-mono">app_config</code>. Raise{" "}
          <code className="font-mono">maxItems</code> in Flagsmith and this unlocks instantly.
        </p>
      )}
      {error && <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}

      <ul className="mt-5 space-y-2">
        {tasks.length === 0 && mode !== "loading" && (
          <li className="rounded-lg border border-dashed border-white/10 px-4 py-8 text-center text-sm text-slate-500">
            No tasks yet. Add one above.
          </li>
        )}
        {tasks.map((task) => (
          <li key={task.id} className="animate-fade-in flex items-center gap-3 rounded-lg border border-white/5 bg-white/3 px-4 py-3">
            <span
              className={`accent-transition flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                task.completed ? "border-(--accent) bg-(--accent)" : "border-(--accent)"
              }`}
            />
            <span className={`flex-1 truncate text-sm ${task.completed ? "text-slate-500 line-through" : "text-slate-200"}`}>{task.title}</span>
            {task.createdAt && (
              <time className="hidden font-mono text-[11px] text-slate-500 sm:block">{new Date(task.createdAt).toLocaleTimeString()}</time>
            )}
          </li>
        ))}
      </ul>

      {mode === "offline" && tasks.length > 0 && (
        <button onClick={clearOfflineTasks} className="mt-4 text-xs text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline">
          Clear offline tasks
        </button>
      )}
    </section>
  );
}
