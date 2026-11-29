const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const User = require("../models/User");
const Question = require("../models/Question");
const Game = require("../models/Game");
const Participation = require("../models/Participation");
const Payment = require("../models/Payment");
const serializeQuestionsCsv = require("../services/questionCsv");
const { completeExpiredParticipation } = require("../services/gameProgress");
const { gameEndsAt, isGameExpired } = require("../services/gameTiming");
const { normalizeCategories, categoryFilter } = require("../services/questionCategories");
const rankPlayers = require("../services/playerRanking");
const { buildWinnerAttempts, getWinnerCategories } = require("../services/winnerAttempts");
const { isValidEntryFeeCents } = require("../services/paymentPolicy");
const { isValidPrizes, luckyLoserAward } = require("../services/prizePolicy");
const { stripePaymentsEnabled } = require("../services/stripe");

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

  if (await Payment.exists({ user: user.id, status: { $in: ["pending", "refund_pending", "refund_failed"] } })) {
    return res.status(409).json({ error: "Korisnika nije moguće ukloniti dok se naplata ili povrat obrađuje." });
  }
  const gameIds = await Participation.distinct("game", { user: user.id });
  if (await Game.exists({
    $or: [
      { "prizeSettlement.awards.user": user.id },
      { "prizeSettlement.luckyCandidates.user": user.id },
      { _id: { $in: gameIds }, "prizeSettlement.status": "waiting" },
    ],
  })) {
    return res.status(409).json({ error: "Korisnika nije moguće ukloniti dok postoji evidencija nagrade ili prijava u igru s nagradama." });
  }
  await Participation.deleteMany({ user: user.id });
  await Payment.deleteMany({ user: user.id });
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
  if (await Payment.exists({ game: game.id, status: { $nin: ["expired", "refunded"] } })) {
    res.status(409).json({ error: "Igru nije moguće mijenjati dok postoji aktivna ili plaćena kotizacija." });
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
  if (Object.hasOwn(body, "entryFeeCents")) {
    if (!isValidEntryFeeCents(body.entryFeeCents)) {
      return res.status(400).json({ error: "Kotizacija mora biti iznos u centima između 0 i 99.999.999." });
    }
    if (body.entryFeeCents > 0 && !stripePaymentsEnabled) {
      return res.status(503).json({ error: "Prije postavljanja kotizacije konfigurirajte Stripe ključeve." });
    }
    updates.entryFeeCents = body.entryFeeCents;
  }
  if (["firstPrizeCents", "secondPrize", "thirdPrize", "luckyLoserPrize"].some((key) => Object.hasOwn(body, key))) {
    const prizes = {
      firstPrizeCents: Object.hasOwn(body, "firstPrizeCents") ? body.firstPrizeCents : game.firstPrizeCents || 0,
      secondPrize: Object.hasOwn(body, "secondPrize") ? body.secondPrize : game.secondPrize || "",
      thirdPrize: Object.hasOwn(body, "thirdPrize") ? body.thirdPrize : game.thirdPrize || "",
      luckyLoserPrize: Object.hasOwn(body, "luckyLoserPrize") ? body.luckyLoserPrize : game.luckyLoserPrize || "",
    };
    if (!isValidPrizes(prizes)) {
      return res.status(400).json({ error: "Provjerite iznos prve nagrade i opise ostalih nagrada (najviše 200 znakova)." });
    }
    if (prizes.firstPrizeCents > 0 && !stripePaymentsEnabled) {
      return res.status(503).json({ error: "Prije postavljanja nagrada konfigurirajte Stripe ključeve." });
    }
    updates.firstPrizeCents = prizes.firstPrizeCents;
    updates.secondPrize = prizes.secondPrize.trim();
    updates.thirdPrize = prizes.thirdPrize.trim();
    updates.luckyLoserPrize = prizes.luckyLoserPrize.trim();
    updates.prizeSettlement = (updates.firstPrizeCents > 0 || updates.secondPrize || updates.thirdPrize || updates.luckyLoserPrize)
      ? { status: "waiting", awards: [] }
      : null;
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
  if (game.prizeSettlement?.status === "planned" || (isGameExpired(game) && game.prizeSettlement?.status === "waiting")) {
    return res.status(409).json({ error: "Igru nije moguće obrisati jer se obrađuju ili čuvaju nagrade." });
  }
  if (!isGameExpired(game)) {
    if (game.startsAt <= new Date()) {
      return res.status(409).json({ error: "Igru nije moguće brisati prije završetka." });
    }
    if (await Participation.exists({ game: game.id })) {
      return res.status(409).json({ error: "Igru nije moguće brisati nakon prijave igrača." });
    }
  }
  if (await Payment.exists({ game: game.id, status: { $nin: ["expired", "refunded"] } })) {
    return res.status(409).json({ error: "Igru nije moguće obrisati dok postoji aktivna Stripe naplata." });
  }
  await Participation.deleteMany({ game: game.id });
  await Payment.deleteMany({ game: game.id });
  await game.deleteOne();
  return res.status(204).end();
}

async function getPrizes(req, res) {
  const game = await Game.findOne({ code: req.params.code }).select("prizeSettlement");
  if (!game) return res.status(404).json({ error: "Igra nije pronađena." });
  return res.json({
    status: game.prizeSettlement?.status || null,
    luckyStatus: game.prizeSettlement?.luckyStatus || "disabled",
    luckyCandidates: (game.prizeSettlement?.luckyCandidates || []).map((candidate) => ({
      userId: String(candidate.user), username: candidate.username, answered: candidate.answered,
    })),
    awards: (game.prizeSettlement?.awards || []).map((award) => ({
      id: award.id,
      username: award.username,
      rank: award.rank,
      score: award.score,
      kind: award.kind,
      amountCents: award.amountCents,
      description: award.description,
      status: award.status,
      failureCode: award.failureCode,
      transferId: award.transferId,
    })),
  });
}

async function selectLuckyLoser(req, res) {
  const game = await Game.findById(req.params.id).select("luckyLoserPrize prizeSettlement");
  if (!game) return res.status(404).json({ error: "Igra nije pronađena." });
  const candidate = game.prizeSettlement?.luckyCandidates.find((item) => String(item.user) === req.body?.userId);
  if (game.prizeSettlement?.luckyStatus !== "pending" || !candidate) {
    return res.status(409).json({ error: "Igrač nije među kandidatima za Lucky loser nagradu." });
  }
  const result = await Game.updateOne(
    { _id: game.id, "prizeSettlement.luckyStatus": "pending", "prizeSettlement.luckyCandidates.user": candidate.user },
    {
      $set: { "prizeSettlement.luckyStatus": "chosen", "prizeSettlement.luckyCandidates": [] },
      $push: { "prizeSettlement.awards": luckyLoserAward(candidate, game.luckyLoserPrize) },
    },
  );
  if (!result.matchedCount) return res.status(409).json({ error: "Lucky loser nagrada je već dodijeljena." });
  return res.json({ status: "chosen" });
}

async function retryPrize(req, res) {
  const result = await Game.updateOne(
    { _id: req.params.id, "prizeSettlement.awards": { $elemMatch: {
      _id: req.params.awardId, status: "review", failureCode: "balance_insufficient", transferId: null,
    } } },
    { $set: {
      "prizeSettlement.awards.$.status": "queued",
      "prizeSettlement.awards.$.failureCode": null,
      "prizeSettlement.awards.$.destination": null,
      "prizeSettlement.awards.$.startedAt": null,
      "prizeSettlement.awards.$.attemptId": null,
    } },
  );
  if (!result.matchedCount) return res.status(409).json({ error: "Nagradu nije moguće sigurno ponovno poslati. Provjerite status u Stripeu." });
  return res.json({ status: "queued" });
}

async function confirmManualPrize(req, res) {
  const result = await Game.updateOne(
    { _id: req.params.id, "prizeSettlement.awards": { $elemMatch: { _id: req.params.awardId, status: "manual" } } },
    { $set: {
      "prizeSettlement.awards.$.status": "manual_paid",
      "prizeSettlement.awards.$.manualPaidAt": new Date(),
      "prizeSettlement.awards.$.manualPaidBy": req.user.id,
    } },
  );
  if (!result.matchedCount) return res.status(409).json({ error: "Nagrada nije dostupna za potvrdu ručne isplate." });
  return res.json({ status: "manual_paid" });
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
  const { title, startsAt, questionCount, secondsPerQuestion, entryFeeCents = 0,
    firstPrizeCents = 0, secondPrize = "", thirdPrize = "", luckyLoserPrize = "" } = body;
  const prizes = { firstPrizeCents, secondPrize, thirdPrize, luckyLoserPrize };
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
    secondsPerQuestion > 600 ||
    !isValidEntryFeeCents(entryFeeCents) ||
    !isValidPrizes(prizes)
  ) {
    return res.status(400).json({ error: "Provjerite naziv, vrijeme pocetka, broj pitanja (min. 1) i vrijeme po pitanju (5-600 sekundi)." });
  }
  if (startDate <= new Date()) {
    return res.status(400).json({ error: "Početak igre mora biti u budućnosti kako bi se igrači stigli prijaviti." });
  }
  if ((entryFeeCents > 0 || firstPrizeCents > 0) && !stripePaymentsEnabled) {
    return res.status(503).json({ error: "Prije postavljanja kotizacije konfigurirajte Stripe ključeve." });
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
    entryFeeCents,
    firstPrizeCents,
    secondPrize: secondPrize.trim(),
    thirdPrize: thirdPrize.trim(),
    luckyLoserPrize: luckyLoserPrize.trim(),
    prizeSettlement: (firstPrizeCents > 0 || secondPrize.trim() || thirdPrize.trim() || luckyLoserPrize.trim()) ? { status: "waiting", awards: [] } : null,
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
    entryFeeCents: game.entryFeeCents || 0,
    firstPrizeCents: game.firstPrizeCents || 0,
    secondPrize: game.secondPrize || "",
    thirdPrize: game.thirdPrize || "",
    luckyLoserPrize: game.luckyLoserPrize || "",
    prizeSettlementStatus: game.prizeSettlement?.status || null,
    categories: game.categories || [],
    questionCount,
    participantCount: game.participantCount ?? 0,
    activePaymentCount: game.activePaymentCount ?? 0,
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
      $lookup: {
        from: Payment.collection.name,
        let: { gameId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$game", "$$gameId"] },
                  { $ne: ["$status", "expired"] },
                  { $ne: ["$status", "refunded"] },
                ],
              },
            },
          },
          { $count: "count" },
        ],
        as: "activePayments",
      },
    },
    {
      $project: {
        title: 1,
        code: 1,
        startsAt: 1,
        secondsPerQuestion: 1,
        entryFeeCents: 1,
        firstPrizeCents: 1,
        secondPrize: 1,
        thirdPrize: 1,
        luckyLoserPrize: 1,
        prizeSettlement: 1,
        categories: 1,
        questionCount: { $size: "$questions" },
        participantCount: { $size: "$participations" },
        activePaymentCount: { $ifNull: [{ $arrayElemAt: ["$activePayments.count", 0] }, 0] },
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
  getPrizes,
  selectLuckyLoser,
  retryPrize,
  confirmManualPrize,
  listWinners,
};
