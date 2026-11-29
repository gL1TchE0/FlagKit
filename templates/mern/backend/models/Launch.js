const mongoose = require("mongoose");

/** One entry in the mission log: a launch attempt that reached ignition. */
const launchSchema = new mongoose.Schema(
  {
    mission: { type: String, required: true, trim: true, maxlength: 60 },
    countdownSeconds: { type: Number, required: true },
    role: { type: String, enum: ["visitor", "crew"], default: "visitor" },
  },
  { timestamps: true },
);

launchSchema.methods.toPublic = function toPublic() {
  return { id: this._id, mission: this.mission, countdownSeconds: this.countdownSeconds, role: this.role, createdAt: this.createdAt };
};

module.exports = mongoose.model("Launch", launchSchema);
