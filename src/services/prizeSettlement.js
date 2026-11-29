const crypto = require("node:crypto");
const Game = require("../models/Game");
const Payment = require("../models/Payment");
const Participation = require("../models/Participation");
const User = require("../models/User");
const { isGameExpired } = require("./gameTiming");
const { prizeAwards, luckyLoserCandidates, luckyLoserAward } = require("./prizePolicy");
const { stripe, stripePaymentsEnabled } = require("./stripe");

const RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
const WORKER_INTERVAL_MS = 30_000;

async function planSettlement(game) {
  const pendingWithdrawals = await Payment.find({
    game: game.id, status: "refund_pending", refundReason: "withdrawal", refundParticipation: { $ne: null },
  }).select("refundParticipation");
  if (pendingWithdrawals.length && await Participation.exists({
    _id: { $in: pendingWithdrawals.map((payment) => payment.refundParticipation) },
  })) return;

  const entries = await Participation.find({ game: game.id }).select("_id");
  const locked = [];
  for (const entry of entries) {
    const participation = await Participation.findOneAndUpdate(
      { _id: entry.id, prizeLockedAt: null },
      { $set: { prizeLockedAt: new Date() }, $inc: { __v: 1 } },
      { new: true },
    ) || await Participation.findById(entry.id);
    if (participation) locked.push(participation);
  }
  const users = await User.find({ _id: { $in: locked.map((entry) => entry.user) } }).select("username");
  const usernames = new Map(users.map((user) => [String(user.id), user.username]));
  const input = locked.map((entry) => {
    const username = usernames.get(String(entry.user));
    if (!username) throw new Error(`Nedostaje korisnik prijavljen u igru ${game.id}.`);
    return { user: entry.user, username, answers: entry.answers };
  });
  const awards = prizeAwards(input, {
    firstPrizeCents: game.firstPrizeCents || 0,
    secondPrize: game.secondPrize || "",
    thirdPrize: game.thirdPrize || "",
  });
  const lucky = luckyLoserCandidates(input, awards, game.luckyLoserPrize || "");
  if (lucky.status === "chosen") awards.push(luckyLoserAward(lucky.candidates[0], game.luckyLoserPrize));
  await Game.updateOne(
    { _id: game.id, "prizeSettlement.status": "waiting" },
    { $set: {
      "prizeSettlement.status": "planned",
      "prizeSettlement.awards": awards,
      "prizeSettlement.luckyStatus": lucky.status,
      "prizeSettlement.luckyCandidates": lucky.status === "pending" ? lucky.candidates : [],
    } },
  );
}

async function setAward(gameId, awardId, expectedStatus, changes) {
  const update = {};
  for (const [key, value] of Object.entries(changes)) update[`prizeSettlement.awards.$.${key}`] = value;
  return Game.updateOne(
    { _id: gameId, "prizeSettlement.awards": { $elemMatch: { _id: awardId, status: expectedStatus } } },
    { $set: update },
  );
}

async function prepareAward(game, award) {
  const user = await User.findById(award.user).select("+stripeConnectAccountId");
  if (!user) throw new Error(`Nedostaje dobitnik nagrade ${award.id}.`);
  if (!user.stripeConnectAccountId) {
    await setAward(game.id, award.id, "queued", { status: "manual" });
    return;
  }
  if (!stripePaymentsEnabled) throw new Error("Stripe nije konfiguriran za prijenos nagrade.");
  const account = await stripe.accounts.retrieve(user.stripeConnectAccountId);
  if (account.capabilities?.transfers !== "active" || !account.payouts_enabled) {
    await setAward(game.id, award.id, "queued", { status: "manual" });
    return;
  }
  await setAward(game.id, award.id, "queued", {
    status: "processing", destination: account.id, startedAt: new Date(), attemptId: crypto.randomUUID(),
  });
}

async function processTransfer(game, award) {
  const group = `kviza-game-${game.id}`;
  let existing = null;
  for await (const transfer of stripe.transfers.list({ transfer_group: group, limit: 100 })) {
    if (transfer.metadata?.awardId !== String(award.id)) continue;
    if (
      existing || transfer.reversed || transfer.amount_reversed > 0 ||
      transfer.amount !== award.amountCents || transfer.currency !== "eur" ||
      transfer.destination !== award.destination || transfer.metadata?.gameId !== String(game.id)
    ) {
      await setAward(game.id, award.id, "processing", { status: "review", failureCode: "transfer_mismatch" });
      throw new Error(`Stripe prijenos za nagradu ${award.id} zahtijeva ručnu provjeru.`);
    }
    existing = transfer;
  }
  if (existing) {
    await setAward(game.id, award.id, "processing", { status: "transferred", transferId: existing.id });
    return;
  }
  if (!award.attemptId || !award.startedAt || Date.now() - new Date(award.startedAt).getTime() >= RETRY_WINDOW_MS) {
    await setAward(game.id, award.id, "processing", { status: "review", failureCode: "unconfirmed" });
    console.error(`Istekao je rok sigurne provjere Stripe prijenosa za nagradu ${award.id}.`);
    return;
  }
  try {
    const transfer = await stripe.transfers.create({
      amount: award.amountCents,
      currency: "eur",
      destination: award.destination,
      transfer_group: group,
      metadata: { gameId: String(game.id), awardId: String(award.id) },
    }, { idempotencyKey: `kviza-prize-${award.id}-${award.attemptId}` });
    if (
      !transfer.id || transfer.amount !== award.amountCents || transfer.currency !== "eur" ||
      transfer.destination !== award.destination || transfer.reversed || transfer.amount_reversed > 0
    ) {
      await setAward(game.id, award.id, "processing", { status: "review", failureCode: "transfer_mismatch" });
      throw new Error(`Stripe prijenos za nagradu ${award.id} zahtijeva ručnu provjeru.`);
    }
    await setAward(game.id, award.id, "processing", { status: "transferred", transferId: transfer.id });
  } catch (error) {
    if (error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 409 && error.statusCode !== 429) {
      await setAward(game.id, award.id, "processing", {
        status: "review", failureCode: error.code === "balance_insufficient" ? "balance_insufficient" : "stripe_rejected",
      });
    }
    throw error;
  }
}

async function processGame(game) {
  if (!isGameExpired(game)) return;
  if (game.prizeSettlement.status === "waiting") {
    await planSettlement(game);
    game = await Game.findById(game.id);
  }
  if (game?.prizeSettlement?.status !== "planned") return;
  for (const award of game.prizeSettlement.awards) {
    if (award.status === "queued") await prepareAward(game, award);
  }
  game = await Game.findById(game.id);
  for (const award of game.prizeSettlement.awards) {
    if (award.status === "processing") await processTransfer(game, award);
  }
}

async function runPrizeSettlement() {
  const games = await Game.find({
    "prizeSettlement.status": { $in: ["waiting", "planned"] },
    startsAt: { $lte: new Date() },
  });
  for (const game of games) {
    if (!isGameExpired(game) || (game.prizeSettlement.status === "planned" &&
      !game.prizeSettlement.awards.some((award) => ["queued", "processing"].includes(award.status)))) continue;
    try {
      await processGame(game);
    } catch (error) {
      console.error(`Obrada nagrada za igru ${game.id} nije uspjela:`, error);
    }
  }
}

function startPrizeWorker() {
  async function tick() {
    try {
      await runPrizeSettlement();
    } catch (error) {
      console.error("Obrada nagrada nije uspjela:", error);
    } finally {
      setTimeout(tick, WORKER_INTERVAL_MS);
    }
  }
  tick();
}

module.exports = { planSettlement, processTransfer, processGame, runPrizeSettlement, startPrizeWorker };
