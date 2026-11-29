/** A light bulb drawn in SVG. Toggle the "on"/"off" class to light it; colours fade via CSS. */
export const bulbSvg = `
<svg class="bulb off" viewBox="0 0 160 220" role="img" aria-label="Light bulb">
  <defs>
    <radialGradient id="glow">
      <stop offset="0%" stop-color="#fde68a" stop-opacity="0.9" />
      <stop offset="60%" stop-color="#fbbf24" stop-opacity="0.25" />
      <stop offset="100%" stop-color="#fbbf24" stop-opacity="0" />
    </radialGradient>
  </defs>
  <circle class="halo" cx="80" cy="78" r="78" fill="url(#glow)" />
  <path class="glass" d="M80 22a50 50 0 0 1 29 90c-7 6-10 12-10 20H61c0-8-3-14-10-20a50 50 0 0 1 29-90z" />
  <path class="filament" d="M66 128l6-34 8 14 8-14 6 34" />
  <g class="base">
    <rect x="60" y="134" width="40" height="10" rx="3" />
    <rect x="62" y="146" width="36" height="10" rx="3" />
    <rect x="64" y="158" width="32" height="10" rx="3" />
    <path d="M70 170h20l-4 10h-12z" />
  </g>
</svg>`;
