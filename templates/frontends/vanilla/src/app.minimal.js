/**
 * FlagKit MINIMAL (plain JavaScript): "Hello, Flagsmith" light bulb.
 * One boolean flag (`demo_feature`) switches the light. Toggle it at
 * http://localhost:8000 and the bulb turns on/off live, with no refresh.
 */
import { API_URL, flagsmith, initFlagsmith, onHotReload } from "./flagkit";
import { bulbSvg } from "./art/bulb";

export function mount(root) {
  root.innerHTML = `
    <main class="room dark">
      ${bulbSvg}
      <h1>Hello, Flagsmith</h1>
      <p class="subtitle"><code>demo_feature</code> is <strong data-ref="state">OFF</strong>. Flip it in Flagsmith (localhost:8000).</p>
      <p class="status">
        <span class="dot" data-ref="backend"></span> Backend · <span class="dot" data-ref="flagsmith"></span> Flagsmith<span data-ref="latency"></span>
      </p>
    </main>`;
  const $ = (ref) => root.querySelector(`[data-ref="${ref}"]`);
  let flagsmithOk = false;
  let backendOk = false;
  let latency = null;

  // Update the existing elements in place (so the CSS fades still run).
  function render() {
    const on = flagsmith.hasFeature("demo_feature");
    root.querySelector(".room").className = `room ${on ? "lit" : "dark"}`;
    root.querySelector(".bulb").setAttribute("class", `bulb ${on ? "on" : "off"}`);
    $("state").textContent = on ? "ON" : "OFF";
    $("backend").className = backendOk ? "dot on" : "dot";
    $("flagsmith").className = flagsmithOk ? "dot on" : "dot";
    $("latency").textContent = latency === null ? "" : ` · switched ${latency}ms after the webhook`;
  }

  initFlagsmith(render).then((ok) => ((flagsmithOk = ok), render()));

  const checkHealth = () =>
    fetch(`${API_URL}/api/health`)
      .then((r) => r.json())
      .then((h) => (backendOk = h.status === "ok" && h.mongoConnected !== false))
      .catch(() => (backendOk = false))
      .finally(render);
  checkHealth();
  setInterval(checkHealth, 5000);

  onHotReload(({ latencyMs }) => {
    if (latencyMs !== null) latency = latencyMs;
    render();
  });
  render();
}
