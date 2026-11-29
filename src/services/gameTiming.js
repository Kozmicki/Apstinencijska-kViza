function gameEndsAt(game) {
  const questionCount = game.questions?.length ?? game.questionCount ?? 0;
  const durationMs = questionCount * game.secondsPerQuestion * 1000;
  return new Date(new Date(game.startsAt).getTime() + durationMs);
}

function isGameExpired(game, now = Date.now()) {
  return now >= gameEndsAt(game).getTime();
}

module.exports = { gameEndsAt, isGameExpired };
