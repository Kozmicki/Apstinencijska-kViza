const assert = require("node:assert/strict");
const test = require("node:test");
const {
  answerDeadline,
  completeExpiredParticipation,
  recordTimeout,
  score,
  publicProgress,
} = require("../src/services/gameProgress");
const { gameEndsAt } = require("../src/services/gameTiming");

const game = {
  startsAt: new Date("2026-01-01T12:00:00.000Z"),
  secondsPerQuestion: 15,
  questions: [
    { text: "Pitanje 1", categories: ["Povijest"], choices: ["A", "B", "C", "D"], correctIndex: 2 },
    { text: "Pitanje 2", categories: ["Sport"], choices: ["A", "B", "C", "D"], correctIndex: 0 },
  ],
};

test("progress exposes choices and deadline but never the correct answer", () => {
  const startedAt = new Date("2026-01-01T12:00:00.000Z");
  const participation = {
    currentQuestion: 0,
    questionStartedAt: startedAt,
    completedAt: null,
    answers: [{ isCorrect: true }],
  };

  assert.equal(new Date(answerDeadline(participation, game)).toISOString(), "2026-01-01T12:00:15.000Z");
  assert.deepEqual(publicProgress(participation, game), {
    completed: false,
    currentQuestion: 0,
    questionCount: 2,
    score: 1,
    question: { text: "Pitanje 1", categories: ["Povijest"], choices: ["A", "B", "C", "D"] },
    deadline: "2026-01-01T12:00:15.000Z",
  });
  assert.equal(JSON.stringify(publicProgress(participation, game)).includes("correctIndex"), false);
});

test("global game end is start time plus question count times per-question duration", () => {
  assert.equal(
    gameEndsAt({
      startsAt: new Date("2026-01-01T18:00:00.000Z"),
      secondsPerQuestion: 60,
      questions: [{}, {}],
    }).toISOString(),
    "2026-01-01T18:02:00.000Z",
  );
});

test("question deadline cannot extend beyond the global game end", () => {
  const participation = {
    questionStartedAt: new Date("2026-01-01T12:00:25.000Z"),
  };
  assert.equal(
    new Date(answerDeadline(participation, game)).toISOString(),
    "2026-01-01T12:00:30.000Z",
  );
});

test("game expiry completes remaining questions as unanswered", () => {
  const participation = {
    currentQuestion: 1,
    questionStartedAt: new Date("2026-01-01T12:00:15.000Z"),
    completedAt: null,
    answers: [{ questionIndex: 0, selectedIndex: 2, isCorrect: true }],
  };

  assert.equal(completeExpiredParticipation(participation, game, Date.parse("2026-01-01T12:00:30.000Z")), true);
  assert.equal(participation.currentQuestion, 2);
  assert.equal(participation.completedAt.toISOString(), "2026-01-01T12:00:30.000Z");
  assert.equal(participation.answers[1].selectedIndex, null);
  assert.equal(participation.answers[1].isCorrect, false);
  assert.equal(participation.questionStartedAt, null);
  assert.equal(completeExpiredParticipation(participation, game, Date.parse("2026-01-01T12:01:00.000Z")), false);
});

test("a timeout counts as wrong and completes the final question", () => {
  const now = new Date("2026-01-01T12:00:15.000Z");
  const participation = {
    currentQuestion: 1,
    questionStartedAt: new Date("2026-01-01T12:00:00.000Z"),
    completedAt: null,
    answers: [{ isCorrect: true }],
  };

  recordTimeout(participation, game, now);

  assert.equal(score(participation), 1);
  assert.equal(participation.currentQuestion, 2);
  assert.equal(participation.answers[1].selectedIndex, null);
  assert.equal(participation.answers[1].isCorrect, false);
  assert.equal(participation.completedAt, now);
  assert.equal(participation.questionStartedAt, null);
  assert.deepEqual(publicProgress(participation, game), {
    completed: true,
    currentQuestion: 2,
    questionCount: 2,
    score: 1,
  });
});
