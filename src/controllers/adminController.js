const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const User = require("../models/User");
const Question = require("../models/Question");
const Game = require("../models/Game");
const Participation = require("../models/Participation");
const serializeQuestionsCsv = require("../services/questionCsv");
const { completeExpiredParticipation } = require("../services/gameProgress");
const { gameEndsAt, isGameExpired } = require("../services/gameTiming");
const { normalizeCategories, categoryFilter } = require("../services/questionCategories");
const rankPlayers = require("../services/playerRanking");
const { buildWinnerAttempts, getWinnerCategories } = require("../services/winnerAttempts");

async function sampleQuestions(requestedCount, categories = []) {
  const filter = categoryFilter(categories);
  const availableCount = await Question.countDocuments(filter);
  const sampleSize = Math.min(requestedCount, availableCount);
  if (sampleSize === 0) return [];
  return Question.aggregate([
    ...(Object.keys(filter).length ? [{ $match: filter }] : []),
    { $sample: { size: sampleSize } },
  ]);
}

async function listQuestions(req, res) {
  const questions = await Question.find().sort({ createdAt: -1 }).select("-__v");
  res.json({ questions });
}

async function exportQuestions(req, res) {
  const requestedCount = Number(req.query.count);
  if (!Number.isSafeInteger(requestedCount) || requestedCount < 1) {
    return res.status(400).json({ error: "Broj pitanja za izvoz mora biti pozitivan cijeli broj." });
  }

  const rawCategories = req.query.categories;
  const categories = rawCategories === undefined
    ? []
    : normalizeCategories(Array.isArray(rawCategories) ? rawCategories : [rawCategories], true);
  if (rawCategories !== undefined && !categories) {
    return res.status(400).json({ error: "Odaberite valjane kategorije za izvoz." });
  }

  const questions = await sampleQuestions(requestedCount, categories);
  if (!questions.length) {
    const error = categories.length
      ? "Nema pitanja u odabranim kategorijama za izvoz."
      : "Nema pitanja u bazi za izvoz.";
    return res.status(400).json({ error });
  }

  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="apstinencijska-kviza-pitanja.csv"',
    "X-Exported-Question-Count": String(questions.length),
  });
  return res.send(serializeQuestionsCsv(questions));
}

async function createQuestion(req, res) {
  const fields = questionFields(req.body || {}, { allowEmptyCategories: true });
  if (!fields) {
    return res.status(400).json({ error: "Unesite pitanje, valjane kategorije, tocno 4 odgovora i indeks tocnog odgovora (0-3)." });
  }

  const question = await Question.create({ ...fields, createdBy: req.user.id });
  return res.status(201).json({ question });
}

function questionFields({ text, categories, choices, correctIndex }, { allowEmptyCategories = false } = {}) {
  const emptyCategoriesAllowed = allowEmptyCategories &&
    (categories === undefined || (Array.isArray(categories) && categories.length === 0));
  const selectedCategories = emptyCategoriesAllowed ? [] : normalizeCategories(categories);
  if (
    typeof text !== "string" ||
    !text.trim() ||
    (!selectedCategories && !emptyCategoriesAllowed) ||
    !Array.isArray(choices) ||
    choices.length !== 4 ||
    choices.some((choice) => typeof choice !== "string" || !choice.trim()) ||
    !Number.isInteger(correctIndex) ||
    correctIndex < 0 ||
    correctIndex > 3
  ) {
    return null;
  }
  return {
    text: text.trim(),
    categories: selectedCategories,
    choices: choices.map((choice) => choice.trim()),
    correctIndex,
  };
}

async function updateQuestion(req, res) {
  const fields = questionFields(req.body || {}, { allowEmptyCategories: true });
  if (!fields) {
    return res.status(400).json({ error: "Unesite pitanje, valjane kategorije, tocno 4 odgovora i indeks tocnog odgovora (0-3)." });
  }
  const question = await Question.findByIdAndUpdate(req.params.id, fields, { new: true, runValidators: true });
  if (!question) return res.status(404).json({ error: "Pitanje nije pronadeno." });
  return res.json({ question });
}

async function deleteQuestion(req, res) {
  const question = await Question.findByIdAndDelete(req.params.id);
  if (!question) return res.status(404).json({ error: "Pitanje nije pronadeno." });
  return res.status(204).end();
}

async function createUser(req, res) {
  const { username, password, role = "player" } = req.body || {};
  if (
    typeof username !== "string" ||
    username.trim().length < 3 ||
    username.trim().length > 40 ||
    typeof password !== "string" ||
    password.length < 8 ||
    !["admin", "player"].includes(role)
  ) {
    return res.status(400).json({ error: "Korisnicko ime mora imati 3-40 znakova, lozinka najmanje 8, a uloga biti admin ili player." });
  }

  const user = await User.create({
    username: username.trim(),
    passwordHash: await bcrypt.hash(password, 12),
    role,
  });
  return res.status(201).json({
    user: { id: user.id, username: user.username, role: user.role, active: user.active },
  });
}

async function listUsers(req, res) {
  const users = await User.find().sort({ createdAt: -1 }).select("username role active createdAt");
  res.json({
    users: users.map((user) => ({
      id: user.id,
      username: user.username,
      role: user.role,
      active: user.active,
      createdAt: user.createdAt,
    })),
  });
}

async function updateUser(req, res) {
  const body = req.body || {};
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: "Korisnik nije pronaden." });

  const updates = {};
  if (Object.hasOwn(body, "username")) {
    if (typeof body.username !== "string" || body.username.trim().length < 3 || body.username.trim().length > 40) {
      return res.status(400).json({ error: "Korisnicko ime mora imati 3-40 znakova." });
    }
    updates.username = body.username.trim();
  }
  if (Object.hasOwn(body, "password") && body.password !== "") {
    if (typeof body.password !== "string" || body.password.length < 8 || body.password.length > 128) {
      return res.status(400).json({ error: "Lozinka mora imati 8-128 znakova." });
    }
    updates.passwordHash = await bcrypt.hash(body.password, 12);
  }
  if (Object.hasOwn(body, "role")) {
    if (!["admin", "player"].includes(body.role)) {
      return res.status(400).json({ error: "Uloga mora biti admin ili player." });
    }
    updates.role = body.role;
  }
  if (Object.hasOwn(body, "active")) {
    if (typeof body.active !== "boolean") {
      return res.status(400).json({ error: "Status racuna mora biti boolean." });
    }
    updates.active = body.active;
  }
  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: "Nema promjena za spremanje." });
  }

  const nextRole = updates.role ?? user.role;
  const nextActive = updates.active ?? user.active;
  if (user.role === "admin" && user.active && (nextRole !== "admin" || !nextActive)) {
    const activeAdmins = await User.countDocuments({ role: "admin", active: true, _id: { $ne: user.id } });
    if (activeAdmins === 0) {
      return res.status(409).json({ error: "Ne možete deaktivirati ili promijeniti ulogu posljednjem aktivnom administratoru." });
    }
  }

  Object.assign(user, updates);
  await user.save();
  return res.json({
    user: { id: user.id, username: user.username, role: user.role, active: user.active, createdAt: user.createdAt },
  });
}

async function deleteUser(req, res) {
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: "Korisnik nije pronaden." });
  if (user.role !== "player") {
    return res.status(409).json({ error: "Ovom rutom moguće je ukloniti samo igračke račune." });
  }

  await Participation.deleteMany({ user: user.id });
  await user.deleteOne();
  return res.status(204).end();
}

async function findEditableGame(id, res) {
  const game = await Game.findById(id);
  if (!game) {
    res.status(404).json({ error: "Igra nije pronadena." });
    return null;
  }
  if (game.startsAt <= new Date()) {
    res.status(409).json({ error: "Igru nije moguće mijenjati nakon početka." });
    return null;
  }
  if (await Participation.exists({ game: game.id })) {
    res.status(409).json({ error: "Igru nije moguće mijenjati ili brisati nakon prijave igrača." });
    return null;
  }
  return game;
}

async function updateGame(req, res) {
  const game = await findEditableGame(req.params.id, res);
  if (!game) return;
  const body = req.body || {};
  const updates = {};
  let selectedCategories;

  if (Object.hasOwn(body, "categories")) {
    selectedCategories = Array.isArray(body.categories) && body.categories.length === 0
      ? []
      : normalizeCategories(body.categories, true);
    if (!selectedCategories) {
      return res.status(400).json({ error: "Odaberite valjane kategorije igre." });
    }
  }

  if (Object.hasOwn(body, "title")) {
    if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 120) {
      return res.status(400).json({ error: "Naziv igre mora imati 1-120 znakova." });
    }
    updates.title = body.title.trim();
  }
  if (Object.hasOwn(body, "startsAt")) {
    const startsAt = new Date(body.startsAt);
    if (Number.isNaN(startsAt.getTime()) || startsAt <= new Date()) {
      return res.status(400).json({ error: "Početak igre mora biti u budućnosti." });
    }
    updates.startsAt = startsAt;
  }
  if (Object.hasOwn(body, "secondsPerQuestion")) {
    if (!Number.isInteger(body.secondsPerQuestion) || body.secondsPerQuestion < 5 || body.secondsPerQuestion > 600) {
      return res.status(400).json({ error: "Vrijeme po pitanju mora biti između 5 i 600 sekundi." });
    }
    updates.secondsPerQuestion = body.secondsPerQuestion;
  }
  if (Object.hasOwn(body, "questionCount") || selectedCategories) {
    const requestedCount = body.questionCount ?? game.questions.length;
    if (!Number.isInteger(requestedCount) || requestedCount < 1) {
      return res.status(400).json({ error: "Broj pitanja mora biti najmanje 1." });
    }
    selectedCategories ??= game.categories || [];
    const questions = await sampleQuestions(requestedCount, selectedCategories);
    if (!questions.length) {
      return res.status(400).json({ error: "U odabranim kategorijama nema pitanja za igru." });
    }
    updates.questions = questions.map(({ text, categories, choices, correctIndex }) => ({
      text,
      categories: categories || [],
      choices,
      correctIndex,
    }));
    updates.categories = selectedCategories;
  }
  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: "Nema promjena za spremanje." });
  }

  Object.assign(game, updates);
  await game.save();
  return res.json({ game: gameSummary(game) });
}

async function deleteGame(req, res) {
  const game = await Game.findById(req.params.id);
  if (!game) return res.status(404).json({ error: "Igra nije pronadena." });
  if (!isGameExpired(game)) {
    if (game.startsAt <= new Date()) {
      return res.status(409).json({ error: "Igru nije moguće brisati prije završetka." });
    }
    if (await Participation.exists({ game: game.id })) {
      return res.status(409).json({ error: "Igru nije moguće brisati nakon prijave igrača." });
    }
  }
  await Participation.deleteMany({ game: game.id });
  await game.deleteOne();
  return res.status(204).end();
}

async function getWinners(req, res) {
  const game = await Game.findOne({ code: req.params.code }).select("title code startsAt secondsPerQuestion questions");
  if (!game) return res.status(404).json({ error: "Igra nije pronadena." });
  const entries = await Participation.find({ game: game.id }).populate("user", "username");
  await Promise.all(entries.map((entry) => {
    if (completeExpiredParticipation(entry, game)) return entry.save();
    return undefined;
  }));
  const completed = entries.filter((entry) => entry.completedAt);
  const ranked = rankPlayers(
    completed.map((entry) => ({
      username: entry.user.username,
      score: entry.answers.filter((answer) => answer.isCorrect).length,
      completedAt: entry.completedAt,
    })),
  );
  const winningScore = ranked[0]?.score ?? null;
  return res.json({
    game: { title: game.title, code: game.code },
    completedPlayers: ranked.length,
    winningScore,
    ranking: ranked,
    winners: winningScore === null ? [] : ranked.filter((player) => player.score === winningScore),
  });
}

async function listWinners(req, res) {
  const rawCategories = req.query.categories;
  const categories = rawCategories === undefined
    ? []
    : normalizeCategories(Array.isArray(rawCategories) ? rawCategories : [rawCategories], true);
  if (rawCategories !== undefined && !categories) {
    return res.status(400).json({ error: "Odaberite valjane kategorije za filtriranje." });
  }

  const [entries, games] = await Promise.all([
    Participation.find()
      .populate("user", "username")
      .populate("game", "title code categories startsAt secondsPerQuestion questions"),
    Game.find().select("questions.categories").lean(),
  ]);
  await Promise.all(entries.map((entry) => {
    if (entry.game && completeExpiredParticipation(entry, entry.game)) return entry.save();
    return undefined;
  }));
  const attempts = buildWinnerAttempts(entries, categories || []);
  const ranking = rankPlayers(attempts);
  const winningScore = ranking[0]?.score ?? null;
  return res.json({
    completedPlayers: ranking.length,
    winningScore,
    ranking,
    winners: winningScore === null ? [] : ranking.filter((player) => player.score === winningScore),
    categories: getWinnerCategories(games),
  });
}

async function createGame(req, res) {
  const body = req.body || {};
  const { title, startsAt, questionCount, secondsPerQuestion } = body;
  const startDate = new Date(startsAt);
  const selectedCategories = Object.hasOwn(body, "categories")
    ? Array.isArray(body.categories) && body.categories.length === 0
      ? []
      : normalizeCategories(body.categories, true)
    : [];
  if (Object.hasOwn(body, "categories") && !selectedCategories) {
    return res.status(400).json({ error: "Odaberite barem jednu kategoriju igre." });
  }
  if (
    typeof title !== "string" ||
    !title.trim() ||
    title.trim().length > 120 ||
    !startsAt ||
    Number.isNaN(startDate.getTime()) ||
    !Number.isInteger(questionCount) ||
    questionCount < 1 ||
    !Number.isInteger(secondsPerQuestion) ||
    secondsPerQuestion < 5 ||
    secondsPerQuestion > 600
  ) {
    return res.status(400).json({ error: "Provjerite naziv, vrijeme pocetka, broj pitanja (min. 1) i vrijeme po pitanju (5-600 sekundi)." });
  }
  if (startDate <= new Date()) {
    return res.status(400).json({ error: "Početak igre mora biti u budućnosti kako bi se igrači stigli prijaviti." });
  }

  const questions = await sampleQuestions(questionCount, selectedCategories);
  if (!questions.length) {
    return res.status(400).json({ error: "U odabranim kategorijama nema pitanja za igru." });
  }

  const game = await Game.create({
    title: title.trim(),
    code: crypto.randomBytes(6).toString("hex"),
    startsAt: startDate,
    secondsPerQuestion,
    categories: selectedCategories,
    questions: questions.map(({ text, categories, choices, correctIndex }) => ({
      text,
      categories: categories || [],
      choices,
      correctIndex,
    })),
    createdBy: req.user.id,
  });
  return res.status(201).json({ game: gameSummary(game) });
}

function gameSummary(game) {
  const questionCount = game.questionCount ?? game.questions.length;
  const endsAt = gameEndsAt({
    startsAt: game.startsAt,
    secondsPerQuestion: game.secondsPerQuestion,
    questionCount,
  });
  const now = Date.now();
  return {
    id: game.id || String(game._id),
    title: game.title,
    code: game.code,
    startsAt: game.startsAt,
    secondsPerQuestion: game.secondsPerQuestion,
    categories: game.categories || [],
    questionCount,
    participantCount: game.participantCount ?? 0,
    endsAt,
    status: now < new Date(game.startsAt).getTime()
      ? "scheduled"
      : now < endsAt.getTime() ? "in_progress" : "completed",
    playerUrl: `/game.html?code=${encodeURIComponent(game.code)}`,
  };
}

async function listGames(req, res) {
  const games = await Game.aggregate([
    { $sort: { startsAt: -1 } },
    {
      $lookup: {
        from: Participation.collection.name,
        localField: "_id",
        foreignField: "game",
        as: "participations",
      },
    },
    {
      $project: {
        title: 1,
        code: 1,
        startsAt: 1,
        secondsPerQuestion: 1,
        categories: 1,
        questionCount: { $size: "$questions" },
        participantCount: { $size: "$participations" },
      },
    },
  ]);
  res.json({ games: games.map(gameSummary) });
}

module.exports = {
  listQuestions,
  exportQuestions,
  createQuestion,
  updateQuestion,
  deleteQuestion,
  createUser,
  listUsers,
  updateUser,
  deleteUser,
  createGame,
  listGames,
  updateGame,
  deleteGame,
  getWinners,
  listWinners,
};
