import { announce } from "./announce.js";
import { deferWrite } from "./defer.js";
import { requestRender } from "./bus.js";
import { store } from "./store.js";
import {
  answerIndex,
  buildPool,
  choiceText,
  esc,
  quizTimerSetting,
  formatPoints,
  isValidQuestion,
  makeItems,
  passageQuestionCount,
  speedPoints,
  splitSource,
  streakMessage,
  takeCount,
  usableTopics,
} from "./logic.js";
import { recordFinishedQuiz } from "./progress.js";

const PREFS_KEY = (classId) => `final-exam-study:quiz-prefs:${classId}`;
const TIMER_KEY = "final-exam-study:timer";

let session = null;
let lastFocusKey = "";

let timerMemory = null;

function readTimer() {
  if (timerMemory != null) return timerMemory;
  try {
    const saved = localStorage.getItem(TIMER_KEY);
    timerMemory = saved == null ? "off" : quizTimerSetting(saved);
  } catch {
    timerMemory = "off";
  }
  return timerMemory;
}

function writeTimer(seconds) {
  timerMemory = seconds;
  deferWrite(TIMER_KEY, () => localStorage.setItem(TIMER_KEY, String(seconds)));
}

export function getSeconds() {
  return readTimer();
}

function readPrefs(classId, topics) {
  const ids = topics.map((topic) => topic.id);
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(PREFS_KEY(classId)) || "null");
  } catch {
    saved = null;
  }
  const topicIds = Array.isArray(saved?.topicIds) ? saved.topicIds.filter((id) => ids.includes(id)) : ids;
  const count = saved?.count === "all" || Number.isInteger(saved?.count) ? saved.count : 10;
  return { topicIds: topicIds.length || ids.length ? topicIds : ids, count };
}

function writePrefs(classId, prefs) {
  deferWrite(PREFS_KEY(classId), () =>
    localStorage.setItem(PREFS_KEY(classId), JSON.stringify({ topicIds: prefs.topicIds, count: prefs.count })),
  );
}

const prefsByClass = new Map();

function prefsFor(classId, data) {
  const topics = usableTopics(data);
  if (!prefsByClass.has(classId)) {
    const prefs = readPrefs(classId, topics);
    let stored = null;
    try {
      stored = localStorage.getItem(PREFS_KEY(classId));
    } catch {
      stored = null;
    }
    if (!stored) {
      const priority = topics.filter((topic) => topic.priority).map((topic) => topic.id);
      if (priority.length) prefs.topicIds = priority;
    }
    prefsByClass.set(classId, prefs);
  }
  const prefs = prefsByClass.get(classId);
  const ids = new Set(topics.map((topic) => topic.id));
  prefs.topicIds = prefs.topicIds.filter((id) => ids.has(id));
  return prefs;
}

export function practiceTopic(classId, data, topicId) {
  const prefs = prefsFor(classId, data);
  prefs.topicIds = [topicId];
  writePrefs(classId, prefs);
  clearSession();
}

export function clearSession() {
  if (session?.timerId) clearInterval(session.timerId);
  session = null;
  lastFocusKey = "";
}

function currentItem() {
  return session?.items[session.index];
}

function paintTimer() {
  if (!session) return;
  const node = document.querySelector(".js-timer");
  const ring = document.querySelector(".js-ring");
  if (!node) return;
  const sec = Math.max(0, Math.ceil(session.remainingMs / 1000));
  node.textContent = String(sec);
  if (ring) {
    const circ = 97.39;
    const ratio = session.budgetMs ? session.remainingMs / session.budgetMs : 0;
    ring.style.strokeDashoffset = String(circ * (1 - ratio));
  }
  const timer = document.querySelector(".timer");
  timer?.classList.toggle("is-low", sec <= 5);
}

function armTimer() {
  clearInterval(session.timerId);
  session.timerId = setInterval(onTick, 100);
}

function onTick() {
  if (!session || session.untimed || session.phase !== "play" || session.paused) return;
  const delta = performance.now() - session.startedAt;
  session.remainingMs = Math.max(0, session.resumeFrom - delta);
  paintTimer();
  const sec = Math.ceil(session.remainingMs / 1000);
  if (sec === 5 && !session.announced5) {
    session.announced5 = true;
    announce("5 seconds left");
  }
  if (session.remainingMs <= 0) {
    clearInterval(session.timerId);
    lockAnswer(null, 0, true);
  }
}

function beginQuestion() {
  session.phase = "play";
  session.paused = false;
  session.picked = null;
  session.celebrate = null;
  session.timedOut = false;
  session.lastPoints = 0;
  session.announced5 = false;
  clearInterval(session.timerId);
  if (session.untimed) return;
  session.remainingMs = session.budgetMs;
  session.resumeFrom = session.budgetMs;
  session.startedAt = performance.now();
  armTimer();
}

function pauseTimer() {
  if (!session || session.untimed || session.phase !== "play" || session.paused) return;
  const delta = performance.now() - session.startedAt;
  session.remainingMs = Math.max(0, session.resumeFrom - delta);
  session.paused = true;
  clearInterval(session.timerId);
}

function resumeTimer() {
  if (!session || session.untimed || session.phase !== "play" || !session.paused) return;
  session.paused = false;
  session.resumeFrom = session.remainingMs;
  session.startedAt = performance.now();
  armTimer();
}

function surfaceVisible() {
  if (!session) return false;
  const hash = decodeURIComponent(location.hash || "");
  if (session.mode === "quiz") return hash === `#/class/${session.classId}/quiz`;
  return hash === `#/class/${session.classId}/passage/${session.passageIndex}`;
}

function matches(route) {
  if (!session || !route || session.classId !== route.classId) return false;
  if (route.name === "quiz") return session.mode === "quiz";
  if (route.name === "passage") return session.mode === "passage" && session.passageIndex === route.passageIndex;
  return false;
}

export function syncQuizVisibility(route) {
  if (!session) return;
  if (matches(route)) {
    if (session.phase === "play" && session.paused) resumeTimer();
    return;
  }
  pauseTimer();
}

export function isActivePlay(route) {
  return Boolean(session && matches(route) && session.phase !== "end");
}

export function playingPassage(classId, passageIndex) {
  return Boolean(
    session &&
      session.mode === "passage" &&
      session.classId === classId &&
      session.passageIndex === passageIndex,
  );
}

function startItems(items, meta) {
  if (session?.timerId) clearInterval(session.timerId);
  lastFocusKey = "";
  session = {
    classId: meta.classId,
    mode: meta.mode,
    passageIndex: meta.passageIndex ?? null,
    passage: meta.passage || null,
    title: meta.title,
    seconds: meta.seconds,
    untimed: meta.seconds === "off",
    budgetMs: meta.seconds === "off" ? 0 : meta.seconds * 1000,
    items,
    index: 0,
    phase: "play",
    score: 0,
    streak: 0,
    bestStreak: 0,
    results: [],
    recorded: false,
    timerId: null,
  };
  beginQuestion();
  requestRender({ resetScroll: true });
}

export function handleAction(action, el) {
  if (action === "toggle-topic") return toggleTopic(el.dataset.class, el.dataset.topic);
  if (action === "set-topics") {
    const classId = el.dataset.class;
    const prefs = prefsByClass.get(classId);
    if (!prefs) return false;
    const all = (el.dataset.ids || "").split(",").filter(Boolean);
    prefs.topicIds = el.dataset.mode === "all" ? all : [];
    writePrefs(classId, prefs);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "set-count") {
    const prefs = prefsByClass.get(el.dataset.class);
    if (!prefs) return false;
    prefs.count = el.dataset.count === "all" ? "all" : Number(el.dataset.count);
    writePrefs(el.dataset.class, prefs);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "set-seconds") {
    const seconds = quizTimerSetting(el.dataset.seconds);
    writeTimer(seconds);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "start-quiz") {
    const data = store.classData(el.dataset.class);
    if (!data) return true;
    return startQuiz(el.dataset.class, data);
  }
  if (action === "answer") {
    answer(Number(el.dataset.choice));
    return true;
  }
  if (action === "next-question") {
    nextQuestion();
    return true;
  }
  if (action === "retry-missed") {
    retryMissed();
    return true;
  }
  if (action === "back-setup") {
    clearSession();
    requestRender({ resetScroll: true });
    return true;
  }
  if (action === "start-passage") {
    const data = store.classData(el.dataset.class);
    const index = Number(el.dataset.index);
    const passage = data?.passages?.[index];
    if (!passage) return true;
    return startPassage(el.dataset.class, { ...passage, index });
  }
  return false;
}

function toggleTopic(classId, topicId) {
  const prefs = prefsByClass.get(classId);
  if (!prefs) return false;
  if (prefs.topicIds.includes(topicId)) prefs.topicIds = prefs.topicIds.filter((id) => id !== topicId);
  else prefs.topicIds = [...prefs.topicIds, topicId];
  writePrefs(classId, prefs);
  requestRender({ keepScroll: true });
  return true;
}

function startQuiz(classId, data) {
  const prefs = prefsFor(classId, data);
  const pool = buildPool(data, prefs.topicIds);
  const count = takeCount(pool.length, prefs.count);
  if (!count) return true;
  const items = makeItems(pool).slice(0, count);
  startItems(items, {
    classId,
    mode: "quiz",
    seconds: readTimer(),
    title: "Quiz",
  });
  return true;
}

function startPassage(classId, passage) {
  const questions = (passage.questions || []).filter(isValidQuestion).map((question) => ({
    q: question.q,
    choices: question.choices.slice(),
    answer: Number.isInteger(question.answer) ? question.answer : Number(question.answer),
    explanation: question.explanation,
    topicId: null,
    topicName: passage.title || "Passage",
    priority: false,
  }));
  if (!questions.length) return true;
  startItems(makeItems(questions), {
    classId,
    mode: "passage",
    passageIndex: passage.index,
    passage: {
      title: passage.title,
      type: passage.type,
      note: passage.note,
      text: passage.text,
    },
    seconds: readTimer(),
    title: passage.title || "Passage",
  });
  return true;
}

function answer(choice) {
  if (!session || session.phase !== "play" || session.paused) return;
  const item = currentItem();
  const correct = choice === item.dealt.answerAt;
  const points = !session.untimed && correct ? speedPoints(session.remainingMs, session.budgetMs) : 0;
  lockAnswer(choice, points, false);
}

function lockAnswer(picked, points, timedOut) {
  if (!session || session.phase !== "play") return;
  clearInterval(session.timerId);
  const item = currentItem();
  const correct = !timedOut && picked === item.dealt.answerAt;
  session.phase = "feedback";
  session.picked = picked;
  session.lastPoints = points;
  session.timedOut = timedOut;
  if (correct) {
    session.streak += 1;
    session.bestStreak = Math.max(session.bestStreak, session.streak);
    session.score += points;
    session.celebrate = streakMessage(session.streak);
  } else {
    session.streak = 0;
    session.celebrate = null;
  }
  session.results.push({
    original: item.original,
    pickedOriginal: picked == null ? null : item.dealt.choices[picked].index,
    correct,
    points,
    timedOut,
  });
  requestRender({ keepScroll: true });
  const explanation = item.original.explanation || "";
  if (timedOut) announce(`Time's up. ${explanation}`);
  else if (correct) announce(session.untimed ? `Correct. ${explanation}` : `Correct. ${points} points. ${explanation}`);
  else announce(`Not quite. ${explanation}`);
}

function nextQuestion() {
  if (!session || session.phase !== "feedback") return;
  if (session.index + 1 >= session.items.length) {
    session.phase = "end";
    if (!session.recorded) {
      session.recorded = true;
      recordFinishedQuiz(session.classId, session.results);
    }
    requestRender({ resetScroll: true });
    announce(`Quiz finished. ${session.results.filter((result) => result.correct).length} of ${session.results.length} correct.`);
    return;
  }
  session.index += 1;
  beginQuestion();
  requestRender({ resetScroll: true });
}

function retryMissed() {
  if (!session) return;
  const missed = session.results.filter((result) => !result.correct).map((result) => result.original);
  if (!missed.length) return;
  startItems(makeItems(missed), {
    classId: session.classId,
    mode: session.mode,
    passageIndex: session.passageIndex,
    passage: session.passage,
    seconds: session.seconds,
    title: session.title,
  });
}

export function onKey(event) {
  if (!session || !surfaceVisible()) return false;
  if (event.key >= "1" && event.key <= "4" && session.phase === "play") {
    answer(Number(event.key) - 1);
    return true;
  }
  if (event.key === "Enter" && session.phase === "feedback") {
    if (event.target?.closest?.(".js-next")) return false;
    event.preventDefault();
    nextQuestion();
    return true;
  }
  return false;
}

export function afterQuizRender(route) {
  syncQuizVisibility(route);
  if (!matches(route)) return;
  paintTimer();
  focusQuiz(route);
}

export function renderAnswerPreview(question) {
  const answer = answerIndex(question || {});
  return `
    <div class="tiles preview-tiles" aria-hidden="true">
      ${[0, 1, 2, 3]
        .map((index) => {
          const text = choiceText(question, index).trim() || `Choice ${index + 1}`;
          return `<div class="tile tile-${index} ${index === answer ? "is-correct" : ""}">${shape(index)}<span class="tile-key">${index + 1}</span><span class="tile-text">${esc(text)}</span>${index === answer ? '<span class="mark">Correct</span>' : ""}</div>`;
        })
        .join("")}
    </div>
  `;
}

export function focusQuiz(route) {
  if (!matches(route) || !session) return;
  const key = `${session.phase}:${session.index}:${session.mode}:${session.passageIndex}`;
  if (key === lastFocusKey) return;
  lastFocusKey = key;
  if (session.phase === "play") document.getElementById("prompt")?.focus({ preventScroll: false });
  if (session.phase === "feedback") document.querySelector(".js-next")?.focus({ preventScroll: false });
  if (session.phase === "end") document.querySelector(".js-end-title")?.focus({ preventScroll: false });
}

export function onField(el) {
  if (el.dataset.ui === "seconds") {
    writeTimer(clampSeconds(el.value));
    requestRender({ keepScroll: true });
    return true;
  }
  return false;
}

function shape(index) {
  if (index === 0) return '<svg class="shape" viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,3 29,29 3,29"/></svg>';
  if (index === 1) return '<svg class="shape" viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,2 30,16 16,30 2,16"/></svg>';
  if (index === 2) return '<svg class="shape" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12"/></svg>';
  return '<svg class="shape" viewBox="0 0 32 32" aria-hidden="true"><rect x="5" y="5" width="22" height="22" rx="2"/></svg>';
}

function topicPicker(classId, topics, prefs) {
  const priority = topics.filter((topic) => topic.priority);
  const lead = (priority.length ? priority : topics).slice(0, 4);
  const more = topics.filter((topic) => !lead.includes(topic));
  return `${topicGroup(classId, lead, prefs)}${
    more.length
      ? `<details class="fold"><summary>More topics</summary>${topicGroup(classId, more, prefs)}</details>`
      : ""
  }`;
}

function topicGroup(classId, topics, prefs) {
  if (!topics.length) return "";
  return `<ul class="line-list">${topics
    .map((topic) => {
      const on = prefs.topicIds.includes(topic.id);
      const ready = topic.questions.filter(isValidQuestion).length;
      return `<li><button type="button" class="line-btn ${on ? "is-on" : ""}" data-action="toggle-topic" data-class="${esc(classId)}" data-topic="${esc(topic.id)}" aria-pressed="${on}"><span>${esc(topic.name)}</span><span class="chip-count">${ready}${topic.priority ? ` · ${store.classData(classId)?.mode === "math" ? "Exam-heavy" : "Study guide"}` : ""}</span></button></li>`;
    })
    .join("")}</ul>`;
}

function studyBadge(classId) {
  const math = store.classData(classId)?.mode === "math";
  return `<span class="hint">${math ? "Exam-heavy" : "Study guide"}</span>`;
}

export function renderSecondsPicker() {
  const seconds = readTimer();
  const options = [
    ["off", "Off"],
    [30, "30s"],
    [20, "20s"],
    [10, "10s"],
  ];
  return `
    <fieldset class="picker">
      <legend>Time per question</legend>
      <div class="preset-row">
        ${options
          .map(
            ([value, label]) => `
          <button type="button" class="chip ${seconds === value ? "is-on" : ""}" data-action="set-seconds" data-seconds="${value}" aria-pressed="${seconds === value}">
            ${label}
          </button>`,
          )
          .join("")}
      </div>
      <p class="hint">${seconds === "off" ? "Off waits until you answer. The score is how many you get right." : "A timed question ends when the clock runs out. Faster correct answers score more."}</p>
    </fieldset>
  `;
}

export function renderSetup(classId, data) {
  const topics = usableTopics(data);
  const prefs = prefsFor(classId, data);
  const pool = buildPool(data, prefs.topicIds);
  const count = takeCount(pool.length, prefs.count);
  const allIds = topics.map((topic) => topic.id).join(",");
  const counts = [5, 10, 20];
  return `
    <section class="setup">
      <header class="class-hero">
        <h1>Quiz</h1>
        <p class="lede">Questions and answer order are shuffled.</p>
      </header>
      ${renderSecondsPicker()}
      <fieldset class="picker">
        <legend>How many questions?</legend>
        <div class="preset-row">
          ${counts
            .map(
              (value) => `
            <button type="button" class="chip ${prefs.count === value ? "is-on" : ""}" data-action="set-count" data-class="${esc(classId)}" data-count="${value}" aria-pressed="${prefs.count === value}">${value}</button>`,
            )
            .join("")}
          <button type="button" class="chip ${prefs.count === "all" ? "is-on" : ""}" data-action="set-count" data-class="${esc(classId)}" data-count="all" aria-pressed="${prefs.count === "all"}">All</button>
        </div>
      </fieldset>
      <fieldset class="picker">
        <legend>Topics</legend>
        <div class="preset-row">
          <button type="button" class="chip ${prefs.topicIds.length === topics.length ? "is-on" : ""}" data-action="set-topics" data-class="${esc(classId)}" data-mode="all" data-ids="${esc(allIds)}" aria-pressed="${prefs.topicIds.length === topics.length}">All</button>
          <button type="button" class="chip" data-action="set-topics" data-class="${esc(classId)}" data-mode="none" data-ids="">Clear</button>
        </div>
        ${topicPicker(classId, topics, prefs)}
      </fieldset>
      <p class="pool-note">${pool.length ? `${count} of ${pool.length} questions in this set.` : "Pick at least one topic with questions."}</p>
      <button type="button" class="btn primary" data-action="start-quiz" data-class="${esc(classId)}" ${count ? "" : "disabled"}>Start quiz</button>
    </section>
  `;
}

function hud(item) {
  const total = session.items.length;
  const hot = session.phase === "feedback" && session.results.at(-1)?.correct;
  return `
    <div class="hud">
      <div>
        <p class="eyebrow">Question ${session.index + 1} of ${total}</p>
        <p class="topic-line">${esc(item.original.topicName || "Question")} ${item.original.priority ? studyBadge(session.classId) : ""}</p>
      </div>
      <div class="hud-score">
        ${
          session.untimed
            ? `<p class="points">${session.results.filter((result) => result.correct).length}<span> correct</span></p>`
            : `<p class="points">${formatPoints(session.score)} <span>pts</span></p><p class="streak ${hot ? "pop" : ""}">Streak ${session.streak}</p>`
        }
      </div>
      ${
        session.untimed
          ? ""
          : `<div class="timer ${Math.ceil(session.remainingMs / 1000) <= 5 ? "is-low" : ""}" aria-hidden="true">
        <svg class="ring" viewBox="0 0 36 36">
          <circle class="ring-bg" cx="18" cy="18" r="15.5"></circle>
          <circle class="ring-fg js-ring" cx="18" cy="18" r="15.5" stroke-dasharray="97.39" stroke-dashoffset="0"></circle>
        </svg>
        <span class="js-timer">${Math.max(0, Math.ceil(session.remainingMs / 1000))}</span>
      </div>`
      }
    </div>
  `;
}

function tiles(item) {
  const locked = session.phase !== "play";
  return `
    <div class="tiles" role="group" aria-label="Answers">
      ${item.dealt.choices
        .map((choice, index) => {
          const showCorrect = locked && index === item.dealt.answerAt;
          const showWrong = locked && index === session.picked && index !== item.dealt.answerAt;
          const dim = locked && !showCorrect && !showWrong;
          return `
          <button type="button" class="tile tile-${index} ${showCorrect ? "is-correct" : ""} ${showWrong ? "is-wrong" : ""} ${dim ? "is-dim" : ""}" data-action="answer" data-choice="${index}" aria-keyshortcuts="${index + 1}" ${locked ? "disabled" : ""}>
            ${shape(index)}
            <span class="tile-key">${index + 1}</span>
            <span class="tile-text">${esc(choice.text)}</span>
            ${showCorrect ? '<span class="mark">Correct</span>' : ""}
            ${showWrong ? '<span class="mark">Your pick</span>' : ""}
          </button>`;
        })
        .join("")}
    </div>
  `;
}

function playBody() {
  const item = currentItem();
  const source = splitSource(item.original.q);
  const correctText = item.original.choices[item.original.answer] || "";
  const pickedText =
    session.picked == null ? "" : item.dealt.choices[session.picked]?.text || "";
  const correct = session.phase === "feedback" && session.results.at(-1)?.correct;
  let banner = "";
  if (session.phase === "feedback") {
    const title = session.timedOut ? "Time’s up" : correct ? "Correct" : "Not quite";
    banner = `
      <div class="result-banner ${correct ? "is-good" : "is-bad"}">
        <p class="result-title">${title}${correct ? ` · +${formatPoints(session.lastPoints)}` : ""}</p>
        ${!correct && pickedText ? `<p><strong>Your answer:</strong> ${esc(pickedText)}</p>` : ""}
        ${!correct ? `<p><strong>Answer:</strong> ${esc(correctText)}</p>` : ""}
        <p>${esc(item.original.explanation || "")}</p>
      </div>`;
  }
  const last = session.index + 1 >= session.items.length;
  return `
    ${hud(item)}
    ${source.source ? `<p class="source-tag">${esc(source.source)}</p>` : ""}
    <h2 class="prompt math" id="prompt" tabindex="-1">${esc(source.stem)}</h2>
    ${banner}
    ${tiles(item)}
    ${
      session.phase === "feedback"
        ? `<button type="button" class="btn primary js-next" data-action="next-question">${last ? "See results" : "Next question"}</button>`
        : `<p class="hint">Press 1, 2, 3, or 4 to answer. Enter continues after the explanation.</p>`
    }
  `;
}

function endScreen() {
  const total = session.results.length;
  const correct = session.results.filter((result) => result.correct).length;
  const pct = total ? Math.round((correct / total) * 100) : 0;
  const missed = session.results.filter((result) => !result.correct);
  const headline = pct >= 90 ? "Excellent" : pct >= 70 ? "Solid work" : "Good practice";
  return `
    <section class="end">
      <p class="eyebrow">Results</p>
      <h2 class="end-title js-end-title" tabindex="-1">${session.untimed ? `${correct} of ${total}` : headline}</h2>
      ${session.untimed ? "" : `<p class="end-score">${formatPoints(session.score)} <span>points</span></p>`}
      <ul class="end-stats">
        <li>${correct}/${total} correct</li>
        <li>${pct}% accuracy</li>
        ${session.untimed ? "" : `<li>Best streak ${session.bestStreak}</li>`}
      </ul>
      <div class="end-actions">
        ${missed.length ? `<button type="button" class="btn primary" data-action="retry-missed">Retry missed</button>` : ""}
        <button type="button" class="btn" data-action="back-setup">${session.mode === "passage" ? "Start over" : "New quiz"}</button>
        ${session.mode === "passage" ? `<a class="btn" href="#/class/${esc(session.classId)}/passages">All passages</a>` : ""}
      </div>
      <section class="review">
        <h3>${missed.length ? `Missed questions (${missed.length})` : "No misses in this set"}</h3>
        ${
          missed.length
            ? missed
                .map((result) => {
                  const yours =
                    result.timedOut || result.pickedOriginal == null
                      ? "Time ran out"
                      : result.original.choices[result.pickedOriginal] || "No answer";
                  return `
                  <article class="review-card">
                    <p class="eyebrow">${esc(result.original.topicName || "Question")}</p>
                    <h4>${esc(result.original.q)}</h4>
                    <p><strong>Your answer:</strong> ${esc(yours)}</p>
                    <p><strong>Answer:</strong> ${esc(result.original.choices[result.original.answer] || "")}</p>
                    <p>${esc(result.original.explanation || "")}</p>
                  </article>`;
                })
                .join("")
            : `<p class="lede">Every question in this round was correct.</p>`
        }
      </section>
    </section>
  `;
}

function passageSheet(passage) {
  const type = String(passage.type || "passage");
  const label = type.slice(0, 1).toUpperCase() + type.slice(1);
  return `
    <article class="passage-sheet">
      <header>
        <p class="eyebrow">${esc(label)}</p>
        <h2>${esc(passage.title || "Passage")}</h2>
        ${passage.note ? `<p class="note">${esc(passage.note)}</p>` : ""}
      </header>
      <div class="passage-text">${esc(passage.text || "")}</div>
    </article>
  `;
}

export function renderPlayer() {
  if (!session) return "";
  const inner = session.phase === "end" ? endScreen() : `<div class="play">${playBody()}</div>`;
  if (!session.passage) return inner;
  return `<div class="passage-play">${passageSheet(session.passage)}<div class="play-column">${inner}</div></div>`;
}

export function renderQuiz(classId, data) {
  if (session && session.classId === classId && session.mode === "quiz") return renderPlayer();
  return renderSetup(classId, data);
}

export function renderPassageStart(classId, passage, index) {
  const ready = passageQuestionCount(passage);
  return `
    ${passageSheet(passage)}
    <aside class="passage-start">
      <h2>Questions</h2>
      <p>${ready ? `${ready} question${ready === 1 ? "" : "s"} on this passage.` : "This passage has no complete questions yet."}</p>
      ${renderSecondsPicker()}
      <button type="button" class="btn primary" data-action="start-passage" data-class="${esc(classId)}" data-index="${index}" ${ready ? "" : "disabled"}>Start questions</button>
    </aside>
  `;
}

document.addEventListener("visibilitychange", () => {
  if (!session || session.phase !== "play") return;
  if (document.hidden) pauseTimer();
  else if (session.paused && surfaceVisible()) resumeTimer();
});
