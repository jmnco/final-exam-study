import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const deck = JSON.parse(readFileSync(new URL("../data/games/psych-final.json", import.meta.url), "utf8"));
const psych = JSON.parse(readFileSync(new URL("../data/classes/class-5.json", import.meta.url), "utf8"));

test("psych final deck covers every study-guide item", () => {
  assert.equal(psych.quizGame, "psych-final.json");
  assert.equal(deck.classId, "class-5");
  assert.ok(deck.questions.length >= 170 && deck.questions.length <= 200);
  const counts = new Map();
  const answers = [0, 0, 0, 0];
  for (const question of deck.questions) {
    assert.equal(question.choices.length, 4);
    assert.equal(new Set(question.choices.map((choice) => choice.trim().toLowerCase())).size, 4);
    assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer <= 3);
    assert.ok(String(question.explanation || "").trim().length > 0);
    assert.ok(question.item >= 1 && question.item <= 67);
    assert.ok(String(question.theme || "").trim().length > 0);
    counts.set(question.item, (counts.get(question.item) || 0) + 1);
    answers[question.answer] += 1;
  }
  for (let item = 1; item <= 67; item += 1) {
    assert.ok((counts.get(item) || 0) >= 2, `item ${item} needs at least 2 questions`);
  }
  assert.ok(counts.get(1) >= 6);
  assert.ok(counts.get(13) >= 3);
  assert.ok(counts.get(29) >= 2);
  assert.ok(counts.get(38) >= 3);
  assert.ok(counts.get(49) >= 3);
  assert.ok(counts.get(62) >= 4);
  const spread = Math.max(...answers) - Math.min(...answers);
  assert.ok(spread <= 1, `answer positions are uneven: ${answers.join(",")}`);
});
