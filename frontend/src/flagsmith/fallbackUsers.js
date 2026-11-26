// Local copy of the seeded MongoDB demo users (AGENTS.md §3.2 GET /api/users),
// used by the User Switcher when the backend isn't reachable yet.
export const FALLBACK_USERS = [
  { id: "user_free", name: "Alex (Free)", email: "alex@demo.dev", traits: { plan: "free", betaTester: false } },
  { id: "user_pro", name: "Maya (Pro)", email: "maya@demo.dev", traits: { plan: "pro", betaTester: false } },
  { id: "user_beta", name: "Sam (Beta)", email: "sam@demo.dev", traits: { plan: "pro", betaTester: true } },
];

export const ANONYMOUS_USER = { id: null, name: "Anonymous", email: null, traits: {} };
