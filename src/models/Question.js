const mongoose = require("mongoose");

const questionSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    categories: {
      type: [{ type: String, trim: true, maxlength: 50 }],
      default: [],
    },
    choices: {
      type: [{ type: String, required: true, trim: true, maxlength: 300 }],
      validate: {
        validator: (choices) => choices.length === 4 && choices.every(Boolean),
        message: "Pitanje mora imati tocno 4 ponudena odgovora.",
      },
    },
    correctIndex: { type: Number, required: true, min: 0, max: 3 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Question", questionSchema);
