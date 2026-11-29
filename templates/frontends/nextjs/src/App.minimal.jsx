"use client";

/**
 * FlagKit MINIMAL: "Hello, Flagsmith" light bulb.
 * One boolean flag (`demo_feature`) switches the light. Toggle it at
 * http://localhost:8000 and the bulb turns on/off live, with no refresh.
 */
import { useEffect, useState } from "react";
import { API_URL, flagsmith, initFlagsmith, onHotReload } from "./flagkit";
import Bulb from "./art/Bulb";

export default function App({ schema }) {
  const [, rerender] = useState(0);
  const [flagsmithOk, setFlagsmithOk] = useState(false);
  const [backendOk, setBackendOk] = useState(false);
  const [latency, setLatency] = useState(null);

  useEffect(() => {
    const refresh = () => rerender((n) => n + 1);
    initFlagsmith(refresh, schema).then(setFlagsmithOk);

    const checkHealth = () =>
      fetch(`${API_URL}/api/health`)
        .then((r) => r.json())
        .then((h) => setBackendOk(h.status === "ok" && h.mongoConnected !== false))
        .catch(() => setBackendOk(false));
    checkHealth();
    const timer = setInterval(checkHealth, 5000);

    const unsubscribe = onHotReload(({ latencyMs }) => {
      if (latencyMs !== null) setLatency(latencyMs);
      refresh();
    });
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, []);

  const on = flagsmith.hasFeature("demo_feature");

  return (
    <main className={`room ${on ? "lit" : "dark"}`}>
      <Bulb on={on} />
      <h1>Hello, Flagsmith</h1>
      <p className="subtitle">
        <code>demo_feature</code> is <strong>{on ? "ON" : "OFF"}</strong>. Flip it in Flagsmith (localhost:8000).
      </p>
      <p className="status">
        <span className={backendOk ? "dot on" : "dot"} /> Backend · <span className={flagsmithOk ? "dot on" : "dot"} /> Flagsmith
        {latency !== null && <> · switched {latency}ms after the webhook</>}
      </p>
    </main>
  );
}
