import { useContext } from "react";
import { FlagsmithContext } from "./FlagsmithHotProvider";

function useFlagsmithContext(hookName) {
  const ctx = useContext(FlagsmithContext);
  if (!ctx) throw new Error(`${hookName}() must be used inside <FlagsmithHotProvider>`);
  return ctx;
}

const warnedUnknown = new Set();

/**
 * Read a single flag.
 *
 *   const { enabled, value, source, loading } = useFeature("vip_banner");
 *
 * `source` is "local_cache" | "live_sse" | "offline_fallback".
 * Unknown flags resolve to `{ enabled: false, value: null }`.
 */
export function useFeature(flagName) {
  const { flags, source, loading } = useFlagsmithContext("useFeature");
  const flag = flags[flagName];
  if (!flag && import.meta.env.DEV && !loading && !warnedUnknown.has(flagName)) {
    warnedUnknown.add(flagName);
    console.warn(`[FlagKit] useFeature("${flagName}"): flag is not defined in shared/flags.schema.json or Flagsmith`);
  }
  return {
    enabled: flag?.enabled ?? false,
    value: flag?.value ?? null,
    source,
    loading,
  };
}

/**
 * Everything the DevTools drawer needs: all flags, connection status, event
 * log, demo users, the active identity and `setActiveUser`.
 */
export function useFlagDevTools() {
  return useFlagsmithContext("useFlagDevTools");
}
