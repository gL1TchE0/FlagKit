import { useEffect } from "react";
import { useFeature, FLAG_SCHEMA } from "../flagsmith";
import { isValidCssColor } from "../lib/format";

const DEFAULTS = FLAG_SCHEMA.app_config.defaultValue;

/**
 * Typed, validated view of the `app_config` remote-config flag.
 * Bad or missing fields fall back to the schema defaults, so a typo in the
 * Flagsmith dashboard can never break the UI.
 */
export function useAppConfig() {
  const { enabled, value, source } = useFeature("app_config");
  const cfg = enabled && value && typeof value === "object" ? value : {};

  const maxItems = Number.isInteger(cfg.maxItems) && cfg.maxItems >= 0 ? cfg.maxItems : DEFAULTS.maxItems;
  const accentColor = isValidCssColor(cfg.accentColor) ? cfg.accentColor : DEFAULTS.accentColor;

  return { maxItems, accentColor, enabled, source };
}

/** Pushes the live accent colour into the `--accent` CSS variable. */
export function useAccentColorVariable(accentColor) {
  useEffect(() => {
    document.documentElement.style.setProperty("--accent", accentColor);
  }, [accentColor]);
}
