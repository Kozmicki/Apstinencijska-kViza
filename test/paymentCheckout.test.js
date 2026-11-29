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
const { createCheckoutSession } = require("../src/controllers/paymentController");

function setup(t, payment) {
  const game = {
    id: "game1",
    code: "gamecode",
    title: "Kviz",
    entryFeeCents: 500,
    startsAt: new Date("2099-01-01T12:00:00Z"),
    secondsPerQuestion: 30,
    questions: [{}],
  };
  t.mock.method(Game, "findOne", async () => game);
  t.mock.method(Participation, "exists", async () => false);
  t.mock.method(Payment, "findOne", async () => payment);
  t.mock.method(Payment, "updateOne", async () => ({ matchedCount: 1 }));
  const req = {
    params: { code: game.code },
    user: { id: "user1", role: "player" },
    app: { locals: { publicOrigin: "https://quiz.example" } },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  return { game, req, res };
}

function paymentAttempt() {
  return {
    id: "payment1",
    game: "game1",
    user: "user1",
    amountCents: 500,
    currency: "eur",
    status: "pending",
    attemptId: "attempt1",
    stripeSessionId: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    checkoutRequest: {
      title: "Kviz",
      code: "gamecode",
      origin: "https://quiz.example",
      expiresAt: 1900000000,
      methodTypesParameter: "allowed_payment_method_types",
    },
  };
}

test("a new attempt saves the checkout parameters before contacting Stripe", async (t) => {
  const { req, res } = setup(t, null);
  let created;
  t.mock.method(Payment, "create", async (fields) => {
    created = { id: "payment1", ...fields };
    return created;
  });
  t.mock.method(stripe.checkout.sessions, "create", async (params) => {
    assert.equal(params.expires_at, created.checkoutRequest.expiresAt);
    assert.equal(params.success_url, "https://quiz.example/game.html?code=gamecode&payment=success");
    assert.deepEqual(params.allowed_payment_method_types, ["card"]);
    assert.equal(Object.hasOwn(params, "payment_method_types"), false);
    return { id: "cs_test_1", url: "https://checkout.stripe.com/test" };
  });

  await createCheckoutSession(req, res);

  assert.equal(created.checkoutRequest.title, "Kviz");
  assert.equal(res.body.checkoutUrl, "https://checkout.stripe.com/test");
});

test("retries reuse exactly the original Stripe parameters and idempotency key", async (t) => {
  const payment = paymentAttempt();
  const { game, req, res } = setup(t, payment);
  const requests = [];
  t.mock.method(stripe.checkout.sessions, "create", async (params, options) => {
    requests.push({ params, options });
    if (requests.length === 1) throw new Error("Network error");
    return { id: "cs_test_1", url: "https://checkout.stripe.com/test" };
  });

  await assert.rejects(createCheckoutSession(req, res), /Network error/);
  game.title = "Promijenjeni naziv";
  req.app.locals.publicOrigin = "https://changed.example";
  await createCheckoutSession(req, res);

  assert.deepEqual(requests[1], requests[0]);
  assert.equal(requests[1].params.expires_at, 1900000000);
  assert.equal(res.body.checkoutUrl, "https://checkout.stripe.com/test");
});

test("a legacy attempt without a saved session recovers its existing Stripe session", async (t) => {
  const payment = paymentAttempt();
  payment.checkoutRequest = null;
  const { req, res } = setup(t, payment);
  const found = {
    id: "cs_test_existing",
    status: "open",
    url: "https://checkout.stripe.com/existing",
    client_reference_id: payment.id,
    metadata: {
      paymentId: payment.id,
      attemptId: payment.attemptId,
      gameId: payment.game,
      userId: payment.user,
    },
  };
  t.mock.method(stripe.checkout.sessions, "list", () => (async function* () {
    yield { ...found, metadata: { ...found.metadata, attemptId: "different" } };
    yield found;
  })());
  const create = t.mock.method(stripe.checkout.sessions, "create", async () => {
    throw new Error("Must not create a second session");
  });

  await createCheckoutSession(req, res);

  assert.equal(res.body.checkoutUrl, found.url);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(Payment.updateOne.mock.calls[0].arguments[1].$set.stripeSessionId, found.id);
});

test("a legacy attempt with no identifiable session fails safely instead of charging again", async (t) => {
  const payment = paymentAttempt();
  payment.checkoutRequest = null;
  const { req, res } = setup(t, payment);
  t.mock.method(stripe.checkout.sessions, "list", () => (async function* () {})());
  const create = t.mock.method(stripe.checkout.sessions, "create", async () => {});
  t.mock.method(console, "error", () => {});

  await createCheckoutSession(req, res);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /administratoru/);
  assert.equal(create.mock.callCount(), 0);
});

test("an older saved request with the removed Stripe parameter is not retried with changed parameters", async (t) => {
  const payment = paymentAttempt();
  delete payment.checkoutRequest.methodTypesParameter;
  const { req, res } = setup(t, payment);
  t.mock.method(stripe.checkout.sessions, "list", () => (async function* () {})());
  const create = t.mock.method(stripe.checkout.sessions, "create", async () => {});
  t.mock.method(console, "error", () => {});

  await createCheckoutSession(req, res);

  assert.equal(res.statusCode, 409);
  assert.equal(create.mock.callCount(), 0);
});

test("an expired request with no Stripe session starts a new attempt", async (t) => {
  const payment = paymentAttempt();
  payment.checkoutRequest.expiresAt = 1;
  const { req, res } = setup(t, payment);
  t.mock.method(stripe.checkout.sessions, "list", () => (async function* () {})());
  t.mock.method(Payment, "findById", async () => ({ ...payment, status: "expired" }));
  t.mock.method(Payment, "findOneAndUpdate", async (filter, update) => ({
    ...payment,
    ...update.$set,
  }));
  const create = t.mock.method(stripe.checkout.sessions, "create", async () => ({
    id: "cs_test_new",
    url: "https://checkout.stripe.com/new",
  }));

  await createCheckoutSession(req, res);

  assert.equal(res.body.checkoutUrl, "https://checkout.stripe.com/new");
  assert.notEqual(create.mock.calls[0].arguments[1].idempotencyKey, "kviza-payment1-attempt1");
  assert.ok(create.mock.calls[0].arguments[0].expires_at > Date.now() / 1000);
});

test("a completed legacy session is not replaced while its payment is processing", async (t) => {
  const payment = paymentAttempt();
  payment.checkoutRequest = null;
  const { req, res } = setup(t, payment);
  t.mock.method(stripe.checkout.sessions, "list", () => (async function* () {
    yield {
      id: "cs_test_complete",
      status: "complete",
      client_reference_id: payment.id,
      metadata: {
        paymentId: payment.id,
        attemptId: payment.attemptId,
        gameId: payment.game,
        userId: payment.user,
      },
    };
  })());
  const create = t.mock.method(stripe.checkout.sessions, "create", async () => {});

  await createCheckoutSession(req, res);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /obrađuje/);
  assert.equal(create.mock.callCount(), 0);
});

test("a completed paid session is reconciled instead of opening another checkout", async (t) => {
  const payment = paymentAttempt();
  payment.stripeSessionId = "cs_test_existing";
  payment.save = async () => {};
  const { game, req, res } = setup(t, payment);
  t.mock.method(Payment, "findById", async () => payment);
  t.mock.method(Payment, "findOneAndUpdate", async (filter, update) => {
    if (payment.status !== filter.status) return null;
    Object.assign(payment, update.$set);
    return payment;
  });
  t.mock.method(Game, "findById", () => ({ select: async () => game }));
  t.mock.method(Participation, "findOneAndUpdate", async () => ({}));
  t.mock.method(stripe.checkout.sessions, "retrieve", async () => ({
    id: payment.stripeSessionId,
    status: "complete",
    payment_status: "paid",
    mode: "payment",
    client_reference_id: payment.id,
    amount_total: payment.amountCents,
    currency: payment.currency,
    metadata: {
      paymentId: payment.id,
      attemptId: payment.attemptId,
      gameId: payment.game,
      userId: payment.user,
    },
  }));
  const create = t.mock.method(stripe.checkout.sessions, "create", async () => {});

  await createCheckoutSession(req, res);

  assert.equal(payment.status, "paid");
  assert.deepEqual(res.body, { joined: true, playerUrl: "/game.html?code=gamecode" });
  assert.equal(create.mock.callCount(), 0);
});
