/**
 * The rocket, drawn in SVG. Colours come from the `rocket_livery` JSON flag
 * and the mission name is painted on its side (`mission_name` flag).
 */
export default function Rocket({ livery, mission, phase }) {
  const { body, stripe, flame } = livery;
  const label = mission.length > 16 ? `${mission.slice(0, 15)}…` : mission;
  return (
    <svg className={`rocket ${phase}`} viewBox="0 0 100 230" role="img" aria-label={`Rocket ${mission}`}>
      <path className="flame" d="M38 172c0 22 12 40 12 52 0-12 12-30 12-52z" fill={flame} />
      <path d="M28 128 10 172l18-6z M72 128l18 44-18-6z" fill={stripe} />
      <path d="M50 8c22 26 24 66 24 112v48H26v-48c0-46 2-86 24-112z" fill={body} stroke="#0f172a" strokeWidth="2" />
      <path d="M50 8c11 13 17 29 20 46H30c3-17 9-33 20-46z" fill={stripe} />
      <circle cx="50" cy="76" r="9" fill="#0f172a" stroke={stripe} strokeWidth="3" />
      <rect x="38" y="168" width="24" height="8" rx="2" fill="#475569" />
      <text x="50" y="128" transform="rotate(-90 50 128)" textAnchor="middle" dominantBaseline="middle" fontSize="10" fontWeight="700" fill={stripe}>
        {label}
      </text>
    </svg>
  );
}
