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
const { stripe } = require("../src/services/stripe");
const { entryStatus } = require("../src/controllers/gameController");

function setup(t, overrides = {}) {
  const game = {
    id: "game1",
    startsAt: new Date("2099-01-01T12:00:00Z"),
    secondsPerQuestion: 30,
    questions: [{}],
    entryFeeCents: 500,
    ...overrides,
  };
  const payment = {
    id: "payment1",
    game: "game1",
    user: "user1",
    status: "pending",
    amountCents: 500,
    currency: "eur",
    attemptId: "attempt1",
    stripeSessionId: "cs_test_1",
    async save() {},
  };
  const session = {
    id: "cs_test_1",
    client_reference_id: "payment1",
    mode: "payment",
    status: "complete",
    payment_status: "paid",
    amount_total: 500,
    currency: "eur",
    payment_intent: "pi_test_1",
    metadata: {
      paymentId: "payment1",
      attemptId: "attempt1",
      gameId: "game1",
      userId: "user1",
    },
  };
  t.mock.method(Game, "findOne", async () => game);
  t.mock.method(Game, "findById", () => ({ select: async () => game }));
  t.mock.method(Payment, "findOne", async () => payment);
  t.mock.method(Payment, "findById", async () => payment);
  t.mock.method(Payment, "findOneAndUpdate", async (filter, update) => {
    if (payment.status !== filter.status) return null;
    Object.assign(payment, update.$set);
    return payment;
  });
  t.mock.method(Payment, "updateOne", async (filter, update) => {
    Object.assign(payment, update.$set);
    return { matchedCount: 1 };
  });
  t.mock.method(Participation, "findOne", async () => null);
  const createParticipation = t.mock.method(Participation, "findOneAndUpdate", async () => ({
    completedAt: null,
  }));
  t.mock.method(stripe.checkout.sessions, "retrieve", async () => session);
  const req = { params: { code: "gamecode" }, user: { id: "user1", role: "player" } };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  return { payment, session, createParticipation, req, res };
}

test("entry checks Stripe and joins a paid player even if the webhook has not arrived", async (t) => {
  const { payment, createParticipation, req, res } = setup(t);
  await entryStatus(req, res);
  assert.equal(payment.status, "paid");
  assert.equal(res.body.joined, true);
  assert.equal(res.body.paymentStatus, "paid");
  assert.ok(createParticipation.mock.callCount() > 0);
});

test("entry never admits a player for an unpaid Stripe session", async (t) => {
  const { payment, session, createParticipation, req, res } = setup(t);
  session.payment_status = "unpaid";
  await entryStatus(req, res);
  assert.equal(payment.status, "pending");
  assert.equal(res.body.joined, false);
  assert.equal(createParticipation.mock.callCount(), 0);
});

test("a stale checkout confirmation cannot overwrite a refund in progress", async (t) => {
  const { payment, createParticipation, req, res } = setup(t);
  Payment.findOneAndUpdate.mock.mockImplementation(async () => {
    payment.status = "refund_pending";
    return null;
  });
  await entryStatus(req, res);
  assert.equal(payment.status, "refund_pending");
  assert.equal(res.body.joined, false);
  assert.equal(createParticipation.mock.callCount(), 0);
});

test("entry rejects a paid Stripe session that does not match the stored amount", async (t) => {
  const { payment, session, createParticipation, req, res } = setup(t);
  session.amount_total = 100;
  t.mock.method(console, "error", () => {});
  await entryStatus(req, res);
  assert.equal(payment.status, "pending");
  assert.equal(res.statusCode, 409);
  assert.equal(createParticipation.mock.callCount(), 0);
});

test("entry refunds a payment confirmed after the game ends", async (t) => {
  const { payment, createParticipation, req, res } = setup(t, {
    startsAt: new Date("2020-01-01T12:00:00Z"),
  });
  const refund = t.mock.method(stripe.refunds, "create", async () => ({
    id: "re_test_1",
    status: "succeeded",
  }));
  await entryStatus(req, res);
  assert.equal(payment.status, "refunded");
  assert.equal(res.body.joined, false);
  assert.equal(res.body.paymentStatus, "refunded");
  assert.equal(refund.mock.callCount(), 1);
  assert.equal(createParticipation.mock.callCount(), 0);
});

test("Stripe retrieval errors are surfaced without granting access", async (t) => {
  const { payment, createParticipation, req, res } = setup(t);
  stripe.checkout.sessions.retrieve.mock.mockImplementation(async () => {
    throw new Error("Stripe unavailable");
  });
  await assert.rejects(entryStatus(req, res), /Stripe unavailable/);
  assert.equal(payment.status, "pending");
  assert.equal(createParticipation.mock.callCount(), 0);
});
