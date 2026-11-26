import { useFeature } from "../flagsmith";

/**
 * `vip_banner` (string flag): animated announcement bar whose text is the
 * flag's remote value. Keyed on the value so every change replays the
 * slide-in animation – a visible cue that the update arrived live.
 */
export default function VipBanner() {
  const { enabled, value } = useFeature("vip_banner");
  if (!enabled) return null;

  const text = typeof value === "string" && value.trim() ? value : "Welcome!";

  return (
    <div className="overflow-hidden" role="status" aria-live="polite">
      <div
        key={text}
        className="animate-banner-in accent-transition relative flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-semibold text-white"
        style={{
          backgroundImage:
            "linear-gradient(90deg, color-mix(in oklab, var(--accent) 80%, black), var(--accent), color-mix(in oklab, var(--accent) 80%, black))",
          backgroundSize: "200% 100%",
        }}
      >
        <span className="absolute inset-0 animate-shimmer opacity-30 bg-[linear-gradient(110deg,transparent_30%,rgba(255,255,255,.6)_50%,transparent_70%)] bg-size-[200%_100%]" />
        <span aria-hidden className="relative">✦</span>
        <span className="relative">{text}</span>
        <code className="relative hidden rounded bg-black/20 px-1.5 py-0.5 font-mono text-[11px] font-normal sm:inline">vip_banner</code>
      </div>
    </div>
  );
}
