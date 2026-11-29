"use client";

/**
 * FlagKit FULL SHOWCASE: Mission Control. All 4 Flagsmith value types:
 *
 *   mission_name       String   frontend client SDK       painted on the rocket
 *   rocket_livery      JSON     frontend SDK + segment    colours (crew gets gold)
 *   countdown_seconds  Number   backend local evaluation  countdown length (via SSE); OFF = instant launch
 *   launch_enabled     Boolean  backend local evaluation  go/no-go, re-checked at ignition
 *
 * Every change in Flagsmith arrives via webhook -> backend -> SSE -> re-render,
 * so turning `launch_enabled` off mid-countdown aborts the launch live.
 */
import { useCallback, useEffect, useState } from "react";
import { API_URL, flagsmith, getJson, initFlagsmith, onHotReload } from "./flagkit";
import Rocket from "./art/Rocket";

export default function App({ schema }) {
  const [, rerender] = useState(0);
  const [sdkLive, setSdkLive] = useState(false);
  const [streamLive, setStreamLive] = useState(false);
  const [backendFlags, setBackendFlags] = useState(null);
  const [latency, setLatency] = useState(null);
  const [role, setRole] = useState("visitor");
  const [phase, setPhase] = useState("idle"); // idle | counting | liftoff | aborted | scrubbed
  const [remaining, setRemaining] = useState(0);
  const [message, setMessage] = useState("");
  const [log, setLog] = useState([]);

  const loadLog = useCallback(() => {
    fetch(`${API_URL}/api/launches`).then((r) => (r.ok ? r.json() : [])).then(setLog).catch(() => setLog([]));
  }, []);

  useEffect(() => {
    initFlagsmith(() => rerender((n) => n + 1), schema).then(setSdkLive);
    loadLog();
    return onHotReload(({ backendFlags, latencyMs }) => {
      setBackendFlags(backendFlags);
      if (latencyMs !== null) setLatency(latencyMs);
      rerender((n) => n + 1);
    }, setStreamLive);
  }, [loadLog]);

  // String + JSON flags: straight from the frontend SDK (identity-aware).
  const mission = flagsmith.hasFeature("mission_name") ? flagsmith.getValue("mission_name") || "" : "";
  const livery = getJson("rocket_livery", schema);
  // Number + Boolean flags: evaluated by the backend, pushed over SSE.
  // countdown_seconds OFF means "skip the countdown": launch immediately.
  const countdownOn = backendFlags?.countdown_seconds?.enabled ?? true;
  const countdown = countdownOn ? Math.min(Math.max(backendFlags?.countdown_seconds?.value ?? 5, 1), 30) : 0;
  const go = backendFlags?.launch_enabled?.enabled ?? true;

  // Kill switch flipped mid-countdown: abort immediately.
  useEffect(() => {
    if (phase === "counting" && !go) {
      setPhase("aborted");
      setMessage("launch_enabled switched OFF during the countdown");
    }
  }, [go, phase]);

  // Countdown tick; ignition at T-0 asks the backend for the final go/no-go.
  useEffect(() => {
    if (phase !== "counting") return;
    if (remaining === 0) {
      fetch(`${API_URL}/api/launch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mission, role }) })
        .then(async (res) => {
          if (!res.ok) throw new Error((await res.json()).error);
          setPhase("liftoff");
          loadLog();
        })
        .catch((err) => {
          setPhase("scrubbed");
          setMessage(`Backend said no-go: ${err.message === "Failed to fetch" ? "backend unreachable" : err.message}`);
        });
      return;
    }
    const t = setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, remaining, mission, role, loadLog]);

  const startCountdown = () => (setMessage(""), setRemaining(countdown), setPhase("counting"));

  async function switchRole(next) {
    setRole(next);
    await flagsmith.identify(`demo_${next}`, { role: next }).catch(() => {});
  }

  const busy = phase === "counting" || phase === "liftoff";
  const display = { counting: `T-${remaining}`, liftoff: "LIFTOFF", aborted: "ABORTED", scrubbed: "SCRUBBED" }[phase] ?? (go ? "GO" : "NO-GO");

  return (
    <main className="container mission">
      <header className="row">
        <h1>Mission Control</h1>
        <div className="toggle">
          {["visitor", "crew"].map((r) => (
            <button key={r} className={role === r ? "active" : ""} onClick={() => switchRole(r)} disabled={busy}>
              {r === "visitor" ? "Visitor" : "Crew"}
            </button>
          ))}
        </div>
      </header>

      <section className="sky">
        <Rocket livery={livery} mission={mission} phase={phase} />
        <div className="pad" />
      </section>
      <p className="legend">
        <code>mission_name</code> + <code>rocket_livery</code>: frontend SDK · <code>countdown_seconds</code> + <code>launch_enabled</code>: backend local eval
      </p>

      <div className="row">
        <span className={`readout ${phase} ${go ? "go" : "nogo"}`}>{display}</span>
        {phase === "liftoff" ? (
          <button className="primary" onClick={() => setPhase("idle")}>Reset pad</button>
        ) : (
          <button className="primary" onClick={startCountdown} disabled={busy || !go}>
            {!go ? "No-go: launch_enabled is OFF" : countdown ? `Launch (T-${countdown})` : "Launch now (no countdown)"}
          </button>
        )}
      </div>
      {message && <p className="message">{message}</p>}

      <ul className="log">
        {log.slice(0, 5).map((l) => (
          <li key={l.id}>
            🚀 <strong>{l.mission}</strong> · T-{l.countdownSeconds} · {l.role}
            <time>{new Date(l.createdAt).toLocaleTimeString()}</time>
          </li>
        ))}
        {!log.length && <li className="muted">No launches yet.</li>}
      </ul>

      <footer className="small muted">
        <span className={sdkLive ? "dot on" : "dot"} /> Frontend SDK • <span className={streamLive ? "dot on" : "dot"} /> Backend Local Eval •
        Last Hot-Reload: {latency === null ? "—" : `${latency}ms`}
        <details>
          <summary>Raw flag JSON</summary>
          <pre>{JSON.stringify({ frontendSdk: flagsmith.getAllFlags(), backend: backendFlags }, null, 2)}</pre>
        </details>
      </footer>
    </main>
  );
}
