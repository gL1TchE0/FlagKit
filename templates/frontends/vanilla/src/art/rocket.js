/**
 * The rocket, drawn in SVG once; `paintRocket` updates it in place so colour
 * fades and the liftoff animation keep working. Colours come from the
 * `rocket_livery` JSON flag; the mission name is painted on its side.
 */
export const rocketSvg = `
<svg class="rocket idle" viewBox="0 0 100 230" role="img" aria-label="Rocket">
  <path class="flame" data-part="flame" d="M38 172c0 22 12 40 12 52 0-12 12-30 12-52z" />
  <path data-part="stripe" d="M28 128 10 172l18-6z M72 128l18 44-18-6z" />
  <path data-part="body" d="M50 8c22 26 24 66 24 112v48H26v-48c0-46 2-86 24-112z" stroke="#0f172a" stroke-width="2" />
  <path data-part="stripe" d="M50 8c11 13 17 29 20 46H30c3-17 9-33 20-46z" />
  <circle data-part="window" cx="50" cy="76" r="9" fill="#0f172a" stroke-width="3" />
  <rect x="38" y="168" width="24" height="8" rx="2" fill="#475569" />
  <text x="50" y="128" transform="rotate(-90 50 128)" text-anchor="middle" dominant-baseline="middle" font-size="10" font-weight="700"></text>
</svg>`;

export function paintRocket(svg, { livery, mission, phase }) {
  svg.setAttribute("class", `rocket ${phase}`);
  svg.setAttribute("aria-label", `Rocket ${mission}`);
  svg.querySelector('[data-part="flame"]').setAttribute("fill", livery.flame);
  svg.querySelector('[data-part="body"]').setAttribute("fill", livery.body);
  svg.querySelectorAll('[data-part="stripe"]').forEach((p) => p.setAttribute("fill", livery.stripe));
  svg.querySelector('[data-part="window"]').setAttribute("stroke", livery.stripe);
  const text = svg.querySelector("text");
  text.setAttribute("fill", livery.stripe);
  text.textContent = mission.length > 16 ? `${mission.slice(0, 15)}…` : mission; // textContent: never parsed as HTML
}
