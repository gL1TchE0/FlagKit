/**
 * FlagKit FULL SHOWCASE (plain JavaScript): Mission Control. All 4 Flagsmith value types:
 *
 *   mission_name       String   frontend client SDK       painted on the rocket
 *   rocket_livery      JSON     frontend SDK + segment    colours (crew gets gold)
 *   countdown_seconds  Number   backend local evaluation  countdown length (via SSE); OFF = instant launch
 *   launch_enabled     Boolean  backend local evaluation  go/no-go, re-checked at ignition
 *
 * Every change in Flagsmith arrives via webhook -> backend -> SSE -> render(),
 * so turning `launch_enabled` off mid-countdown aborts the launch live.
 */
import { API_URL, flagsmith, getJson, initFlagsmith, onHotReload } from "./flagkit";
import { paintRocket, rocketSvg } from "./art/rocket";

export function mount(root) {
  root.innerHTML = `
    <main class="container mission">
      <header class="row">
        <h1>Mission Control</h1>
        <div class="toggle"><button data-role="visitor">Visitor</button><button data-role="crew">Crew</button></div>
      </header>
      <section class="sky">${rocketSvg}<div class="pad"></div></section>
      <p class="legend"><code>mission_name</code> + <code>rocket_livery</code>: frontend SDK · <code>countdown_seconds</code> + <code>launch_enabled</code>: backend local eval</p>
      <div class="row"><span class="readout" data-ref="readout"></span><button class="primary" data-ref="action"></button></div>
      <p class="message" data-ref="message" hidden></p>
      <ul class="log" data-ref="log"></ul>
      <footer class="small muted">
        <span class="dot" data-ref="sdk"></span> Frontend SDK • <span class="dot" data-ref="stream"></span> Backend Local Eval •
        Last Hot-Reload: <span data-ref="latency">—</span>
        <details><summary>Raw flag JSON</summary><pre data-ref="raw"></pre></details>
      </footer>
    </main>`;
  const $ = (ref) => root.querySelector(`[data-ref="${ref}"]`);

  // All UI state in one place; render() reflects it in the DOM.
  const state = { sdkLive: false, streamLive: false, backendFlags: null, latency: null, role: "visitor", phase: "idle", remaining: 0, message: "", log: [] };
  let timer = null;

  // String + JSON flags: straight from the frontend SDK (identity-aware).
  const mission = () => (flagsmith.hasFeature("mission_name") ? flagsmith.getValue("mission_name") || "" : "");
  // Number + Boolean flags: evaluated by the backend, pushed over SSE.
  // countdown_seconds OFF means "skip the countdown": launch immediately.
  const countdown = () => {
    const f = state.backendFlags?.countdown_seconds;
    return (f?.enabled ?? true) ? Math.min(Math.max(f?.value ?? 5, 1), 30) : 0;
  };
  const go = () => state.backendFlags?.launch_enabled?.enabled ?? true;

  function render() {
    const busy = state.phase === "counting" || state.phase === "liftoff";
    paintRocket(root.querySelector(".rocket"), { livery: getJson("rocket_livery"), mission: mission(), phase: state.phase });
    root.querySelectorAll("[data-role]").forEach((b) => {
      b.className = b.dataset.role === state.role ? "active" : "";
      b.disabled = busy;
    });

    const labels = { counting: `T-${state.remaining}`, liftoff: "LIFTOFF", aborted: "ABORTED", scrubbed: "SCRUBBED" };
    $("readout").textContent = labels[state.phase] ?? (go() ? "GO" : "NO-GO");
    $("readout").className = `readout ${state.phase} ${go() ? "go" : "nogo"}`;
    const action = $("action");
    if (state.phase === "liftoff") {
      action.textContent = "Reset pad";
      action.disabled = false;
    } else {
      action.textContent = !go() ? "No-go: launch_enabled is OFF" : countdown() ? `Launch (T-${countdown()})` : "Launch now (no countdown)";
      action.disabled = busy || !go();
    }
    $("message").hidden = !state.message;
    $("message").textContent = state.message;

    $("log").replaceChildren(
      ...(state.log.length ? state.log.slice(0, 5) : [null]).map((l) => {
        const li = document.createElement("li");
        if (!l) return Object.assign(li, { className: "muted", textContent: "No launches yet." });
        const name = Object.assign(document.createElement("strong"), { textContent: l.mission });
        const time = Object.assign(document.createElement("time"), { textContent: new Date(l.createdAt).toLocaleTimeString() });
        li.append("🚀 ", name, ` · T-${l.countdownSeconds} · ${l.role}`, time);
        return li;
      }),
    );
    $("sdk").className = state.sdkLive ? "dot on" : "dot";
    $("stream").className = state.streamLive ? "dot on" : "dot";
    $("latency").textContent = state.latency === null ? "—" : `${state.latency}ms`;
    $("raw").textContent = JSON.stringify({ frontendSdk: flagsmith.getAllFlags(), backend: state.backendFlags }, null, 2);
  }

  const loadLog = () =>
    fetch(`${API_URL}/api/launches`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
      .then((log) => ((state.log = log), render()));

  // Countdown tick; ignition at T-0 asks the backend for the final go/no-go.
  function tick() {
    if (state.phase !== "counting") return;
    if (state.remaining > 0) {
      timer = setTimeout(() => (state.remaining--, render(), tick()), 1000);
      return;
    }
    fetch(`${API_URL}/api/launch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mission: mission(), role: state.role }) })
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json()).error);
        state.phase = "liftoff";
        loadLog();
      })
      .catch((err) => {
        state.phase = "scrubbed";
        state.message = `Backend said no-go: ${err.message === "Failed to fetch" ? "backend unreachable" : err.message}`;
      })
      .finally(render);
  }

  $("action").addEventListener("click", () => {
    if (state.phase === "liftoff") return ((state.phase = "idle"), render());
    Object.assign(state, { message: "", remaining: countdown(), phase: "counting" });
    render();
    tick();
  });

  // Visitor / Crew: identifying with a `role` trait lets the crew_members segment apply.
  root.querySelectorAll("[data-role]").forEach((b) =>
    b.addEventListener("click", async () => {
      state.role = b.dataset.role;
      render();
      await flagsmith.identify(`demo_${state.role}`, { role: state.role }).catch(() => {});
    }),
  );

  initFlagsmith(render).then((ok) => ((state.sdkLive = ok), render()));
  loadLog();
  onHotReload(
    ({ backendFlags, latencyMs }) => {
      state.backendFlags = backendFlags;
      if (latencyMs !== null) state.latency = latencyMs;
      // Kill switch flipped mid-countdown: abort immediately.
      if (state.phase === "counting" && !go()) {
        clearTimeout(timer);
        Object.assign(state, { phase: "aborted", message: "launch_enabled switched OFF during the countdown" });
      }
      render();
    },
    (live) => ((state.streamLive = live), render()),
  );
  render();
}
