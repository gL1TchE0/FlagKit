import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
// start.sh copies App.minimal.jsx or App.showcase.jsx to App.jsx
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
