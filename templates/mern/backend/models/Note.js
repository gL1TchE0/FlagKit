const mongoose = require("mongoose");

const noteSchema = new mongoose.Schema(
  {
    // Length is validated against the live `max_note_length` flag in the route.
    text: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

noteSchema.methods.toPublic = function toPublic() {
  return { id: this._id, text: this.text, createdAt: this.createdAt };
};

module.exports = mongoose.model("Note", noteSchema);
