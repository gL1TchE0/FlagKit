/**
 * FlagKit FULL SHOWCASE: all 4 Flagsmith value types on one page.
 *
 *   welcome_banner   String   frontend client SDK
 *   ui_theme_config  JSON     frontend client SDK + user segment (Free / Pro)
 *   max_note_length  Number   backend local evaluation (live counter + server validation)
 *   enable_notes_api Boolean  backend local evaluation (guards POST /api/notes)
 *
 * Every change in Flagsmith arrives via webhook -> backend -> SSE -> re-render.
 */
import { useCallback, useEffect, useState } from "react";
import { API_URL, flagsmith, getJson, initFlagsmith, onHotReload } from "./flagkit";

export default function App() {
  const [, rerender] = useState(0);
  const [sdkLive, setSdkLive] = useState(false);
  const [streamLive, setStreamLive] = useState(false);
  const [backendFlags, setBackendFlags] = useState(null);
  const [latency, setLatency] = useState(null);
  const [plan, setPlan] = useState("free");
  const [notes, setNotes] = useState([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  const loadNotes = useCallback(() => {
    fetch(`${API_URL}/api/notes`)
      .then((r) => (r.ok ? r.json() : []))
      .then(setNotes)
      .catch(() => setNotes([]));
  }, []);

  useEffect(() => {
    initFlagsmith(() => rerender((n) => n + 1)).then(setSdkLive);
    loadNotes();
    return onHotReload(({ backendFlags, latencyMs }) => {
      setBackendFlags(backendFlags);
      if (latencyMs !== null) setLatency(latencyMs);
      rerender((n) => n + 1);
    }, setStreamLive);
  }, [loadNotes]);

  // Free / Pro switch: identifying with a `plan` trait lets Flagsmith segments apply.
  async function switchPlan(next) {
    setPlan(next);
    await flagsmith.identify(`demo_${next}_user`, { plan: next }).catch(() => {});
  }

  async function saveNote(e) {
    e.preventDefault();
    setError("");
    const res = await fetch(`${API_URL}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }).catch(() => null);
    if (!res) return setError("Backend unreachable");
    if (!res.ok) return setError((await res.json()).error);
    setText("");
    loadNotes();
  }

  // String + JSON flags: straight from the frontend SDK.
  const bannerOn = flagsmith.hasFeature("welcome_banner");
  const banner = flagsmith.getValue("welcome_banner");
  const theme = getJson("ui_theme_config");
  // Number + Boolean flags: evaluated by the backend, pushed over SSE.
  const maxLength = backendFlags?.max_note_length?.value ?? 100;
  const notesApiOn = backendFlags?.enable_notes_api?.enabled ?? true;

  return (
    <>
      {bannerOn && banner && <div className="banner">{banner}</div>}
      <main className="container" style={{ "--accent": theme.accent }}>
        <section className="card">
          <div className="row">
            <h1>{theme.title}</h1>
            <div className="toggle">
              {["free", "pro"].map((p) => (
                <button key={p} className={plan === p ? "active" : ""} onClick={() => switchPlan(p)}>
                  {p === "free" ? "Free User" : "Pro User"}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={saveNote}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a note…" rows={3} />
            <div className="row">
              <span className={`small ${text.length > maxLength ? "error" : "muted"}`}>
                {text.length} / {maxLength}
              </span>
              <button className="primary" disabled={!notesApiOn || !text.trim() || text.length > maxLength}>
                {notesApiOn ? "Save Note" : "Disabled by backend flag"}
              </button>
            </div>
          </form>
          {error && <p className="error small">{error}</p>}

          <ul className="notes">
            {notes.map((n) => (
              <li key={n.id}>
                <span>{n.text}</span>
                {theme.showTimestamps && <time>{new Date(n.createdAt).toLocaleTimeString()}</time>}
              </li>
            ))}
            {!notes.length && <li className="muted">No notes yet.</li>}
          </ul>
        </section>

        <footer className="small muted">
          <span className={sdkLive ? "dot on" : "dot"} /> Frontend SDK • <span className={streamLive ? "dot on" : "dot"} /> Backend
          Local Eval • Last Hot-Reload: {latency === null ? "—" : `${latency}ms`}
          <details>
            <summary>Raw flag JSON</summary>
            <pre>{JSON.stringify({ frontendSdk: flagsmith.getAllFlags(), backend: backendFlags }, null, 2)}</pre>
          </details>
        </footer>
      </main>
    </>
  );
}
