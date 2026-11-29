const { gameEndsAt } = require("./gameTiming");

function answerDeadline(participation, game) {
  const questionDeadline = participation.questionStartedAt.getTime() + game.secondsPerQuestion * 1000;
  return Math.min(questionDeadline, gameEndsAt(game).getTime());
}

function completeExpiredParticipation(participation, game, now = Date.now()) {
  const endsAt = gameEndsAt(game);
  if (participation.completedAt || now < endsAt.getTime()) return false;

  while (participation.currentQuestion < game.questions.length) {
    participation.answers.push({
      questionIndex: participation.currentQuestion,
      selectedIndex: null,
      isCorrect: false,
      answeredAt: endsAt,
    });
    participation.currentQuestion += 1;
  }
  participation.completedAt = endsAt;
  participation.questionStartedAt = null;
  return true;
}

function recordTimeout(participation, game, now) {
  participation.answers.push({
    questionIndex: participation.currentQuestion,
    selectedIndex: null,
    isCorrect: false,
    answeredAt: now,
  });
  participation.currentQuestion += 1;
  if (participation.currentQuestion >= game.questions.length) {
    participation.completedAt = now;
    participation.questionStartedAt = null;
  } else {
    participation.questionStartedAt = now;
  }
}

function score(participation) {
  return participation.answers.filter((answer) => answer.isCorrect).length;
}

function publicProgress(participation, game) {
  const done = Boolean(participation.completedAt);
  const question = done ? null : game.questions[participation.currentQuestion];
  return {
    completed: done,
    currentQuestion: done ? game.questions.length : participation.currentQuestion,
    questionCount: game.questions.length,
    score: score(participation),
    ...(question
      ? {
          question: {
            text: question.text,
            categories: question.categories || [],
            choices: question.choices,
          },
          deadline: new Date(answerDeadline(participation, game)).toISOString(),
        }
      : {}),
  };
}

module.exports = {
  answerDeadline,
  completeExpiredParticipation,
  recordTimeout,
  score,
  publicProgress,
};
