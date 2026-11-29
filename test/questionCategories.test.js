const assert = require("node:assert/strict");
const test = require("node:test");
const {
  UNCATEGORIZED_CATEGORY,
  normalizeCategories,
  categoryFilter,
} = require("../src/services/questionCategories");

test("category normalization trims values and removes case-insensitive duplicates", () => {
  assert.deepEqual(normalizeCategories([" Povijest ", "povijest", "Zemljopis"]), ["Povijest", "Zemljopis"]);
});

test("category normalization rejects empty values and reserved uncategorized value for questions", () => {
  assert.equal(normalizeCategories([""]), null);
  assert.equal(normalizeCategories([UNCATEGORIZED_CATEGORY]), null);
  assert.deepEqual(normalizeCategories([UNCATEGORIZED_CATEGORY], true), [UNCATEGORIZED_CATEGORY]);
});

test("category filter unions named categories with legacy uncategorized questions", () => {
  assert.deepEqual(categoryFilter([]), {});
  assert.deepEqual(categoryFilter(["Povijest"]), { categories: { $in: ["Povijest"] } });
  assert.deepEqual(categoryFilter([UNCATEGORIZED_CATEGORY]), {
    $or: [
      { categories: { $exists: false } },
      { categories: { $size: 0 } },
    ],
  });
  assert.deepEqual(categoryFilter(["Povijest", UNCATEGORIZED_CATEGORY]), {
    $or: [
      { categories: { $in: ["Povijest"] } },
      {
        $or: [
          { categories: { $exists: false } },
          { categories: { $size: 0 } },
        ],
      },
    ],
  });
});
