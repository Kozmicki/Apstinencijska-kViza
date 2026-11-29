const assert = require("node:assert/strict");
const test = require("node:test");
const { isValidPrizes, prizeAwards, luckyLoserCandidates } = require("../src/services/prizePolicy");

function player(username, correct, wrong = 0) {
  return {
    user: username,
    username,
    answers: [
      ...Array.from({ length: correct }, () => ({ selectedIndex: 0, isCorrect: true })),
      ...Array.from({ length: wrong }, () => ({ selectedIndex: 1, isCorrect: false })),
    ],
  };
}

test("the first prize must be whole cents and the other prizes must be text", () => {
  assert.equal(isValidPrizes({ firstPrizeCents: 1000, secondPrize: "Knjiga", thirdPrize: "Majica", luckyLoserPrize: "Šalica" }), true);
  assert.equal(isValidPrizes({ firstPrizeCents: -1, secondPrize: "", thirdPrize: "", luckyLoserPrize: "" }), false);
  assert.equal(isValidPrizes({ firstPrizeCents: 1.5, secondPrize: "", thirdPrize: "", luckyLoserPrize: "" }), false);
  assert.equal(isValidPrizes({ firstPrizeCents: 1000, secondPrize: 500, thirdPrize: "", luckyLoserPrize: "" }), false);
  assert.equal(isValidPrizes({ firstPrizeCents: 1000, secondPrize: "", thirdPrize: "", luckyLoserPrize: "x".repeat(201) }), false);
});

test("ties split only their own prize, and next distinct scores receive the next places", () => {
  const awards = prizeAwards([
    player("Ana", 3), player("Boris", 3), player("Cedo", 2),
    player("Dora", 1), player("Ema", 1), player("Filip", 0),
  ], { firstPrizeCents: 1001, secondPrize: "Knjiga", thirdPrize: "Majica" });
  assert.deepEqual(awards.map(({ username, rank, amountCents, description }) => ({ username, rank, amountCents, description })), [
    { username: "Ana", rank: 1, amountCents: 500, description: "" },
    { username: "Boris", rank: 1, amountCents: 500, description: "" },
    { username: "Cedo", rank: 2, amountCents: null, description: "Knjiga" },
    { username: "Dora", rank: 3, amountCents: null, description: "Majica" },
    { username: "Ema", rank: 3, amountCents: null, description: "Majica" },
  ]);
});

test("an incorrect answer qualifies, but timeouts and no answers do not", () => {
  const noAnswer = player("Timeout", 0);
  noAnswer.answers = [{ selectedIndex: null, isCorrect: false }];
  const awards = prizeAwards([noAnswer, player("Wrong", 0, 1), player("Absent", 0)], { firstPrizeCents: 500, secondPrize: "Knjiga", thirdPrize: "Majica" });
  assert.deepEqual(awards.map(({ username, rank, amountCents }) => ({ username, rank, amountCents })), [
    { username: "Wrong", rank: 1, amountCents: 500 },
  ]);
});

test("a prize too small to split into whole cents creates no payable awards", () => {
  assert.deepEqual(prizeAwards([player("Ana", 1), player("Boris", 1)], { firstPrizeCents: 1, secondPrize: "", thirdPrize: "" }), []);
});

test("lucky loser is the second fewest answered questions among players without prizes", () => {
  const players = [player("Winner", 3), player("Last", 0), player("Lucky", 0, 1), player("Other", 0, 2)];
  const selection = luckyLoserCandidates(players, [{ user: "Winner" }], "Šalica");
  assert.equal(selection.status, "chosen");
  assert.deepEqual(selection.candidates.map((candidate) => candidate.username), ["Lucky"]);
});

test("lucky loser ties are left to the admin, including players with no answers", () => {
  const players = [player("A", 0), player("B", 0), player("C", 0, 1)];
  const selection = luckyLoserCandidates(players, [], "Šalica");
  assert.equal(selection.status, "pending");
  assert.deepEqual(selection.candidates.map((candidate) => candidate.username), ["A", "B"]);
  assert.equal(luckyLoserCandidates([player("A", 0)], [], "Šalica").status, "unavailable");
});
