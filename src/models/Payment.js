const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    game: { type: mongoose.Schema.Types.ObjectId, ref: "Game", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    amountCents: { type: Number, required: true, min: 1 },
    currency: { type: String, enum: ["eur"], default: "eur", required: true },
    status: {
      type: String,
      enum: ["pending", "paid", "expired", "refund_pending", "refunded", "refund_failed"],
      default: "pending",
      required: true,
    },
    attemptId: { type: String, default: null },
    checkoutRequest: {
      type: new mongoose.Schema({
        title: { type: String, required: true },
        code: { type: String, required: true },
        origin: { type: String, required: true },
        expiresAt: { type: Number, required: true },
        methodTypesParameter: { type: String, enum: ["allowed_payment_method_types"] },
      }, { _id: false }),
      default: null,
    },
    stripeSessionId: { type: String, default: null },
    stripeRefundId: { type: String, default: null },
    refundReason: { type: String, enum: ["withdrawal", "late"], default: null },
    refundParticipation: { type: mongoose.Schema.Types.ObjectId, ref: "Participation", default: null },
    checkoutUrl: { type: String, default: null },
    paidAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

paymentSchema.index({ game: 1, user: 1 }, { unique: true });

module.exports = mongoose.model("Payment", paymentSchema);
