const { isValidEntryFeeCents } = require("./paymentPolicy");
const rankPlayers = require("./playerRanking");

function isValidPrizes(prizes) {
  return prizes && isValidEntryFeeCents(prizes.firstPrizeCents) &&
    typeof prizes.secondPrize === "string" && prizes.secondPrize.length <= 200 &&
    typeof prizes.thirdPrize === "string" && prizes.thirdPrize.length <= 200 &&
    typeof prizes.luckyLoserPrize === "string" && prizes.luckyLoserPrize.length <= 200;
}

function prizeAwards(participations, prizes) {
  const eligible = participations
    .filter((entry) => entry.answers.some((answer) => Number.isInteger(answer.selectedIndex)))
    .map((entry) => ({
      user: entry.user,
      username: entry.username,
      score: entry.answers.filter((answer) => answer.isCorrect).length,
    }));
  const ranking = rankPlayers(eligible);
  const counts = new Map();
  for (const player of ranking) counts.set(player.rank, (counts.get(player.rank) || 0) + 1);
  return ranking
    .filter((player) => player.rank <= 3)
    .flatMap((player) => {
      const amountCents = player.rank === 1
        ? Math.floor(prizes.firstPrizeCents / counts.get(player.rank))
        : 0;
      const description = player.rank === 2 ? prizes.secondPrize : player.rank === 3 ? prizes.thirdPrize : "";
      if (!amountCents && !description) return [];
      return [{
        user: player.user,
        username: player.username,
        rank: player.rank,
        score: player.score,
        kind: player.rank === 1 ? "cash" : "item",
        amountCents: player.rank === 1 ? amountCents : null,
        description,
        status: player.rank === 1 ? "queued" : "manual",
      }];
    });
}

function luckyLoserCandidates(participations, awards, prize) {
  if (!prize) return { status: "disabled", candidates: [] };
  const winners = new Set(awards.map((award) => String(award.user)));
  const eligible = participations
    .filter((entry) => !winners.has(String(entry.user)))
    .map((entry) => ({
      user: entry.user,
      username: entry.username,
      answered: entry.answers.filter((answer) => Number.isInteger(answer.selectedIndex)).length,
      score: entry.answers.filter((answer) => answer.isCorrect).length,
    }))
    .sort((a, b) => a.answered - b.answered);
  if (eligible.length < 2) return { status: "unavailable", candidates: [] };
  const candidates = eligible.filter((entry) => entry.answered === eligible[1].answered);
  return { status: candidates.length === 1 ? "chosen" : "pending", candidates };
}

function luckyLoserAward(candidate, description) {
  return {
    user: candidate.user, username: candidate.username, rank: null, score: candidate.score,
    kind: "lucky", amountCents: null, description, status: "manual",
  };
}

module.exports = { isValidPrizes, prizeAwards, luckyLoserCandidates, luckyLoserAward };
