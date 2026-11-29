const assert = require("node:assert/strict");
const test = require("node:test");

process.env.MONGODB_URI = "mongodb://127.0.0.1/test";
process.env.JWT_SECRET = "test-secret-with-at-least-32-characters";
process.env.ADMIN_USERNAME = "test-admin";
process.env.ADMIN_PASSWORD = "test-password";
process.env.STRIPE_SECRET_KEY = "sk_test_placeholder";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_placeholder";

const User = require("../src/models/User");
const { stripe } = require("../src/services/stripe");
const { connectOnboarding, connectStatus } = require("../src/controllers/connectController");

function setup(t, accountId = null) {
  const user = { id: "user1", stripeConnectAccountId: accountId };
  t.mock.method(User, "findById", () => ({ select: async () => user }));
  t.mock.method(User, "updateOne", async (filter, update) => { user.stripeConnectAccountId = update.$set.stripeConnectAccountId; });
  t.mock.method(stripe.accounts, "list", () => (async function* () {})());
  const create = t.mock.method(stripe.accounts, "create", async () => ({ id: "acct_test_1" }));
  t.mock.method(stripe.accountLinks, "create", async () => ({ url: "https://connect.stripe.com/test" }));
  const req = { user: { id: "user1", role: "player" }, app: { locals: { publicOrigin: "https://quiz.example" } } };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  return { user, create, req, res };
}

test("onboarding saves one connected account and returns the Stripe-hosted link", async (t) => {
  const { user, create, req, res } = setup(t);
  await connectOnboarding(req, res);
  assert.equal(user.stripeConnectAccountId, "acct_test_1");
  assert.equal(res.body.url, "https://connect.stripe.com/test");
  assert.equal(create.mock.calls[0].arguments[1].idempotencyKey, "kviza-connect-user1");
});

test("a connected account recovered from Stripe is reused", async (t) => {
  const { user, create, req, res } = setup(t);
  stripe.accounts.list.mock.mockImplementation(() => (async function* () {
    yield { id: "acct_existing", metadata: { kvizaUserId: "user1" } };
  })());
  await connectOnboarding(req, res);
  assert.equal(user.stripeConnectAccountId, "acct_existing");
  assert.equal(create.mock.callCount(), 0);
});

test("a payout account is ready only when transfers and payouts are both enabled", async (t) => {
  const { req, res } = setup(t, "acct_test_1");
  t.mock.method(stripe.accounts, "retrieve", async () => ({
    capabilities: { transfers: "active" }, payouts_enabled: false,
  }));
  await connectStatus(req, res);
  assert.equal(res.body.status, "incomplete");
});
