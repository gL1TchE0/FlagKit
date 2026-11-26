import { useFeature } from "../flagsmith";

/**
 * `maintenance_mode` (boolean kill-switch): full-screen lock over the
 * workspace. Sits *below* the DevTools drawer (z-40 vs z-50) so the drawer
 * stays usable while the app is locked.
 */
export default function MaintenanceOverlay() {
  const { enabled } = useFeature("maintenance_mode");
  if (!enabled) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="maintenance-title"
      className="animate-fade-in fixed inset-0 z-40 flex items-start justify-center bg-slate-950/80 p-6 pt-[12vh] backdrop-blur-md"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-2 [background-image:repeating-linear-gradient(45deg,#f59e0b_0_14px,#0f172a_14px_28px)]" />
      <div className="max-w-md rounded-2xl border border-amber-500/40 bg-slate-900/90 p-8 text-center shadow-2xl shadow-amber-500/10">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15 text-3xl">🚧</div>
        <h2 id="maintenance-title" className="text-2xl font-bold text-white">
          Scheduled maintenance
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-300">
          The workspace is temporarily locked while we make improvements. It will unlock automatically the moment
          the kill-switch is turned off. No refresh needed.
        </p>
        <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-amber-500/10 px-3 py-1 font-mono text-xs text-amber-300">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
          maintenance_mode = ON
        </p>
      </div>
    </div>
  );
}
