/** A light bulb drawn in SVG. `on` lights it up; colours fade via CSS. */
export default function Bulb({ on }) {
  return (
    <svg className={`bulb ${on ? "on" : "off"}`} viewBox="0 0 160 220" role="img" aria-label={on ? "Light on" : "Light off"}>
      <defs>
        <radialGradient id="glow">
          <stop offset="0%" stopColor="#fde68a" stopOpacity="0.9" />
          <stop offset="60%" stopColor="#fbbf24" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#fbbf24" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="halo" cx="80" cy="78" r="78" fill="url(#glow)" />
      <path className="glass" d="M80 22a50 50 0 0 1 29 90c-7 6-10 12-10 20H61c0-8-3-14-10-20a50 50 0 0 1 29-90z" />
      <path className="filament" d="M66 128l6-34 8 14 8-14 6 34" />
      <g className="base">
        <rect x="60" y="134" width="40" height="10" rx="3" />
        <rect x="62" y="146" width="36" height="10" rx="3" />
        <rect x="64" y="158" width="32" height="10" rx="3" />
        <path d="M70 170h20l-4 10h-12z" />
      </g>
    </svg>
  );
}
