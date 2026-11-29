const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, minlength: 3, maxlength: 40 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ["admin", "player"], default: "player", required: true },
    active: { type: Boolean, default: true },
    stripeConnectAccountId: { type: String, default: null, select: false },
  },
  { timestamps: true },
);

module.exports = mongoose.model("User", userSchema);
