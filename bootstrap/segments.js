/**
 * Demo segment seeded by bootstrap (overrides only apply to flags the
 * project's schema contains, so Minimal projects simply skip it).
 *
 * The Mission Control showcase has a [ Visitor ] | [ Crew ] switch that calls
 * `flagsmith.identify(id, { role })`; crew members match this segment and
 * their rocket turns gold, live.
 */
module.exports = [
  {
    name: "crew_members",
    description: "FlagKit demo: identities with trait role = crew",
    conditions: [{ property: "role", operator: "EQUAL", value: "crew" }],
    overrides: {
      rocket_livery: { enabled: true, value: { body: "#fcd34d", stripe: "#d97706", flame: "#38bdf8" } },
    },
  },
];
