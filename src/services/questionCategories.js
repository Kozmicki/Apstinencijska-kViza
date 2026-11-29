const UNCATEGORIZED_CATEGORY = "__uncategorized__";

function normalizeCategories(categories, includeUncategorized = false) {
  if (!Array.isArray(categories) || !categories.length) return null;
  const result = [];
  const seen = new Set();
  for (const rawCategory of categories) {
    if (typeof rawCategory !== "string") return null;
    const category = rawCategory.trim();
    if (
      !category ||
      category.length > 50 ||
      (category === UNCATEGORIZED_CATEGORY && !includeUncategorized)
    ) {
      return null;
    }
    const normalized = category.toLocaleLowerCase("hr-HR");
    if (!seen.has(normalized)) {
      result.push(category);
      seen.add(normalized);
    }
  }
  return result.length ? result : null;
}

function categoryFilter(categories = []) {
  if (!categories.length) return {};
  const conditions = [];
  const namedCategories = categories.filter((category) => category !== UNCATEGORIZED_CATEGORY);
  if (namedCategories.length) conditions.push({ categories: { $in: namedCategories } });
  if (categories.includes(UNCATEGORIZED_CATEGORY)) {
    conditions.push({
      $or: [
        { categories: { $exists: false } },
        { categories: { $size: 0 } },
      ],
    });
  }
  return conditions.length === 1 ? conditions[0] : { $or: conditions };
}

module.exports = { UNCATEGORIZED_CATEGORY, normalizeCategories, categoryFilter };
