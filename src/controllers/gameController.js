const Game = require("../models/Game");
const Participation = require("../models/Participation");
const {
  answerDeadline,
  completeExpiredParticipation,
  recordTimeout,
  score,
  publicProgress,
} = require("../services/gameProgress");
const { gameEndsAt, isGameExpired } = require("../services/gameTiming");
const rankPlayers = require("../services/playerRanking");

function publicGame(game) {
  return {
    title: game.title,
    code: game.code,
    startsAt: game.startsAt,
    endsAt: gameEndsAt(game),
    secondsPerQuestion: game.secondsPerQuestion,
    categories: game.categories || [],
    questionCount: game.questions.length,
    acceptingPlayers: !isGameExpired(game),
  };
}

async function findGame(code, res) {
  const game = await Game.findOne({ code });
  if (!game) res.status(404).json({ error: "Igra nije pronadena." });
  return game;
}

async function getGame(req, res) {
  const game = await findGame(req.params.code, res);
  if (!game) return;
  return res.json({ game: publicGame(game) });
}

async function joinGame(req, res) {
  const game = await findGame(req.params.code, res);
  if (!game) return;
  if (req.user.role !== "player") {
    return res.status(403).json({ error: "Samo korisnicki racun igraca moze pristupiti igri." });
  }
  if (isGameExpired(game)) {
    return res.status(410).json({ error: "Ova igra je završila i više se nije moguće prijaviti.", endsAt: gameEndsAt(game) });
  }

  const participation = await Participation.findOneAndUpdate(
    { game: game.id, user: req.user.id },
    { $setOnInsert: { game: game.id, user: req.user.id } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return res.json({ joined: true, game: publicGame(game), completed: Boolean(participation.completedAt) });
}

async function leaveGame(req, res) {
  const game = await findGame(req.params.code, res);
  if (!game) return;
  if (req.user.role !== "player") {
    return res.status(403).json({ error: "Samo igrači mogu se odjaviti iz igre." });
  }
  if (isGameExpired(game)) {
    return res.status(409).json({ error: "Igra je završila i više se nije moguće odjaviti." });
  }
  const removed = await Participation.findOneAndDelete({
    game: game.id,
    user: req.user.id,
    completedAt: null,
  });
  if (!removed && await Participation.exists({ game: game.id, user: req.user.id, completedAt: { $ne: null } })) {
    return res.status(409).json({ error: "Već ste odigrali ovu igru i ne možete ponoviti pokušaj." });
  }
  return res.status(204).end();
}

async function entryStatus(req, res) {
  const game = await findGame(req.params.code, res);
  if (!game) return;
  if (req.user.role !== "player") {
    return res.status(403).json({ error: "Ova igra namijenjena je igracima." });
  }
  const participation = await Participation.findOne({ game: game.id, user: req.user.id });
  if (participation && completeExpiredParticipation(participation, game)) {
    await participation.save();
  }
  return res.json({
    joined: Boolean(participation),
    completed: Boolean(participation && participation.completedAt),
    expired: isGameExpired(game),
    endsAt: gameEndsAt(game),
  });
}

async function getParticipation(game, userId, res) {
  const participation = await Participation.findOne({ game: game.id, user: userId });
  if (!participation) {
    res.status(403).json({ error: "Prvo se morate prijaviti u igru prije pocetka." });
    return null;
  }
  return participation;
}

async function currentQuestion(req, res) {
  const game = await findGame(req.params.code, res);
  if (!game) return;
  if (req.user.role !== "player") return res.status(403).json({ error: "Ova igra namijenjena je igracima." });
  if (new Date() < game.startsAt) {
    return res.status(403).json({ error: "Igra jos nije pocela.", startsAt: game.startsAt });
  }

  const participation = await getParticipation(game, req.user.id, res);
  if (!participation) return;
  if (completeExpiredParticipation(participation, game)) {
    await participation.save();
    return res.json({ progress: publicProgress(participation, game) });
  }
  if (!participation.completedAt && !participation.questionStartedAt) {
    participation.questionStartedAt = new Date();
    await participation.save();
  }
  if (!participation.completedAt && Date.now() >= answerDeadline(participation, game)) {
    recordTimeout(participation, game, new Date());
    await participation.save();
  }
  return res.json({ progress: publicProgress(participation, game) });
}

async function submitAnswer(req, res) {
  const game = await findGame(req.params.code, res);
  if (!game) return;
  if (req.user.role !== "player") return res.status(403).json({ error: "Ova igra namijenjena je igracima." });
  if (new Date() < game.startsAt) {
    return res.status(403).json({ error: "Igra jos nije pocela.", startsAt: game.startsAt });
  }

  const participation = await getParticipation(game, req.user.id, res);
  if (!participation) return;
  if (completeExpiredParticipation(participation, game)) {
    await participation.save();
    return res.status(409).json({ error: "Igra je završila.", progress: publicProgress(participation, game) });
  }
  if (participation.completedAt) {
    return res.status(409).json({ error: "Vec ste zavrsili ovu igru.", progress: publicProgress(participation, game) });
  }
  if (!participation.questionStartedAt) {
    participation.questionStartedAt = new Date();
    await participation.save();
  }

  const now = new Date();
  if (now.getTime() >= answerDeadline(participation, game)) {
    recordTimeout(participation, game, now);
    await participation.save();
    return res.status(409).json({ error: "Vrijeme za odgovor je isteklo.", progress: publicProgress(participation, game) });
  }

  const selectedIndex = req.body?.selectedIndex;
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
    return res.status(400).json({ error: "Odgovor mora biti broj od 0 do 3." });
  }
  const questionIndex = participation.currentQuestion;
  participation.answers.push({
    questionIndex,
    selectedIndex,
    isCorrect: selectedIndex === game.questions[questionIndex].correctIndex,
    answeredAt: now,
  });
  participation.currentQuestion += 1;
  if (participation.currentQuestion >= game.questions.length) {
    participation.completedAt = now;
    participation.questionStartedAt = null;
  } else {
    participation.questionStartedAt = now;
  }
  await participation.save();
  return res.json({ progress: publicProgress(participation, game) });
}

async function leaderboard(req, res) {
  const game = await findGame(req.params.code, res);
  if (!game) return;
  const entries = await Participation.find({ game: game.id })
    .populate("user", "username");
  await Promise.all(entries.map((entry) => {
    if (completeExpiredParticipation(entry, game)) return entry.save();
    return undefined;
  }));
  const results = rankPlayers(entries.map((entry) => ({
      username: entry.user.username,
      score: score(entry),
      questionCount: game.questions.length,
      completed: Boolean(entry.completedAt),
    })));
  return res.json({ game: publicGame(game), leaderboard: results });
}

async function myGames(req, res) {
  if (req.user.role !== "player") {
    return res.status(403).json({ error: "Ova stranica namijenjena je igracima." });
  }
  const entries = await Participation.find({ user: req.user.id })
    .populate("game", "title code startsAt secondsPerQuestion categories questions")
    .sort({ createdAt: -1 });
  await Promise.all(entries.map((entry) => {
    if (completeExpiredParticipation(entry, entry.game)) return entry.save();
    return undefined;
  }));
  const games = entries.map((entry) => ({
    title: entry.game.title,
    code: entry.game.code,
    startsAt: entry.game.startsAt,
    endsAt: gameEndsAt(entry.game),
    secondsPerQuestion: entry.game.secondsPerQuestion,
    categories: entry.game.categories || [],
    questionCount: entry.game.questions.length,
    completed: Boolean(entry.completedAt),
    completedAt: entry.completedAt,
    score: score(entry),
    playerUrl: `/game.html?code=${encodeURIComponent(entry.game.code)}`,
  }));
  return res.json({ games });
}

async function availableGames(req, res) {
  if (req.user.role !== "player") {
    return res.status(403).json({ error: "Ova stranica namijenjena je igracima." });
  }
  const joinedGameIds = await Participation.distinct("game", { user: req.user.id });
  const games = (await Game.find({ _id: { $nin: joinedGameIds } })
    .sort({ startsAt: 1 })
    .select("title code startsAt secondsPerQuestion categories questions"))
    .filter((game) => !isGameExpired(game));
  return res.json({
    games: games.map((game) => ({
      title: game.title,
      code: game.code,
      startsAt: game.startsAt,
      endsAt: gameEndsAt(game),
      secondsPerQuestion: game.secondsPerQuestion,
      categories: game.categories || [],
      questionCount: game.questions.length,
      playerUrl: `/game.html?code=${encodeURIComponent(game.code)}`,
    })),
  });
}

module.exports = {
  getGame,
  joinGame,
  leaveGame,
  entryStatus,
  currentQuestion,
  submitAnswer,
  leaderboard,
  myGames,
  availableGames,
};
