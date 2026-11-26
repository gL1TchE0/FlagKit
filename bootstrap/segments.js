/**
 * Demo segments seeded by bootstrap. They match the MongoDB user traits
 * (AGENTS.md §3.2) so the DevTools user switcher shows real segmentation:
 *
 *   Alex (free)        -> schema defaults
 *   Maya (pro)         -> pro_analytics ON, green app_config with 10 items
 *   Sam  (pro + beta)  -> everything Maya gets + the VIP beta banner
 *
 * Evaluated in-process by the backend (local evaluation), no API calls.
 */
module.exports = [
  {
    name: "pro_users",
    description: "FlagKit demo: MongoDB users on the Pro plan (trait plan = pro)",
    conditions: [{ property: "plan", operator: "EQUAL", value: "pro" }],
    overrides: {
      pro_analytics: { enabled: true },
      app_config: { enabled: true, value: { maxItems: 10, accentColor: "#10b981" } },
    },
  },
  {
    name: "beta_testers",
    description: "FlagKit demo: users opted into beta features (trait betaTester = true)",
    conditions: [{ property: "betaTester", operator: "EQUAL", value: "true" }],
    overrides: {
      vip_banner: { enabled: true, value: "VIP Beta Live! You're seeing features before everyone else." },
    },
  },
];
