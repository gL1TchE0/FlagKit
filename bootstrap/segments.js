/**
 * Demo segment seeded by bootstrap. The Full Showcase frontend has a
 * [ Free User ] | [ Pro User ] switch that calls
 * `flagsmith.identify(id, { plan })`; Pro users match this segment and get a
 * different `ui_theme_config` (title + accent colour), live.
 */
module.exports = [
  {
    name: "pro_users",
    description: "FlagKit demo: identities with trait plan = pro",
    conditions: [{ property: "plan", operator: "EQUAL", value: "pro" }],
    overrides: {
      ui_theme_config: { enabled: true, value: { title: "Pro Notes ✦", accent: "#7c3aed", showTimestamps: true } },
    },
  },
];
