import { FlagsmithHotProvider } from "./flagsmith";
import Workspace from "./pages/Workspace";
import FlagDevTools from "./components/FlagDevTools";

export default function App() {
  return (
    <FlagsmithHotProvider>
      <Workspace />
      {/* Rendered outside the workspace so it stays usable during maintenance_mode */}
      <FlagDevTools />
    </FlagsmithHotProvider>
  );
}
