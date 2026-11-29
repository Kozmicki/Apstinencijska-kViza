const assert = require("node:assert/strict");
const test = require("node:test");
const { buildWinnerAttempts, getWinnerCategories } = require("../src/services/winnerAttempts");
const { UNCATEGORIZED_CATEGORY } = require("../src/services/questionCategories");

function attempt(game, answers) {
  return {
    completedAt: new Date(),
    user: { username: "Igrač" },
    game: { title: "Kviz", code: "kviz", questions: game },
    answers,
  };
}

test("winner category filters count and rank only answers from selected question categories", () => {
  const entries = [
    attempt([
      { categories: ["Sport"] },
      { categories: ["Povijest"] },
      { categories: ["Sport"] },
    ], [
      { questionIndex: 0, isCorrect: true },
      { questionIndex: 1, isCorrect: true },
      { questionIndex: 2, isCorrect: false },
    ]),
  ];

  assert.deepEqual(buildWinnerAttempts(entries, ["Sport"]).map(({ score, questionCount }) => ({
    score,
    questionCount,
  })), [{ score: 1, questionCount: 2 }]);
  assert.deepEqual(buildWinnerAttempts(entries, ["Glazba"]), []);
  assert.deepEqual(buildWinnerAttempts(entries).map(({ score, questionCount }) => ({
    score,
    questionCount,
  })), [{ score: 2, questionCount: 3 }]);
});

test("winner categories include question snapshot categories and uncategorized questions", () => {
  assert.deepEqual(getWinnerCategories([{
    questions: [
      { categories: ["Sport", "Povijest"] },
      { categories: [] },
    ],
  }]), ["Sport", "Povijest", UNCATEGORIZED_CATEGORY]);
});

test("the uncategorized filter includes only uncategorized questions", () => {
  const entries = [
    attempt([
      { categories: [] },
      { categories: ["Sport"] },
    ], [
      { questionIndex: 0, isCorrect: true },
      { questionIndex: 1, isCorrect: true },
    ]),
  ];

  assert.deepEqual(buildWinnerAttempts(entries, [UNCATEGORIZED_CATEGORY]).map(({ score, questionCount }) => ({
    score,
    questionCount,
  })), [{ score: 1, questionCount: 1 }]);
});
