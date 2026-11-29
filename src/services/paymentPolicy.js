const MAX_ENTRY_FEE_CENTS = 99999999;

function isValidEntryFeeCents(amount) {
  return Number.isSafeInteger(amount) && amount >= 0 && amount <= MAX_ENTRY_FEE_CENTS;
}

module.exports = { MAX_ENTRY_FEE_CENTS, isValidEntryFeeCents };
