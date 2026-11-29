const assert = require("node:assert/strict");
const test = require("node:test");
const Game = require("../src/models/Game");
const { MAX_ENTRY_FEE_CENTS, isValidEntryFeeCents } = require("../src/services/paymentPolicy");

test("games default to a free entry fee", () => {
  assert.equal(new Game().entryFeeCents, 0);
});

test("entry fee validation accepts zero and valid EUR cents only", () => {
  assert.equal(isValidEntryFeeCents(0), true);
  assert.equal(isValidEntryFeeCents(1250), true);
  assert.equal(isValidEntryFeeCents(MAX_ENTRY_FEE_CENTS), true);
  assert.equal(isValidEntryFeeCents(-1), false);
  assert.equal(isValidEntryFeeCents(1.5), false);
  assert.equal(isValidEntryFeeCents(MAX_ENTRY_FEE_CENTS + 1), false);
});
