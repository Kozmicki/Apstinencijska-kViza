function rankPlayers(players) {
  const ordered = [...players].sort((a, b) =>
    b.score - a.score ||
    a.username.localeCompare(b.username, "hr") ||
    (a.gameTitle || "").localeCompare(b.gameTitle || "", "hr"));
  let rank = 0;
  let previousScore;

  return ordered.map((player, index) => {
    if (index === 0 || player.score !== previousScore) rank += 1;
    previousScore = player.score;
    return { ...player, rank };
  });
}

module.exports = rankPlayers;
