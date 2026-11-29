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
const { leaveGame, entryStatus } = require("../src/controllers/gameController");
const { createCheckoutSession, webhook } = require("../src/controllers/paymentController");

function matches(record, filter) {
  if (!record) return false;
  return Object.entries(filter).every(([key, value]) => {
    if (key === "$or") return value.some((condition) => matches(record, condition));
    if (key === "$expr") return Date.now() < value.$lt[1].getTime();
    const actual = key === "_id" ? record._id || record.id : record[key];
    if (value && typeof value === "object" && "$in" in value) return value.$in.includes(actual);
    if (value && typeof value === "object" && "$ne" in value) return actual !== value.$ne;
    return value === null ? actual == null : actual === value;
  });
}

function setup(t, overrides = {}) {
  const game = {
    id: "game1", code: "gamecode", title: "Kviz",
    startsAt: new Date(Date.now() - 10_000), secondsPerQuestion: 300,
    questions: [{}], entryFeeCents: 500,
  };
  const payment = {
    id: "payment1", game: game.id, user: "user1", status: "paid",
    amountCents: 500, currency: "eur", attemptId: "attempt1",
    stripeSessionId: "cs_test_1", stripeRefundId: null, refundReason: null,
    ...overrides.payment,
  };
  let participation = { _id: "participation1", game: game.id, user: "user1", completedAt: null, ...overrides.participation };
  const session = {
    id: payment.stripeSessionId, mode: "payment", status: "complete", payment_status: "paid",
    client_reference_id: payment.id, amount_total: 500, currency: "eur", payment_intent: "pi_test_1",
    metadata: { paymentId: payment.id, attemptId: payment.attemptId, gameId: game.id, userId: payment.user },
  };
  t.mock.method(Game, "findOne", async () => game);
  t.mock.method(Payment, "findOne", async (filter) => matches(payment, filter) ? { ...payment } : null);
  t.mock.method(Payment, "findById", async () => ({ ...payment }));
  t.mock.method(Payment, "findOneAndUpdate", async (filter, update) => {
    if (!matches(payment, filter)) return null;
    Object.assign(payment, update.$set);
    return { ...payment };
  });
  t.mock.method(Payment, "updateOne", async (filter, update) => {
    if (!matches(payment, filter)) return { matchedCount: 0 };
    Object.assign(payment, update.$set);
    return { matchedCount: 1 };
  });
  t.mock.method(Participation, "findOne", async (filter) => matches(participation, filter) ? participation : null);
  t.mock.method(Participation, "exists", async (filter) => matches(participation, filter));
  t.mock.method(Participation, "deleteOne", async (filter) => {
    if (!matches(participation, filter)) return { deletedCount: 0 };
    participation = null;
    return { deletedCount: 1 };
  });
  t.mock.method(stripe.checkout.sessions, "retrieve", async () => session);
  t.mock.method(stripe.refunds, "list", () => (async function* () {})());
  const refund = t.mock.method(stripe.refunds, "create", async () => ({ id: "re_test_1", status: "succeeded" }));
  const req = {
    params: { code: game.code }, user: { id: payment.user, role: "player" },
    app: { locals: { publicOrigin: "https://quiz.example" } },
  };
  const response = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; },
  });
  return { game, payment, session, refund, req, response, participation: () => participation };
}

test("withdrawal during the game requests the full refund once and removes the entry", async (t) => {
  const { payment, refund, req, response, participation } = setup(t);
  const res = response();
  await leaveGame(req, res);
  assert.equal(res.body.refundStatus, "refunded");
  assert.equal(payment.status, "refunded");
  assert.equal(participation(), null);
  assert.equal(refund.mock.calls[0].arguments[0].payment_intent, "pi_test_1");
  assert.equal(refund.mock.calls[0].arguments[0].amount, undefined);
  assert.equal(refund.mock.calls[0].arguments[1].idempotencyKey, "kviza-withdraw-refund-cs_test_1");
  await leaveGame(req, response());
  assert.equal(refund.mock.callCount(), 1);
});

test("pending refunds block a new checkout and are reconciled on the game page", async (t) => {
  const { payment, refund, req, response, participation } = setup(t);
  refund.mock.mockImplementation(async () => ({ id: "re_test_1", status: "pending" }));
  t.mock.method(stripe.refunds, "retrieve", async () => ({ id: "re_test_1", status: "succeeded" }));
  const leaveRes = response();
  await leaveGame(req, leaveRes);
  assert.equal(leaveRes.body.refundStatus, "refund_pending");
  assert.equal(participation(), null);
  const checkoutRes = response();
  await createCheckoutSession(req, checkoutRes);
  assert.equal(checkoutRes.statusCode, 409);
  assert.match(checkoutRes.body.error, /Povrat/);
  const entryRes = response();
  await entryStatus(req, entryRes);
  assert.equal(payment.status, "refunded");
  assert.equal(entryRes.body.joined, false);
  assert.equal(entryRes.body.paymentStatus, "refunded");
});

test("webhook confirms the pending refund without applying an old event to a new attempt", async (t) => {
  const { payment, refund, req, response } = setup(t);
  refund.mock.mockImplementation(async () => ({ id: "re_test_1", status: "pending" }));
  await leaveGame(req, response());
  t.mock.method(stripe.webhooks, "constructEvent", () => ({
    type: "refund.updated",
    data: { object: {
      id: "re_test_1", status: "succeeded",
      metadata: { paymentId: "payment1", attemptId: "attempt1" },
    } },
  }));
  const webhookReq = { body: Buffer.from("event"), get: () => "signature" };
  await webhook(webhookReq, response());
  assert.equal(payment.status, "refunded");
  payment.status = "pending";
  payment.attemptId = "attempt2";
  payment.stripeRefundId = null;
  await webhook(webhookReq, response());
  assert.equal(payment.status, "pending");
  assert.equal(payment.stripeRefundId, null);
});

test("an uncertain Stripe response is retried with the same idempotency key", async (t) => {
  const { payment, refund, req, response, participation } = setup(t);
  t.mock.method(console, "error", () => {});
  let attempts = 0;
  refund.mock.mockImplementation(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("network error");
    return { id: "re_test_1", status: "succeeded" };
  });
  const leaveRes = response();
  await leaveGame(req, leaveRes);
  assert.equal(leaveRes.statusCode, 502);
  assert.equal(payment.status, "refund_pending");
  assert.equal(participation(), null);
  const entryRes = response();
  await entryStatus(req, entryRes);
  assert.equal(entryRes.body.paymentStatus, "refunded");
  assert.deepEqual(refund.mock.calls[0].arguments, refund.mock.calls[1].arguments);
});

test("an existing refund is recovered instead of creating another after an uncertain response", async (t) => {
  const { payment, refund, req, response } = setup(t);
  t.mock.method(console, "error", () => {});
  refund.mock.mockImplementation(async () => { throw new Error("network error"); });
  await leaveGame(req, response());
  stripe.refunds.list.mock.mockImplementation(() => (async function* () {
    yield {
      id: "re_existing", status: "succeeded",
      metadata: { paymentId: "payment1", attemptId: "attempt1", checkoutSessionId: "cs_test_1" },
    };
  })());
  const res = response();
  await entryStatus(req, res);
  assert.equal(payment.status, "refunded");
  assert.equal(payment.stripeRefundId, "re_existing");
  assert.equal(refund.mock.callCount(), 1);
});

test("completion racing with withdrawal prevents the refund and restores paid status", async (t) => {
  const { payment, refund, req, response, participation } = setup(t);
  Participation.deleteOne.mock.mockImplementation(async () => {
    participation().completedAt = new Date();
    return { deletedCount: 0 };
  });
  const res = response();
  await leaveGame(req, res);
  assert.equal(res.statusCode, 409);
  assert.equal(payment.status, "paid");
  assert.equal(refund.mock.callCount(), 0);
});

test("failed refunds are reported and never start another payment", async (t) => {
  const { payment, refund, req, response } = setup(t);
  refund.mock.mockImplementation(async () => ({ id: "re_test_1", status: "failed" }));
  const leaveRes = response();
  await leaveGame(req, leaveRes);
  assert.equal(leaveRes.statusCode, 409);
  assert.equal(payment.status, "refund_failed");
  const checkoutRes = response();
  await createCheckoutSession(req, checkoutRes);
  assert.equal(checkoutRes.statusCode, 409);
  assert.match(checkoutRes.body.error, /administratoru/);
  assert.equal(refund.mock.callCount(), 1);
});

test("a completed attempt cannot be refunded", async (t) => {
  const { refund, req, response } = setup(t, { participation: { completedAt: new Date() } });
  const res = response();
  await leaveGame(req, res);
  assert.equal(res.statusCode, 409);
  assert.equal(refund.mock.callCount(), 0);
});

test("a Stripe session with a mismatched amount cannot be refunded", async (t) => {
  const { payment, session, refund, req, response, participation } = setup(t);
  session.amount_total = 100;
  const res = response();
  await leaveGame(req, res);
  assert.equal(res.statusCode, 409);
  assert.equal(payment.status, "paid");
  assert.notEqual(participation(), null);
  assert.equal(refund.mock.callCount(), 0);
});

test("a confirmed refund permits a fresh checkout attempt", async (t) => {
  const { payment, req, response } = setup(t);
  await leaveGame(req, response());
  t.mock.method(stripe.checkout.sessions, "create", async () => ({
    id: "cs_test_new", url: "https://checkout.stripe.com/new",
  }));
  const res = response();
  await createCheckoutSession(req, res);
  assert.equal(res.body.checkoutUrl, "https://checkout.stripe.com/new");
  assert.equal(payment.status, "pending");
  assert.notEqual(payment.attemptId, "attempt1");
  assert.equal(payment.stripeRefundId, null);
});
