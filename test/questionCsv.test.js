const assert = require("node:assert/strict");
const test = require("node:test");
const serializeQuestionsCsv = require("../src/services/questionCsv");

test("CSV export includes the correct answer and escapes quotes and delimiters", () => {
  const csv = serializeQuestionsCsv([{
    text: 'Question, "quoted"',
    choices: ["A", "B", "C", "D"],
    correctIndex: 2,
  }]);

  assert.equal(csv.startsWith("\uFEFF"), true);
  assert.match(csv, /"Question, ""quoted""","","A","B","C","D","C","C"/);
});

test("CSV export includes the question categories", () => {
  const csv = serializeQuestionsCsv([{
    text: "Question",
    categories: ["History", "Geography"],
    choices: ["A", "B", "C", "D"],
    correctIndex: 1,
  }]);

  assert.match(csv, /"Question","History; Geography","A","B","C","D","B","B"/);
});

test("CSV export protects spreadsheet formula cells", () => {
  const csv = serializeQuestionsCsv([{
    text: "=1+1",
    choices: ["A", "B", "C", "D"],
    correctIndex: 0,
  }]);

  assert.match(csv, /"'=1\+1"/);
});
