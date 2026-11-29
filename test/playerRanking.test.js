const assert = require("node:assert/strict");
const test = require("node:test");
const rankPlayers = require("../src/services/playerRanking");

test("ranking orders by score and shares rank for ties regardless of completion time", () => {
  const ranking = rankPlayers([
    { username: "Zora", score: 4, completedAt: new Date("2026-01-01T10:00:00Z") },
    { username: "Ana", score: 3, completedAt: new Date("2026-01-01T09:00:00Z") },
    { username: "Maja", score: 4, completedAt: new Date("2026-01-01T11:00:00Z") },
  ]);

  assert.deepEqual(
    ranking.map(({ username, score, rank }) => ({ username, score, rank })),
    [
      { username: "Maja", score: 4, rank: 1 },
      { username: "Zora", score: 4, rank: 1 },
      { username: "Ana", score: 3, rank: 2 },
    ],
  );
});
