const mongoose = require("mongoose");

const answerSchema = new mongoose.Schema(
  {
    questionIndex: { type: Number, required: true },
    selectedIndex: { type: Number, default: null },
    isCorrect: { type: Boolean, required: true },
    answeredAt: { type: Date, required: true },
  },
  { _id: false },
);

const participationSchema = new mongoose.Schema(
  {
    game: { type: mongoose.Schema.Types.ObjectId, ref: "Game", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    currentQuestion: { type: Number, default: 0 },
    questionStartedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    answers: { type: [answerSchema], default: [] },
    prizeLockedAt: { type: Date, default: null },
  },
  { timestamps: true, optimisticConcurrency: true },
);

participationSchema.index({ game: 1, user: 1 }, { unique: true });

module.exports = mongoose.model("Participation", participationSchema);
