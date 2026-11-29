const { UNCATEGORIZED_CATEGORY } = require("./questionCategories");

function getWinnerCategories(games) {
  const categories = new Map();
  for (const game of games) {
    for (const question of game.questions || []) {
      const questionCategories = question.categories || [];
      const values = questionCategories.length ? questionCategories : [UNCATEGORIZED_CATEGORY];
      for (const category of values) {
        const key = category.toLocaleLowerCase("hr-HR");
        if (!categories.has(key)) categories.set(key, category);
      }
    }
  }
  return Array.from(categories.values());
}

function buildWinnerAttempts(entries, categories = []) {
  const selectedCategories = new Set(categories.map((category) => category.toLocaleLowerCase("hr-HR")));
  return entries.flatMap((entry) => {
    if (!entry.completedAt || !entry.user || !entry.game) return [];

    const questions = entry.game.questions || [];
    const matchingQuestionIndexes = categories.length
      ? new Set(questions.flatMap((question, index) => {
        const questionCategories = question.categories || [];
        const matches = questionCategories.length
          ? questionCategories.some((category) => selectedCategories.has(category.toLocaleLowerCase("hr-HR")))
          : selectedCategories.has(UNCATEGORIZED_CATEGORY);
        return matches ? [index] : [];
      }))
      : null;
    if (matchingQuestionIndexes && !matchingQuestionIndexes.size) return [];

    const answers = matchingQuestionIndexes
      ? entry.answers.filter((answer) => matchingQuestionIndexes.has(answer.questionIndex))
      : entry.answers;
    return [{
      username: entry.user.username,
      score: answers.filter((answer) => answer.isCorrect).length,
      questionCount: matchingQuestionIndexes?.size ?? questions.length,
      gameTitle: entry.game.title,
      gameCode: entry.game.code,
      completedAt: entry.completedAt,
    }];
  });
}

module.exports = { buildWinnerAttempts, getWinnerCategories };
