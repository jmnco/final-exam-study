export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function shuffle(list, rng = Math.random) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function answerIndex(question) {
  const answer = question?.answer;
  if (typeof answer === "number" && Number.isInteger(answer) && answer >= 0 && answer <= 3) return answer;
  if (typeof answer === "string" && /^[0-3]$/.test(answer.trim())) return Number(answer.trim());
  return -1;
}

export function questionErrors(question) {
  const errors = [];
  if (!question || typeof question.q !== "string" || !question.q.trim()) errors.push("Write the question.");
  if (!question || !Array.isArray(question.choices) || question.choices.length !== 4) {
    errors.push("Add exactly 4 choices.");
  } else {
    question.choices.forEach((choice, index) => {
      if (typeof choice !== "string" || !choice.trim()) errors.push(`Fill in choice ${index + 1}.`);
    });
  }
  if (answerIndex(question || {}) < 0) errors.push("Pick the correct choice.");
  if (!question || typeof question.explanation !== "string" || !question.explanation.trim()) {
    errors.push("Add an explanation.");
  }
  return errors;
}

export function isValidQuestion(question) {
  return questionErrors(question).length === 0;
}

export function cardErrors(card) {
  const errors = [];
  if (!card || typeof card.term !== "string" || !card.term.trim()) errors.push("Write the term.");
  if (!card || typeof card.definition !== "string" || !card.definition.trim()) errors.push("Write the definition.");
  if (!card || typeof card.deck !== "string" || !card.deck.trim()) errors.push("Name the deck.");
  return errors;
}

export function isValidCard(card) {
  return cardErrors(card).length === 0;
}

export function cardKey(card) {
  return `${card.deck}\u0000${card.term}`;
}

export function ensureCollections(data) {
  if (!data || typeof data !== "object") return data;
  if (!Array.isArray(data.topics)) data.topics = [];
  if (!Array.isArray(data.flashcards)) data.flashcards = [];
  if (!Array.isArray(data.passages)) data.passages = [];
  if (!Array.isArray(data.tips)) data.tips = [];
  for (const topic of data.topics) if (topic && !Array.isArray(topic.questions)) topic.questions = [];
  for (const passage of data.passages) if (passage && !Array.isArray(passage.questions)) passage.questions = [];
  return data;
}

export function sectionFlags(data) {
  const quiz = usableTopics(data).length > 0;
  const cards = (data?.flashcards || []).some(isValidCard);
  const passages = (data?.passages || []).some((passage) => String(passage?.text || "").trim());
  const tips = (data?.tips || []).some((tip) => String(tip || "").trim());
  return { quiz, cards, passages, tips };
}

export function isPlaceholder(data) {
  const flags = sectionFlags(data);
  return !flags.quiz && !flags.cards && !flags.passages && !flags.tips;
}

export function usableTopics(data) {
  return (data?.topics || []).filter(
    (topic) => topic && topic.id && String(topic.name || "").trim() && (topic.questions || []).some(isValidQuestion),
  );
}

export function countReadyQuestions(data) {
  return usableTopics(data).reduce(
    (total, topic) => total + topic.questions.filter(isValidQuestion).length,
    0,
  );
}

export function slugify(text) {
  const slug = String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "item";
}

export function uniqueId(existing, base) {
  const used = new Set(existing);
  let id = slugify(base);
  if (!used.has(id)) return id;
  let n = 2;
  while (used.has(`${id}-${n}`)) n += 1;
  return `${id}-${n}`;
}

export function safeId(id) {
  const slug = slugify(id);
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : "class";
}

export function safeFile(file, id) {
  if (typeof file === "string" && /^[a-z0-9][a-z0-9-]*\.json$/.test(file)) return file;
  return `${safeId(id)}.json`;
}

export function speedPoints(remainingMs, limitMs) {
  if (limitMs <= 0) return 1000;
  const remaining = Math.min(limitMs, Math.max(0, remainingMs));
  return Math.round(500 + 500 * (remaining / limitMs));
}

const UNTIMED_WORK_KEY = "final-exam-study:untimed-work";

export function workUntimed() {
  try {
    return localStorage.getItem(UNTIMED_WORK_KEY) !== "timed";
  } catch {
    return true;
  }
}

export function setWorkUntimed(on) {
  localStorage.setItem(UNTIMED_WORK_KEY, on ? "untimed" : "timed");
}

export function quizTimerSetting(value) {
  if (value === "off" || value === 0 || value === "0") return "off";
  const n = Number(value);
  if (n === 10 || n === 20 || n === 30) return n;
  return "off";
}

export function focusTopic(topics, topicProgress) {
  const usable = (topics || []).filter(
    (topic) => topic && topic.id && String(topic.name || "").trim() && (topic.questions || []).some(isValidQuestion),
  );
  let weakest = null;
  for (const topic of usable) {
    const stats = topicProgress?.[topic.id];
    if (!stats?.seen) continue;
    const accuracy = stats.correct / stats.seen;
    if (!weakest || accuracy < weakest.accuracy) weakest = { topic, accuracy };
  }
  if (weakest && weakest.accuracy < 1) return weakest.topic;
  return usable.find((topic) => topic.priority) || usable[0] || null;
}

export function clampSeconds(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 20;
  return Math.min(180, Math.max(5, Math.round(n)));
}

export function takeCount(poolLength, count) {
  if (count === "all") return poolLength;
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1) return Math.min(10, poolLength);
  return Math.min(n, poolLength);
}

export function dealQuestion(question, rng = Math.random) {
  const tagged = question.choices.map((text, index) => ({ text, index }));
  const choices = shuffle(tagged, rng);
  const answer = answerIndex(question);
  const answerAt = choices.findIndex((choice) => choice.index === answer);
  return { choices, answerAt };
}

export function buildPool(data, topicIds) {
  const want = new Set(topicIds);
  const pool = [];
  for (const topic of data?.topics || []) {
    if (!want.has(topic.id) || !String(topic.name || "").trim()) continue;
    for (const question of topic.questions || []) {
      if (!isValidQuestion(question)) continue;
      pool.push({
        q: question.q,
        choices: question.choices.slice(),
        answer: answerIndex(question),
        explanation: question.explanation,
        topicId: topic.id,
        topicName: topic.name,
        priority: Boolean(topic.priority),
      });
    }
  }
  return pool;
}

export function makeItems(pool, rng = Math.random) {
  return shuffle(pool, rng).map((original) => ({
    original: { ...original, choices: original.choices.slice() },
    dealt: dealQuestion(original, rng),
  }));
}

export function streakMessage(streak) {
  if (streak === 3) return "Three straight";
  if (streak === 7) return "Seven straight";
  if (streak >= 5 && streak % 5 === 0) return `${streak} in a row`;
  return null;
}

export function emptyTopicStats() {
  return { seen: 0, correct: 0, bestAccuracy: 0, bestPoints: 0, bestCorrect: 0, bestTotal: 0 };
}

export function applyFinishedQuiz(topics, results) {
  const next = {};
  for (const [id, stats] of Object.entries(topics || {})) next[id] = { ...stats };
  const groups = new Map();
  for (const result of results || []) {
    const id = result.original?.topicId;
    if (!id) continue;
    const stats = next[id] ? next[id] : (next[id] = emptyTopicStats());
    stats.seen += 1;
    if (result.correct) stats.correct += 1;
    const group = groups.get(id) || { correct: 0, total: 0, points: 0 };
    group.total += 1;
    group.points += result.points || 0;
    if (result.correct) group.correct += 1;
    groups.set(id, group);
  }
  for (const [id, group] of groups) {
    const stats = next[id];
    const accuracy = group.total ? group.correct / group.total : 0;
    const first = !stats.bestTotal;
    if (first || accuracy > stats.bestAccuracy || (accuracy === stats.bestAccuracy && group.points > stats.bestPoints)) {
      stats.bestAccuracy = accuracy;
      stats.bestPoints = group.points;
      stats.bestCorrect = group.correct;
      stats.bestTotal = group.total;
    }
  }
  return next;
}

export function moveItem(list, index, dir) {
  const next = index + dir;
  if (!Array.isArray(list) || next < 0 || next >= list.length || index < 0 || index >= list.length) return -1;
  const [item] = list.splice(index, 1);
  list.splice(next, 0, item);
  return next;
}

function assignQuestionField(question, field, extra, raw) {
  if (!Array.isArray(question.choices)) question.choices = ["", "", "", ""];
  if (field === "q") question.q = String(raw);
  else if (field === "explanation") question.explanation = String(raw);
  else if (field === "answer") question.answer = Number(raw);
  else if (field === "choice") {
    const index = Number(extra);
    while (question.choices.length < 4) question.choices.push("");
    if (question.choices.length > 4) question.choices.length = 4;
    if (index >= 0 && index < 4) question.choices[index] = String(raw);
  }
}

export function splitSource(text) {
  const match = /^\[([^\]]+)\]\s*/.exec(text || "");
  if (!match) return { source: "", stem: text || "" };
  return { source: match[1], stem: String(text).slice(match[0].length) };
}

export function gradeNumeric(raw, accept) {
  const text = String(raw ?? "").trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return false;
  const value = Number(text);
  if (!Number.isFinite(value) || !Array.isArray(accept) || !accept.length) return false;
  const close = accept.some((target) => Math.abs(value - Number(target)) < 0.001);
  if (!close) return false;
  const exactInteger = accept.some((target) => {
    const number = Number(target);
    return Number.isInteger(number) && value === number && !text.includes(".");
  });
  if (exactInteger) return true;
  const fraction = text.includes(".") ? text.split(".")[1] : "";
  return fraction.length >= 3;
}

export function isAccent(value) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function classIndexRow(entry) {
  const row = {
    id: entry.id,
    file: entry.file,
    name: entry.name,
  };
  if (typeof entry.short === "string" && entry.short.trim()) row.short = entry.short.trim();
  if (isAccent(entry.accent)) row.accent = entry.accent.toLowerCase();
  return row;
}

export function applyClassBind(data, entry, bind, raw) {
  const parts = String(bind || "").split(".");
  if (parts[0] === "name") {
    const name = String(raw);
    data.class = name;
    if (entry) entry.name = name;
    return true;
  }
  if (parts[0] === "short") {
    if (entry) entry.short = String(raw);
    return true;
  }
  if (parts[0] === "accent") {
    const color = String(raw).trim();
    if (entry && isAccent(color)) entry.accent = color.toLowerCase();
    return true;
  }
  if (parts[0] === "about") {
    data.about = String(raw);
    return true;
  }
  if (parts[0] === "tip") {
    const index = Number(parts[1]);
    if (!Array.isArray(data.tips) || index < 0 || index >= data.tips.length) return false;
    data.tips[index] = String(raw);
    return true;
  }
  if (parts[0] === "topic") {
    const topic = data.topics?.[Number(parts[1])];
    if (!topic) return false;
    if (parts[2] === "name") topic.name = String(raw);
    else if (parts[2] === "priority") topic.priority = Boolean(raw);
    else if (parts[2] === "question") {
      const question = topic.questions?.[Number(parts[3])];
      if (!question) return false;
      assignQuestionField(question, parts[4], parts[5], raw);
    } else return false;
    return true;
  }
  if (parts[0] === "card") {
    const card = data.flashcards?.[Number(parts[1])];
    if (!card) return false;
    if (!["deck", "term", "definition", "example"].includes(parts[2])) return false;
    card[parts[2]] = String(raw);
    return true;
  }
  if (parts[0] === "passage") {
    const passage = data.passages?.[Number(parts[1])];
    if (!passage) return false;
    if (["title", "type", "note", "text"].includes(parts[2])) {
      passage[parts[2]] = String(raw);
      return true;
    }
    if (parts[2] === "question") {
      const question = passage.questions?.[Number(parts[3])];
      if (!question) return false;
      assignQuestionField(question, parts[4], parts[5], raw);
      return true;
    }
  }
  return false;
}

export function detectImport(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { type: "unknown" };
  if (
    Array.isArray(data.classes) &&
    data.classes.length > 0 &&
    data.classes.every((entry) => entry && typeof entry === "object" && entry.data && typeof entry.data === "object")
  ) {
    return { type: "bundle" };
  }
  if (data.index && data.classes && !Array.isArray(data.classes) && typeof data.classes === "object") {
    return { type: "snapshot" };
  }
  if (
    typeof data.class === "string" ||
    Array.isArray(data.topics) ||
    Array.isArray(data.flashcards) ||
    Array.isArray(data.passages) ||
    Array.isArray(data.tips)
  ) {
    return { type: "class" };
  }
  return { type: "unknown" };
}

export function decksOf(cards) {
  const names = [];
  for (const card of cards || []) {
    if (!isValidCard(card) || names.includes(card.deck)) continue;
    names.push(card.deck);
  }
  return names;
}

export function choiceText(question, index) {
  const choice = question?.choices?.[index];
  return typeof choice === "string" ? choice : "";
}

export function formatPoints(n) {
  return Math.round(n || 0).toLocaleString("en-US");
}

export function incompleteCount(working) {
  let count = 0;
  for (const data of Object.values(working?.classes || {})) {
    for (const topic of data.topics || []) {
      for (const question of topic.questions || []) if (questionErrors(question).length) count += 1;
    }
    for (const passage of data.passages || []) {
      for (const question of passage.questions || []) if (questionErrors(question).length) count += 1;
    }
    for (const card of data.flashcards || []) if (cardErrors(card).length) count += 1;
  }
  return count;
}

export function publishBlockers(working) {
  const errors = [];
  const ids = new Set();
  const files = new Set();
  const classes = working?.index?.classes || [];
  if (!classes.length) errors.push("Add at least one class before publishing.");
  for (const entry of classes) {
    if (!entry?.name || !String(entry.name).trim()) errors.push("Every class needs a name.");
    if (ids.has(entry.id)) errors.push(`Duplicate id ${entry.id}.`);
    ids.add(entry.id);
    if (files.has(entry.file)) errors.push(`Duplicate file ${entry.file}.`);
    files.add(entry.file);
    if (!/^[a-z0-9][a-z0-9-]*\.json$/.test(entry?.file || "")) errors.push(`Unsafe file name ${entry?.file}.`);
    if (!working.classes?.[entry.id]) errors.push(`Missing content for ${entry.name || entry.id}.`);
  }
  return errors;
}

export function passageQuestionCount(passage) {
  return (passage?.questions || []).filter(isValidQuestion).length;
}
