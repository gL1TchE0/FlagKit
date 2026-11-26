const mongoose = require("mongoose");

/** Demo identity. `traits` are sent to Flagsmith for segment evaluation. */
const userSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    traits: {
      plan: { type: String, enum: ["free", "pro"], default: "free" },
      betaTester: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);

/** Public API shape from AGENTS.md §3.2 (`id`, not Mongo's `_id`). */
userSchema.methods.toPublic = function toPublic() {
  return {
    id: this.userId,
    name: this.name,
    email: this.email,
    traits: { plan: this.traits.plan, betaTester: this.traits.betaTester },
  };
};

module.exports = mongoose.model("User", userSchema);
