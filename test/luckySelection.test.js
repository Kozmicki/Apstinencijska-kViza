const assert = require("node:assert/strict");
const test = require("node:test");

process.env.MONGODB_URI = "mongodb://127.0.0.1/test";
process.env.JWT_SECRET = "test-secret-with-at-least-32-characters";
process.env.ADMIN_USERNAME = "test-admin";
process.env.ADMIN_PASSWORD = "test-password";
process.env.STRIPE_SECRET_KEY = "sk_test_placeholder";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_placeholder";

const Game = require("../src/models/Game");
const { selectLuckyLoser } = require("../src/controllers/adminController");

test("admin can select one tied candidate only once", async (t) => {
  const game = {
    id: "game1", luckyLoserPrize: "Šalica",
    prizeSettlement: { luckyStatus: "pending", luckyCandidates: [
      { user: "user1", username: "Ana", answered: 0, score: 0 },
      { user: "user2", username: "Ivo", answered: 0, score: 0 },
    ] },
  };
  t.mock.method(Game, "findById", () => ({ select: async () => game }));
  const update = t.mock.method(Game, "updateOne", async () => {
    if (game.prizeSettlement.luckyStatus !== "pending") return { matchedCount: 0 };
    game.prizeSettlement.luckyStatus = "chosen";
    return { matchedCount: 1 };
  });
  const req = { params: { id: game.id }, body: { userId: "user2" } };
  const response = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  const first = response();
  await selectLuckyLoser(req, first);
  assert.equal(first.body.status, "chosen");
  const award = update.mock.calls[0].arguments[1].$push["prizeSettlement.awards"];
  assert.equal(award.user, "user2");
  assert.equal(award.kind, "lucky");
  assert.equal(award.description, "Šalica");
  const second = response();
  await selectLuckyLoser(req, second);
  assert.equal(second.statusCode, 409);
});
