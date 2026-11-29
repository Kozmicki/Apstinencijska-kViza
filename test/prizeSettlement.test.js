const assert = require("node:assert/strict");
const test = require("node:test");

process.env.MONGODB_URI = "mongodb://127.0.0.1/test";
process.env.JWT_SECRET = "test-secret-with-at-least-32-characters";
process.env.ADMIN_USERNAME = "test-admin";
process.env.ADMIN_PASSWORD = "test-password";
process.env.STRIPE_SECRET_KEY = "sk_test_placeholder";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_placeholder";

const Game = require("../src/models/Game");
const Payment = require("../src/models/Payment");
const Participation = require("../src/models/Participation");
const User = require("../src/models/User");
const { stripe } = require("../src/services/stripe");
const { planSettlement, processTransfer, processGame } = require("../src/services/prizeSettlement");

function setup(t, overrides = {}) {
  const award = {
    id: "award1", user: "user1", status: "processing", amountCents: 500,
    destination: "acct_test_1", startedAt: new Date(), attemptId: "attempt1", ...overrides,
  };
  const game = {
    id: "game1", startsAt: new Date("2020-01-01"), secondsPerQuestion: 30,
    questions: [{}], prizeSettlement: { status: "planned", awards: [award] },
  };
  t.mock.method(Game, "updateOne", async (filter, update) => {
    const expected = filter["prizeSettlement.awards"].$elemMatch;
    if (expected._id !== award.id || expected.status !== award.status) return { matchedCount: 0 };
    for (const [field, value] of Object.entries(update.$set)) {
      award[field.replace("prizeSettlement.awards.$.", "")] = value;
    }
    return { matchedCount: 1 };
  });
  t.mock.method(stripe.transfers, "list", () => (async function* () {})());
  const create = t.mock.method(stripe.transfers, "create", async () => ({
    id: "tr_test_1", amount: 500, currency: "eur", destination: "acct_test_1",
  }));
  return { award, game, create };
}

test("Stripe transfer uses the persisted recipient, exact amount and stable idempotency key", async (t) => {
  const { award, game, create } = setup(t);
  await processTransfer(game, award);
  assert.equal(award.status, "transferred");
  assert.equal(award.transferId, "tr_test_1");
  assert.deepEqual(create.mock.calls[0].arguments, [{
    amount: 500, currency: "eur", destination: "acct_test_1", transfer_group: "kviza-game-game1",
    metadata: { gameId: "game1", awardId: "award1" },
  }, { idempotencyKey: "kviza-prize-award1-attempt1" }]);
});

test("a previously created transfer is recovered without sending another", async (t) => {
  const { award, game, create } = setup(t);
  stripe.transfers.list.mock.mockImplementation(() => (async function* () {
    yield { id: "tr_existing", amount: 500, currency: "eur", destination: "acct_test_1", metadata: { gameId: "game1", awardId: "award1" } };
  })());
  await processTransfer(game, award);
  assert.equal(award.status, "transferred");
  assert.equal(award.transferId, "tr_existing");
  assert.equal(create.mock.callCount(), 0);
});

test("an uncertain error is retried using the same parameters and idempotency key", async (t) => {
  const { award, game, create } = setup(t);
  let attempts = 0;
  create.mock.mockImplementation(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("network error");
    return { id: "tr_test_1", amount: 500, currency: "eur", destination: "acct_test_1" };
  });
  await assert.rejects(processTransfer(game, award), /network error/);
  assert.equal(award.status, "processing");
  await processTransfer(game, award);
  assert.equal(award.status, "transferred");
  assert.deepEqual(create.mock.calls[0].arguments, create.mock.calls[1].arguments);
});

test("uncertain transfers past the safe retry window require review, not another transfer", async (t) => {
  const { award, game, create } = setup(t, { startedAt: new Date(Date.now() - 24 * 60 * 60 * 1000) });
  t.mock.method(console, "error", () => {});
  await processTransfer(game, award);
  assert.equal(award.status, "review");
  assert.equal(create.mock.callCount(), 0);
});

test("mismatched and reversed transfers require review", async (t) => {
  const { award, game, create } = setup(t);
  stripe.transfers.list.mock.mockImplementation(() => (async function* () {
    yield { id: "tr_bad", amount: 500, currency: "eur", destination: "acct_test_1", reversed: true, metadata: { gameId: "game1", awardId: "award1" } };
  })());
  await assert.rejects(processTransfer(game, award), /ručnu provjeru/);
  assert.equal(award.status, "review");
  assert.equal(create.mock.callCount(), 0);
});

test("a rejected transfer is surfaced for review, not treated as paid", async (t) => {
  const { award, game, create } = setup(t);
  create.mock.mockImplementation(async () => {
    const error = new Error("insufficient funds");
    error.statusCode = 400;
    error.code = "balance_insufficient";
    throw error;
  });
  await assert.rejects(processTransfer(game, award), /insufficient funds/);
  assert.equal(award.status, "review");
  assert.equal(award.failureCode, "balance_insufficient");
});

test("a winner without a connected account is recorded for manual payout", async (t) => {
  const { award, game, create } = setup(t, { status: "queued", destination: null, startedAt: null });
  t.mock.method(User, "findById", () => ({ select: async () => ({ stripeConnectAccountId: null }) }));
  t.mock.method(Game, "findById", async () => game);
  await processGame(game);
  assert.equal(award.status, "manual");
  assert.equal(create.mock.callCount(), 0);
});

test("settlement snapshots answered players and records text prizes for manual delivery", async (t) => {
  const game = { id: "game1", firstPrizeCents: 500, secondPrize: "Knjiga", thirdPrize: "" };
  const entries = [
    { id: "p1", user: "u1", answers: [{ selectedIndex: 0, isCorrect: true }] },
    { id: "p2", user: "u2", answers: [{ selectedIndex: 1, isCorrect: false }] },
    { id: "p3", user: "u3", answers: [{ selectedIndex: null, isCorrect: false }] },
  ];
  t.mock.method(Payment, "find", () => ({ select: async () => [] }));
  t.mock.method(Participation, "find", () => ({ select: async () => entries }));
  const locks = t.mock.method(Participation, "findOneAndUpdate", async (filter) => entries.find((entry) => entry.id === filter._id));
  t.mock.method(User, "find", () => ({ select: async () => [
    { id: "u1", username: "Ana" }, { id: "u2", username: "Boris" }, { id: "u3", username: "Cedo" },
  ] }));
  const update = t.mock.method(Game, "updateOne", async () => ({ matchedCount: 1 }));
  await planSettlement(game);
  const awards = update.mock.calls[0].arguments[1].$set["prizeSettlement.awards"];
  assert.equal(locks.mock.callCount(), 3);
  assert.deepEqual(awards.map(({ username, kind, amountCents, description, status }) => ({ username, kind, amountCents, description, status })), [
    { username: "Ana", kind: "cash", amountCents: 500, description: "", status: "queued" },
    { username: "Boris", kind: "item", amountCents: null, description: "Knjiga", status: "manual" },
  ]);
});

test("settlement waits while an unremoved withdrawal is still being processed", async (t) => {
  t.mock.method(Payment, "find", () => ({ select: async () => [{ refundParticipation: "p1" }] }));
  t.mock.method(Participation, "exists", async () => true);
  const update = t.mock.method(Game, "updateOne", async () => {});
  await planSettlement({ id: "game1" });
  assert.equal(update.mock.callCount(), 0);
});
