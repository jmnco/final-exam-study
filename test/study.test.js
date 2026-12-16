import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { contentFiles, deletionPaths, treeEntries } from "../src/github.js";
import {
  answerIndex,
  applyClassBind,
  applyFinishedQuiz,
  buildPool,
  cardErrors,
  dealQuestion,
  detectImport,
  ensureCollections,
  gradeNumeric,
  isPlaceholder,
  isValidQuestion,
  makeItems,
  passageQuestionCount,
  questionErrors,
  sectionFlags,
  slugify,
  speedPoints,
  focusTopic,
  quizTimerSetting,
  splitSource,
  takeCount,
  uniqueId,
} from "../src/logic.js";

const raw = readFileSync(new URL("../data/classes/ap-lit.json", import.meta.url), "utf8");
const apLit = JSON.parse(raw);

function mulberry32(seed) {
  return function rng() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("AP Lit file matches the study set and is not rewritten", () => {
  assert.equal(apLit.class, "AP Literature & Composition");
  assert.equal(apLit.topics.length, 10);
  assert.equal(apLit.topics.reduce((sum, topic) => sum + topic.questions.length, 0), 130);
  assert.equal(apLit.flashcards.length, 28);
  assert.equal(apLit.passages.length, 4);
  assert.equal(apLit.passages.reduce((sum, passage) => sum + passage.questions.length, 0), 17);
  assert.equal(apLit.tips.length, 12);
  assert.deepEqual(
    apLit.topics.filter((topic) => topic.priority).map((topic) => topic.id),
    ["terms", "vocab"],
  );
  assert.equal(apLit.topics[0].questions[0].choices[2], "A comparison that uses “like” or “as”");
  assert.equal(apLit.topics[0].questions[0].answer, 0);
  for (const topic of apLit.topics) {
    for (const question of topic.questions) assert.deepEqual(questionErrors(question), []);
  }
  assert.ok(apLit.passages[0].text.includes("\n"));
  assert.match(apLit.passages[0].text, /porch light/i);
  for (const passage of apLit.passages) {
    for (const question of passage.questions) assert.deepEqual(questionErrors(question), []);
  }
  for (const card of apLit.flashcards) assert.deepEqual(cardErrors(card), []);
  const flags = sectionFlags(apLit);
  assert.deepEqual(flags, { quiz: true, cards: true, passages: true, tips: true });
  assert.equal(isPlaceholder(apLit), false);
});

test("ensureCollections does not dirty the published AP Lit file", () => {
  const copy = structuredClone(apLit);
  ensureCollections(copy);
  assert.deepEqual(copy, apLit);
});

test("empty classes are placeholders and hide every section", () => {
  const empty = { class: "Open slot", about: "", topics: [], flashcards: [], passages: [], tips: [] };
  assert.equal(isPlaceholder(empty), true);
  assert.deepEqual(sectionFlags(empty), { quiz: false, cards: false, passages: false, tips: false });
});

test("ap psychology fills class 5", () => {
  const index = JSON.parse(readFileSync(new URL("../data/index.json", import.meta.url), "utf8"));
  const entry = index.classes.find((item) => item.id === "class-5");
  assert.equal(entry.name, "AP Psychology");
  assert.equal(entry.short, "Psych");
  assert.equal(entry.file, "class-5.json");
  assert.equal(entry.accent, "#6b3f6e");
  const psych = JSON.parse(readFileSync(new URL("../data/classes/class-5.json", import.meta.url), "utf8"));
  assert.equal(psych.class, "AP Psychology");
  assert.equal(psych.mode, undefined);
  assert.equal(psych.topics.reduce((sum, topic) => sum + topic.questions.length, 0), 170);
  assert.equal(psych.flashcards.length, 93);
  assert.equal(new Set(psych.flashcards.map((card) => card.deck)).size, 8);
  assert.equal(psych.practiceSheets.length, 9);
  assert.equal(psych.formulas.length, 7);
  assert.equal(psych.tips.length, 11);
  assert.deepEqual(psych.passages, []);
  assert.equal(isPlaceholder(psych), false);
  assert.equal(sectionFlags(psych).quiz, true);
  assert.equal(sectionFlags(psych).cards, true);
  assert.equal(sectionFlags(psych).passages, false);
});

test("forensics and physics fill two tabs and hide empty passages", () => {
  const index = JSON.parse(readFileSync(new URL("../data/index.json", import.meta.url), "utf8"));
  assert.deepEqual(
    index.classes.map((entry) => entry.id),
    ["ap-lit", "forensics", "ap-physics-1", "ap-calc", "class-5"],
  );
  assert.equal(index.classes[1].short, "Forensics");
  assert.equal(index.classes[2].short, "Physics");
  assert.equal(index.classes[2].name, "AP Physics 1");
  assert.match(index.classes[1].accent, /^#[0-9a-f]{6}$/);
  assert.match(index.classes[2].accent, /^#[0-9a-f]{6}$/);
  const forensics = JSON.parse(readFileSync(new URL("../data/classes/forensics.json", import.meta.url), "utf8"));
  const physics = JSON.parse(readFileSync(new URL("../data/classes/ap-physics-1.json", import.meta.url), "utf8"));
  assert.equal(forensics.class, "Forensics");
  assert.equal(forensics.topics.reduce((sum, topic) => sum + topic.questions.length, 0), 131);
  assert.equal(forensics.flashcards.length, 40);
  assert.equal(forensics.tips.length, 10);
  assert.deepEqual(forensics.passages, []);
  assert.equal(sectionFlags(forensics).passages, false);
  assert.equal(sectionFlags(forensics).quiz, true);
  assert.equal(sectionFlags(forensics).cards, true);
  assert.equal(sectionFlags(forensics).tips, true);
  assert.equal(physics.class, "AP Physics 1");
  assert.equal(physics.topics.reduce((sum, topic) => sum + topic.questions.length, 0), 162);
  assert.equal(physics.flashcards.length, 45);
  assert.equal(physics.tips.length, 10);
  assert.deepEqual(physics.passages, []);
  assert.equal(sectionFlags(physics).passages, false);
  for (const topic of [...forensics.topics, ...physics.topics]) {
    for (const question of topic.questions) assert.deepEqual(questionErrors(question), []);
  }
  for (const card of [...forensics.flashcards, ...physics.flashcards]) assert.deepEqual(cardErrors(card), []);
  const displacement = physics.topics[0].questions.find((question) => question.q.includes("40 m east"));
  assert.match(displacement.explanation, /√\(40² \+ 30²\)/);
  const friction = physics.topics.find((topic) => topic.id === "friction").questions[0];
  assert.equal(friction.choices[0], "Ff = μk FN");
  assert.equal(physics.practiceSheets.length, 5);
  assert.ok(physics.formulas.length >= 1);
  const calc = JSON.parse(readFileSync(new URL("../data/classes/class-4.json", import.meta.url), "utf8"));
  assert.equal(calc.class, "AP Calculus AB");
  assert.equal(calc.mode, "math");
  assert.equal(calc.calculator.sets.every((set) => set.questions.length === 5), true);
  assert.equal(splitSource(calc.topics[0].questions[0].q).source.includes("Final Review"), true);
  assert.equal(gradeNumeric("55.598", [55.59815]), true);
  assert.equal(gradeNumeric("55.5981", [55.59815]), true);
  assert.equal(gradeNumeric("55.59", [55.59815]), false);
  assert.equal(gradeNumeric("-1", [-1]), true);
});

test("answer order is shuffled without losing the correct choice", () => {
  const positions = new Set();
  const question = apLit.topics[0].questions[0];
  for (let seed = 1; seed <= 30; seed += 1) {
    const dealt = dealQuestion(question, mulberry32(seed));
    assert.equal(dealt.choices[dealt.answerAt].text, question.choices[question.answer]);
    assert.equal(dealt.choices.length, 4);
    positions.add(dealt.answerAt);
    assert.deepEqual(question.choices, apLit.topics[0].questions[0].choices);
  }
  assert.ok(positions.size > 1);
});

test("quiz pool keeps original choice order", () => {
  const pool = buildPool(apLit, ["terms", "vocab"]);
  assert.equal(pool.length, 47);
  const snapshot = pool[0].choices.slice();
  const items = makeItems(pool, mulberry32(4));
  assert.deepEqual(pool[0].choices, snapshot);
  assert.equal(items.length, pool.length);
  for (const item of items) {
    assert.equal(item.dealt.choices[item.dealt.answerAt].text, item.original.choices[item.original.answer]);
  }
});

test("speed points reward faster answers", () => {
  assert.equal(speedPoints(20000, 20000), 1000);
  assert.equal(speedPoints(10000, 20000), 750);
  assert.equal(speedPoints(0, 20000), 500);
  assert.equal(takeCount(12, "all"), 12);
  assert.equal(takeCount(12, 20), 12);
  assert.equal(takeCount(12, 5), 5);
});

test("best topic score updates only when the result is better", () => {
  const first = applyFinishedQuiz({}, [
    { original: { topicId: "terms" }, correct: true, points: 800 },
    { original: { topicId: "terms" }, correct: false, points: 0 },
  ]);
  assert.equal(first.terms.seen, 2);
  assert.equal(first.terms.correct, 1);
  assert.equal(first.terms.bestCorrect, 1);
  assert.equal(first.terms.bestTotal, 2);
  const worse = applyFinishedQuiz(first, [
    { original: { topicId: "terms" }, correct: false, points: 0 },
  ]);
  assert.equal(worse.terms.bestTotal, 2);
  assert.equal(worse.terms.seen, 3);
  const better = applyFinishedQuiz(worse, [
    { original: { topicId: "terms" }, correct: true, points: 1000 },
  ]);
  assert.equal(better.terms.bestCorrect, 1);
  assert.equal(better.terms.bestTotal, 1);
  assert.equal(better.terms.bestPoints, 1000);
  const original = structuredClone(first);
  applyFinishedQuiz(first, []);
  assert.deepEqual(first, original);
});

test("editing a choice does not rewrite the other questions", () => {
  const data = structuredClone(apLit);
  const entry = { id: "ap-lit", file: "ap-lit.json", name: data.class };
  const before = data.topics[0].questions[1].q;
  assert.equal(applyClassBind(data, entry, "topic.0.question.0.choice.2", "A comparison that uses “like” or “as”"), true);
  assert.equal(data.topics[0].questions[0].choices[2], "A comparison that uses “like” or “as”");
  assert.equal(data.topics[0].questions[1].q, before);
  applyClassBind(data, entry, "name", "Lit");
  assert.equal(data.class, "Lit");
  assert.equal(entry.name, "Lit");
  applyClassBind(data, entry, "topic.0.priority", false);
  assert.equal(data.topics[0].priority, false);
  applyClassBind(data, entry, "topic.0.question.0.answer", 2);
  assert.equal(data.topics[0].questions[0].answer, 2);
  assert.equal(answerIndex(data.topics[0].questions[0]), 2);
  assert.equal(isValidQuestion(data.topics[0].questions[0]), true);
});

test("publish files keep question text and can delete removed classes", () => {
  const working = {
    index: {
      classes: [
        { id: "ap-lit", file: "ap-lit.json", name: apLit.class },
        { id: "class-2", file: "class-2.json", name: "Class 2" },
      ],
    },
    classes: {
      "ap-lit": apLit,
      "class-2": { class: "Class 2", about: "", topics: [], flashcards: [], passages: [], tips: [] },
    },
  };
  const files = contentFiles(working);
  assert.deepEqual(files.map((file) => file.path), ["data/index.json", "data/classes/ap-lit.json", "data/classes/class-2.json"]);
  const again = JSON.parse(files[1].text);
  assert.equal(again.topics[0].questions[0].choices[2], apLit.topics[0].questions[0].choices[2]);
  assert.equal(again.topics[0].questions[0].explanation, apLit.topics[0].questions[0].explanation);
  const removed = deletionPaths(["ap-lit.json", "class-2.json", "old-class.json"], files);
  assert.deepEqual(removed, ["data/classes/old-class.json"]);
  const tree = treeEntries(files, removed);
  assert.equal(tree.at(-1).sha, null);
  assert.equal(tree[0].content.includes("AP Literature"), true);
});

test("quiz timer defaults to off and only keeps the four settings", () => {
  assert.equal(quizTimerSetting(undefined), "off");
  assert.equal(quizTimerSetting("off"), "off");
  assert.equal(quizTimerSetting(45), "off");
  assert.equal(quizTimerSetting(30), 30);
  assert.equal(quizTimerSetting("20"), 20);
  assert.equal(quizTimerSetting(10), 10);
});

test("study focus uses the weakest quizzed topic, then a priority topic", () => {
  const topics = [
    { id: "a", name: "Terms", priority: true, questions: apLit.topics[0].questions },
    { id: "b", name: "Devices", priority: false, questions: apLit.topics[0].questions },
  ];
  assert.equal(focusTopic(topics, {}).id, "a");
  assert.equal(focusTopic(topics, { a: { seen: 4, correct: 4 }, b: { seen: 4, correct: 1 } }).id, "b");
  assert.equal(focusTopic(topics, { a: { seen: 2, correct: 2 }, b: { seen: 2, correct: 2 } }).id, "a");
});

test("each course lists its cram pdfs", () => {
  const expected = {
    "ap-lit.json": [
      ["Night-before cram sheet (PDF)", "AP-Lit-Cram.pdf", 14],
      ["Morning-of cram sheet (PDF)", "AP-Lit-Morning.pdf", 3],
    ],
    "forensics.json": [["Night-before cram sheet (PDF)", "Forensics-Cram.pdf", 5]],
    "ap-physics-1.json": [["Night-before cram sheet (PDF)", "AP-Physics-1-Cram.pdf", 6]],
    "class-4.json": [
      ["Night-before cram sheet (PDF)", "Calc-AB-Cram.pdf", 12],
      ["Morning-of cram sheet (PDF)", "Calc-AB-Morning.pdf", 3],
      ["Calculator practice sheet: worked key (PDF)", "Calc-Calculator-Practice-Key.pdf", 7],
    ],
    "class-5.json": [["Night-before cram sheet (PDF)", "AP-Psych-Cram.pdf", 6]],
  };
  for (const [file, sheets] of Object.entries(expected)) {
    const data = JSON.parse(readFileSync(new URL(`../data/classes/${file}`, import.meta.url), "utf8"));
    assert.deepEqual(
      data.cram,
      sheets.map(([title, name, pages]) => ({ title, file: name, pages })),
    );
    for (const [, name] of sheets) {
      const pdf = readFileSync(new URL(`../assets/cram/${name}`, import.meta.url));
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    }
  }
});

test("import detection and ids", () => {
  assert.equal(detectImport(apLit).type, "class");
  assert.equal(detectImport({ classes: [{ id: "bio", data: { class: "Bio" } }] }).type, "bundle");
  assert.equal(detectImport({ nope: true }).type, "unknown");
  assert.equal(slugify("Café Notes"), "cafe-notes");
  assert.equal(uniqueId(["class-2", "class-3"], "class-2"), "class-2-2");
  assert.equal(passageQuestionCount(apLit.passages[0]), 4);
});
