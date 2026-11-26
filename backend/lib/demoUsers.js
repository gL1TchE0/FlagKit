/**
 * The three demo identities from AGENTS.md §3.2. Seeded into MongoDB on boot
 * and also used directly when MongoDB is unavailable.
 */
module.exports = [
  { id: "user_free", name: "Alex (Free)", email: "alex@demo.dev", traits: { plan: "free", betaTester: false } },
  { id: "user_pro", name: "Maya (Pro)", email: "maya@demo.dev", traits: { plan: "pro", betaTester: false } },
  { id: "user_beta", name: "Sam (Beta)", email: "sam@demo.dev", traits: { plan: "pro", betaTester: true } },
];
