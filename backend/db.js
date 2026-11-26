/**
 * MongoDB connection with retry + exponential backoff. Never crashes the
 * process: routes check `isMongoConnected()` and degrade gracefully.
 */
const mongoose = require("mongoose");
const { getConfig } = require("./config");
const User = require("./models/User");
const DEMO_USERS = require("./lib/demoUsers");

// Fail fast instead of buffering queries forever while Mongo is down.
mongoose.set("bufferCommands", false);

const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];

function isMongoConnected() {
  return mongoose.connection.readyState === 1;
}

/** Idempotent upsert of the demo identities. */
async function seedDemoUsers() {
  await Promise.all(
    DEMO_USERS.map((u) =>
      User.updateOne(
        { userId: u.id },
        { $set: { name: u.name, email: u.email, traits: u.traits } },
        { upsert: true },
      ),
    ),
  );
  console.log(`[mongo] Seeded ${DEMO_USERS.length} demo users`);
}

async function connectWithRetry(attempt = 0) {
  const { mongoUrl } = getConfig();
  try {
    await mongoose.connect(mongoUrl, { serverSelectionTimeoutMS: 5000 });
    console.log(`[mongo] Connected to ${mongoUrl.replace(/\/\/[^@]*@/, "//***@")}`);
    await seedDemoUsers();
  } catch (err) {
    const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
    console.warn(`[mongo] Connection failed (${err.message}); retrying in ${delay}ms`);
    setTimeout(() => connectWithRetry(attempt + 1), delay);
  }
}

mongoose.connection.on("disconnected", () => console.warn("[mongo] Disconnected (driver will reconnect)"));
mongoose.connection.on("reconnected", () => console.log("[mongo] Reconnected"));

module.exports = { connectWithRetry, isMongoConnected };
