/**
 * FlagKit MINIMAL ("Blank Canvas").
 * One card: database status, Flagsmith status, and the live `demo_feature` flag.
 * Toggle `demo_feature` at http://localhost:8000 and watch it flip, no refresh.
 */
import { useEffect, useState } from "react";
import { API_URL, flagsmith, initFlagsmith, onHotReload } from "./flagkit";

function Status({ label, ok, okText = "Connected", badText = "Offline" }) {
  return (
    <div className="row">
      <span>{label}</span>
      <span className={`pill ${ok ? "on" : "off"}`}>{ok ? okText : badText}</span>
    </div>
  );
}

export default function App() {
  const [, rerender] = useState(0);
  const [flagsmithOk, setFlagsmithOk] = useState(false);
  const [dbOk, setDbOk] = useState(false);

  useEffect(() => {
    const refresh = () => rerender((n) => n + 1);
    initFlagsmith(refresh).then(setFlagsmithOk);

    const checkHealth = () =>
      fetch(`${API_URL}/api/health`)
        .then((r) => r.json())
        .then((h) => setDbOk(Boolean(h.mongoConnected)))
        .catch(() => setDbOk(false));
    checkHealth();
    const timer = setInterval(checkHealth, 5000);

    const unsubscribe = onHotReload(refresh);
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, []);

  const demoOn = flagsmith.hasFeature("demo_feature");

  return (
    <main className="container">
      <section className="card">
        <h1>FlagKit Starter</h1>
        <p className="muted">Blank canvas: MongoDB + Express + React + self-hosted Flagsmith.</p>
        <Status label="Database" ok={dbOk} />
        <Status label="Flagsmith" ok={flagsmithOk} badText="Offline (schema defaults)" />
        <Status label="demo_feature" ok={demoOn} okText="ON" badText="OFF" />
        <p className="muted small">Toggle <code>demo_feature</code> in Flagsmith (localhost:8000). This card updates instantly.</p>
      </section>
    </main>
  );
}
