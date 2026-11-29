function csvCell(value) {
  const text = String(value ?? "");
  const safeText = /^[\t\r\n=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

function serializeQuestionsCsv(questions) {
  const rows = [
    ["Pitanje", "Kategorije", "Odgovor A", "Odgovor B", "Odgovor C", "Odgovor D", "Točan odgovor (slovo)", "Točan odgovor"],
    ...questions.map((question) => [
      question.text,
      (question.categories || []).join("; "),
      ...question.choices,
      "ABCD"[question.correctIndex],
      question.choices[question.correctIndex],
    ]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

module.exports = serializeQuestionsCsv;
