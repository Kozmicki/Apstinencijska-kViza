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

const prizeAwardSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  username: { type: String, required: true },
  rank: { type: Number, default: null },
  score: { type: Number, required: true },
  kind: { type: String, enum: ["cash", "item", "lucky"], required: true },
  amountCents: { type: Number, default: null },
  description: { type: String, default: "" },
  status: { type: String, enum: ["queued", "processing", "transferred", "manual", "manual_paid", "review"], default: "queued" },
  destination: { type: String, default: null },
  transferId: { type: String, default: null },
  attemptId: { type: String, default: null },
  failureCode: { type: String, default: null },
  startedAt: { type: Date, default: null },
  manualPaidAt: { type: Date, default: null },
  manualPaidBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { _id: true });

const prizeSettlementSchema = new mongoose.Schema({
  status: { type: String, enum: ["waiting", "planned"], required: true },
  awards: { type: [prizeAwardSchema], default: [] },
  luckyStatus: { type: String, enum: ["disabled", "pending", "chosen", "unavailable"], default: "disabled" },
  luckyCandidates: { type: [new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    username: { type: String, required: true },
    answered: { type: Number, required: true },
    score: { type: Number, required: true },
  }, { _id: false })], default: [] },
}, { _id: false });

const gameSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, required: true, unique: true, index: true },
    startsAt: { type: Date, required: true },
    secondsPerQuestion: { type: Number, required: true, min: 5, max: 600 },
    entryFeeCents: { type: Number, default: 0, min: 0, max: 99999999 },
    firstPrizeCents: { type: Number, default: 0, min: 0, max: 99999999 },
    secondPrize: { type: String, default: "", trim: true, maxlength: 200 },
    thirdPrize: { type: String, default: "", trim: true, maxlength: 200 },
    luckyLoserPrize: { type: String, default: "", trim: true, maxlength: 200 },
    prizeSettlement: { type: prizeSettlementSchema, default: null },
    categories: { type: [String], default: [] },
    questions: { type: [gameQuestionSchema], required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Game", gameSchema);
