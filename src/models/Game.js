const mongoose = require("mongoose");

const gameQuestionSchema = new mongoose.Schema(
  {
    text: { type: String, required: true },
    categories: { type: [String], default: [] },
    choices: { type: [String], required: true },
    correctIndex: { type: Number, required: true },
  },
  { _id: false },
);

const gameSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, required: true, unique: true, index: true },
    startsAt: { type: Date, required: true },
    secondsPerQuestion: { type: Number, required: true, min: 5, max: 600 },
    categories: { type: [String], default: [] },
    questions: { type: [gameQuestionSchema], required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Game", gameSchema);
