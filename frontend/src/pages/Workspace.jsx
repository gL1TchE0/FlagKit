import { useState } from "react";
import { CONNECTION, useFeature, useFlagDevTools } from "../flagsmith";
import { useAccentColorVariable, useAppConfig } from "../hooks/useAppConfig";
import VipBanner from "../components/VipBanner";
import AnalyticsPanel from "../components/AnalyticsPanel";
import TaskBoard from "../components/TaskBoard";
import MaintenanceOverlay from "../components/MaintenanceOverlay";

function RemoteConfigCard() {
  const { maxItems, accentColor, source } = useAppConfig();
  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-6 shadow-xl shadow-black/20">
      <h2 className="text-lg font-semibold text-white">Remote config</h2>
      <p className="mt-0.5 text-sm text-slate-400">
        Live <code className="font-mono text-slate-300">app_config</code> JSON payload
      </p>
      <dl className="mt-5 space-y-3 text-sm">
        <div className="flex items-center justify-between rounded-lg bg-white/3 px-3 py-2.5">
          <dt className="text-slate-400">accentColor</dt>
          <dd className="flex items-center gap-2 font-mono text-slate-200">
            <span className="accent-transition h-4 w-4 rounded-md bg-(--accent) ring-1 ring-white/20" />
            {accentColor}
          </dd>
        </div>
        <div className="flex items-center justify-between rounded-lg bg-white/3 px-3 py-2.5">
          <dt className="text-slate-400">maxItems</dt>
          <dd className="font-mono text-slate-200">{maxItems}</dd>
        </div>
        <div className="flex items-center justify-between rounded-lg bg-white/3 px-3 py-2.5">
          <dt className="text-slate-400">source</dt>
          <dd className="font-mono text-xs text-slate-300">{source}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Edit the value in Flagsmith and watch the colour and task limit change without a reload.
      </p>
    </section>
  );
}

function IdentityChip() {
  const { activeUser, status } = useFlagDevTools();
  const plan = activeUser.traits?.plan;
  const live = status === CONNECTION.LIVE_SSE;
  return (
    <div className="flex items-center gap-3">
      <span
        className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium sm:inline-flex ${
          live ? "bg-emerald-500/10 text-emerald-300" : "bg-amber-500/10 text-amber-300"
        }`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${live ? "animate-pulse bg-emerald-400" : "bg-amber-400"}`} />
        {live ? "Live" : "Offline defaults"}
      </span>
      <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 pl-1 pr-3">
        <span className="accent-transition flex h-7 w-7 items-center justify-center rounded-full bg-(--accent) text-xs font-bold text-white">
          {activeUser.name?.[0] ?? "?"}
        </span>
        <span className="text-sm text-slate-200">{activeUser.name}</span>
        {plan && (
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${plan === "pro" ? "bg-violet-500/20 text-violet-300" : "bg-slate-600/40 text-slate-300"}`}>
            {plan}
          </span>
        )}
        {activeUser.traits?.betaTester && <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-300">beta</span>}
      </div>
    </div>
  );
}

/**
 * The SaaS sandbox: a small task/analytics workspace where each of the four
 * flags in shared/flags.schema.json visibly drives part of the UI.
 */
export default function Workspace() {
  const { accentColor } = useAppConfig();
  useAccentColorVariable(accentColor);

  const { enabled: maintenance } = useFeature("maintenance_mode");
  // Bumped when tasks change so analytics re-fetch fresh MongoDB stats.
  const [tasksVersion, setTasksVersion] = useState(0);

  return (
    <>
      {/* `inert` keeps keyboard focus out of the app while it's locked. */}
      <div inert={maintenance || undefined} className="min-h-screen pb-[420px]">
        <VipBanner />

        <header className="border-b border-white/5 bg-slate-950/70 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
            <div className="flex items-center gap-3">
              <div className="accent-transition flex h-9 w-9 items-center justify-center rounded-xl bg-(--accent) shadow-lg shadow-[color-mix(in_oklab,var(--accent)_40%,transparent)]">
                <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M6 3v18" />
                  <path d="M7 4h11l-3 4 3 4H7" fill="currentColor" />
                </svg>
              </div>
              <div>
                <p className="text-sm font-bold leading-tight text-white">FlagKit MERN</p>
                <p className="text-xs leading-tight text-slate-500">Sandbox workspace</p>
              </div>
            </div>
            <IdentityChip />
          </div>
        </header>

        <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Good to see you<span className="accent-transition text-(--accent)">.</span>
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Every panel on this page is controlled by a self-hosted Flagsmith flag. Toggle one and watch it update here in milliseconds.
            </p>
          </div>

          <AnalyticsPanel refreshKey={tasksVersion} />

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <TaskBoard onTasksChanged={() => setTasksVersion((v) => v + 1)} />
            </div>
            <RemoteConfigCard />
          </div>
        </main>
      </div>

      <MaintenanceOverlay />
    </>
  );
}
