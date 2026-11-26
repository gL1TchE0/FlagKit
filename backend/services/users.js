/**
 * Identity lookup used by flag evaluation: MongoDB first, static demo list
 * when Mongo is unavailable.
 */
const User = require("../models/User");
const DEMO_USERS = require("../lib/demoUsers");
const { isMongoConnected } = require("../db");

async function listUsers() {
  if (isMongoConnected()) {
    try {
      // Demo users in contract order (Alex, Maya, Sam); any others after them.
      const rank = (id) => {
        const i = DEMO_USERS.findIndex((u) => u.id === id);
        return i === -1 ? DEMO_USERS.length : i;
      };
      const users = (await User.find()).sort((a, b) => rank(a.userId) - rank(b.userId) || a.userId.localeCompare(b.userId));
      if (users.length) return { source: "mongodb", users: users.map((u) => u.toPublic()) };
    } catch (err) {
      console.warn(`[users] Mongo query failed: ${err.message}`);
    }
  }
  return { source: "static_fallback", users: DEMO_USERS };
}

async function findUser(userId) {
  if (!userId) return null;
  if (isMongoConnected()) {
    try {
      const user = await User.findOne({ userId });
      if (user) return user.toPublic();
    } catch {
      /* fall through to static list */
    }
  }
  return DEMO_USERS.find((u) => u.id === userId) || null;
}

module.exports = { listUsers, findUser };
