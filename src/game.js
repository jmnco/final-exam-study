import { requestRender } from "./bus.js";
import { deferWrite } from "./defer.js";
import { esc, shuffle } from "./logic.js";

const PREFS = "final-exam-study:game-prefs:class-5";
const PROGRESS = "final-exam-study:game-progress:class-5";
const MISSED = "final-exam-study:game-missed:class-5";

let deck = null;
let loadError = "";
let run = null;
let clock = null;

const SHAPES = [
  `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4 L28 28 H4 Z"/></svg>`,
  `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3 L29 16 L16 29 L3 16 Z"/></svg>`,
  `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="11"/></svg>`,
  `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="6" y="6" width="20" height="20"/></svg>`,
];
const FLAME = `<svg class="qg-flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 3 2 4.2 2 6.2 1.2-.8 1.6-2.4 1.6-2.4 2.6 2.2 3.4 4.6 3.4 7.2a7 7 0 1 1-14 0c0-2.2.8-3.8 2-5.2.2 1.8 1.2 2.8 2.2 2.8C9.2 7.2 10 4.2 12 2z"/></svg>`;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function prefs() {
  const saved = readJson(PREFS, null);
  return {
    setId: saved?.setId || "all",
    seconds: saved?.seconds === "off" || [20, 30, 60].includes(saved?.seconds) ? saved.seconds : 20,
    shuffle: saved?.shuffle !== false,
  };
}

function writePrefs(next) {
  deferWrite(PREFS, () => localStorage.setItem(PREFS, JSON.stringify(next)));
}

function missedIds() {
  const ids = readJson(MISSED, []);
  return Array.isArray(ids) ? ids : [];
}

function writeMissed(ids) {
  deferWrite(MISSED, () => localStorage.setItem(MISSED, JSON.stringify(ids)));
}

export function gameCoversPage() {
  return Boolean(run && (run.phase === "play" || run.phase === "feedback" || run.phase === "end"));
}

function ensureDeck() {
  if (deck || loadError) return;
  const url = `${import.meta.env.BASE_URL}data/games/psych-final.json`;
  fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error("Could not load the question deck.");
      return response.json();
    })
    .then((data) => {
      deck = data;
      requestRender({ keepScroll: true });
    })
    .catch((error) => {
      loadError = error.message || "Could not load the question deck.";
      requestRender({ keepScroll: true });
    });
}

function byId(id) {
  return deck.questions.find((question) => question.id === id) || null;
}

function questionsFor(setId) {
  const all = deck.questions;
  if (setId === "all") return all.slice();
  if (setId === "quick75") return quick75(all);
  if (setId === "missed") {
    const wanted = new Set(missedIds());
    return all.filter((question) => wanted.has(question.id));
  }
  const unit = deck.units.find((item) => item.id === setId);
  if (!unit) return all.slice();
  const items = new Set(unit.items);
  return all.filter((question) => items.has(question.item));
}

function quick75(all) {
  const groups = new Map();
  for (const question of all) {
    if (!groups.has(question.item)) groups.set(question.item, []);
    groups.get(question.item).push(question);
  }
  const picked = [];
  const used = new Set();
  for (let item = 1; item <= 67; item += 1) {
    const pool = groups.get(item) || [];
    if (!pool.length) continue;
    const choice = pool[Math.floor(Math.random() * pool.length)];
    picked.push(choice);
    used.add(choice.id);
  }
  const rest = shuffle(all.filter((question) => !used.has(question.id)));
  return picked.concat(rest.slice(0, 75 - picked.length));
}

function deal(question) {
  const choices = shuffle(question.choices.map((text, index) => ({ text, index })));
  return { question, choices, answerAt: choices.findIndex((choice) => choice.index === question.answer) };
}

function gradeLetter(percent) {
  if (percent >= 90) return "A";
  if (percent >= 82) return "B";
  if (percent >= 70) return "C";
  if (percent >= 60) return "D";
  return "F";
}

function pointsFor(correct, remaining, budget, streak) {
  if (!correct) return 0;
  const speed = budget ? Math.round(500 + 500 * (Math.max(0, remaining) / budget)) : 1000;
  return speed + Math.max(0, streak - 1) * 100;
}

function saveProgress() {
  if (!run) return;
  const payload = {
    setId: run.setId,
    seconds: run.seconds,
    ids: run.items.map((item) => item.question.id),
    index: run.index,
    score: run.score,
    streak: run.streak,
    bestStreak: run.bestStreak,
    results: run.results,
    phase: run.phase,
    remainingMs: run.remainingMs,
  };
  deferWrite(PROGRESS, () => localStorage.setItem(PROGRESS, JSON.stringify(payload)));
}

function clearProgress() {
  localStorage.removeItem(PROGRESS);
}

function start(setId, seconds, shuffleQuestions) {
  const pool = questionsFor(setId);
  const ordered = shuffleQuestions ? shuffle(pool) : pool.slice();
  if (!ordered.length) return;
  run = {
    setId,
    seconds,
    items: ordered.map(deal),
    index: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    results: [],
    phase: "play",
    budget: seconds === "off" ? 0 : seconds * 1000,
    remainingMs: seconds === "off" ? 0 : seconds * 1000,
    startedAt: performance.now(),
  };
  saveProgress();
  requestRender({ resetScroll: true });
}

function resume() {
  const saved = readJson(PROGRESS, null);
  if (!saved?.ids?.length || !deck) return false;
  const items = saved.ids.map(byId).filter(Boolean).map(deal);
  if (!items.length) return false;
  let index = saved.index || 0;
  const results = saved.results || [];
  if (saved.phase === "feedback" && results.at(-1)?.id === saved.ids[index]) index += 1;
  const done = index >= items.length;
  run = {
    setId: saved.setId,
    seconds: saved.seconds,
    items,
    index: done ? items.length - 1 : index,
    score: saved.score || 0,
    streak: saved.streak || 0,
    bestStreak: saved.bestStreak || 0,
    results,
    phase: done ? "end" : "play",
    budget: saved.seconds === "off" ? 0 : saved.seconds * 1000,
    remainingMs: saved.seconds === "off" ? 0 : saved.remainingMs || saved.seconds * 1000,
    startedAt: performance.now(),
  };
  requestRender({ resetScroll: true });
  return true;
}

function finishQuestion(picked, timedOut) {
  const item = run.items[run.index];
  const correct = !timedOut && picked === item.answerAt;
  run.streak = correct ? run.streak + 1 : 0;
  run.bestStreak = Math.max(run.bestStreak, run.streak);
  const points = pointsFor(correct, run.remainingMs, run.budget, run.streak);
  run.score += points;
  run.results.push({
    id: item.question.id,
    item: item.question.item,
    theme: item.question.theme,
    q: item.question.q,
    correctText: item.question.choices[item.question.answer],
    explanation: item.question.explanation,
    correct,
    points,
    timedOut,
  });
  const missed = new Set(missedIds());
  if (correct) missed.delete(item.question.id);
  else missed.add(item.question.id);
  writeMissed([...missed]);
  run.phase = "feedback";
  run.lastPicked = picked;
  saveProgress();
  requestRender({ keepScroll: true });
}

function stopClock() {
  clearInterval(clock);
  clock = null;
}

export function afterRender() {
  stopClock();
  if (!run || run.phase !== "play" || !run.budget) return;
  const ring = document.querySelector(".js-qg-ring");
  const label = document.querySelector(".js-qg-count");
  if (!ring || !label) return;
  const paint = () => {
    const left = Math.max(0, run.remainingMs - (performance.now() - run.startedAt));
    const ratio = run.budget ? left / run.budget : 0;
    const length = 2 * Math.PI * 42;
    ring.style.strokeDashoffset = String(length * (1 - ratio));
    label.textContent = String(Math.ceil(left / 1000));
    if (left <= 0) {
      stopClock();
      finishQuestion(null, true);
    }
  };
  paint();
  clock = setInterval(paint, 100);
}

export function onKey(event) {
  if (!run || run.phase !== "play") return false;
  const number = Number(event.key);
  if (number >= 1 && number <= 4) {
    event.preventDefault();
    finishQuestion(number - 1, false);
    return true;
  }
  return false;
}

export function handleAction(action, el) {
  if (action === "game-set") {
    const next = { ...prefs(), setId: el.dataset.set };
    writePrefs(next);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "game-seconds") {
    const value = el.dataset.seconds === "off" ? "off" : Number(el.dataset.seconds);
    writePrefs({ ...prefs(), seconds: value });
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "game-shuffle") {
    writePrefs({ ...prefs(), shuffle: el.checked });
    return true;
  }
  if (action === "game-start") {
    const chosen = prefs();
    start(chosen.setId, chosen.seconds, chosen.shuffle);
    return true;
  }
  if (action === "game-resume") {
    resume();
    return true;
  }
  if (action === "game-answer") {
    if (!run || run.phase !== "play") return true;
    stopClock();
    if (run.budget) run.remainingMs = Math.max(0, run.remainingMs - (performance.now() - run.startedAt));
    finishQuestion(Number(el.dataset.choice), false);
    return true;
  }
  if (action === "game-next") {
    if (!run) return true;
    if (run.index + 1 >= run.items.length) {
      run.phase = "end";
      clearProgress();
    } else {
      run.index += 1;
      run.phase = "play";
      run.remainingMs = run.budget;
      run.startedAt = performance.now();
      saveProgress();
    }
    requestRender({ resetScroll: true });
    return true;
  }
  if (action === "game-missed") {
    const chosen = prefs();
    writePrefs({ ...chosen, setId: "missed" });
    start("missed", chosen.seconds, true);
    return true;
  }
  if (action === "game-again") {
    const chosen = prefs();
    start(run?.setId || chosen.setId, chosen.seconds, chosen.shuffle);
    return true;
  }
  if (action === "game-leave") {
    stopClock();
    if (run?.phase === "play" || run?.phase === "feedback") saveProgress();
    run = null;
    return true;
  }
  return false;
}

function setup(classId) {
  const chosen = prefs();
  const total = deck.questions.length;
  const saved = readJson(PROGRESS, null);
  const canResume = Boolean(saved?.ids?.length && saved.phase !== "end");
  const missed = missedIds().length;
  const sets = [
    ["all", `Psych Final Exam (all ${total} questions)`],
    ...deck.units.map((unit) => {
      const count = deck.questions.filter((question) => unit.items.includes(question.item)).length;
      return [unit.id, `${unit.name} (${count})`];
    }),
    ["quick75", "Quick 75"],
  ];
  if (missed) sets.push(["missed", `Missed questions (${missed})`]);
  return `
    <section class="qg-setup">
      <h1>Quiz Game</h1>
      <p class="lede">A timed final-exam practice set for AP Psychology. Answer order changes every play.</p>
      <fieldset class="picker">
        <legend>Set</legend>
        <ul class="line-list">
          ${sets
            .map(
              ([id, label]) => `
            <li><button type="button" class="line-btn ${chosen.setId === id ? "is-on" : ""}" data-action="game-set" data-set="${esc(id)}" aria-pressed="${chosen.setId === id}"><span>${esc(label)}</span></button></li>`,
            )
            .join("")}
        </ul>
      </fieldset>
      <fieldset class="picker">
        <legend>Timer</legend>
        <div class="preset-row">
          ${[["20", "20s"], ["30", "30s"], ["60", "60s"], ["off", "No timer"]]
            .map(
              ([value, label]) => `
            <button type="button" class="chip ${String(chosen.seconds) === value ? "is-on" : ""}" data-action="game-seconds" data-seconds="${value}" aria-pressed="${String(chosen.seconds) === value}">${label}</button>`,
            )
            .join("")}
        </div>
      </fieldset>
      <label class="check"><input type="checkbox" data-action="game-shuffle" ${chosen.shuffle ? "checked" : ""} /> Shuffle question order</label>
      <div class="row-actions">
        <button type="button" class="btn primary" data-action="game-start">Play</button>
        ${canResume ? `<button type="button" class="btn" data-action="game-resume">Resume</button>` : ""}
      </div>
      <p class="hint"><a href="#/class/${esc(classId)}">Back to the course overview</a></p>
    </section>
  `;
}

function countdown() {
  if (!run.budget) return `<p class="qg-notimer">No timer</p>`;
  const length = (2 * Math.PI * 42).toFixed(2);
  const seconds = Math.ceil(run.remainingMs / 1000);
  return `
    <div class="qg-clock" aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="42" class="qg-ring-bg"></circle>
        <circle cx="50" cy="50" r="42" class="qg-ring js-qg-ring" stroke-dasharray="${length}" stroke-dashoffset="0"></circle>
      </svg>
      <span class="js-qg-count">${seconds}</span>
    </div>
  `;
}

function board() {
  const item = run.items[run.index];
  const locked = run.phase === "feedback";
  const last = run.results.at(-1);
  return `
    <section class="quiz-game ${locked ? "is-feedback" : ""}">
      ${
        locked
          ? `<div class="qg-result ${last.correct ? "is-good" : "is-bad"}">
              <p class="qg-verdict">${last.correct ? "Correct" : "Incorrect"}</p>
              <p>${last.points} points</p>
              <p class="qg-streak">${last.correct && run.streak > 1 ? `${FLAME} ${run.streak} in a row` : "Streak 0"}</p>
              <p>Score ${run.score}</p>
            </div>`
          : ""
      }
      <div class="qg-top">
        ${countdown()}
        <div class="qg-card">
          <p class="qg-count">Question ${run.index + 1} of ${run.items.length}</p>
          <p class="qg-theme">Item ${item.question.item} · ${esc(item.question.theme)}</p>
          <h2>${esc(item.question.q)}</h2>
        </div>
      </div>
      <div class="qg-tiles" role="group" aria-label="Answers">
        ${item.choices
          .map((choice, index) => {
            const show = locked && index === item.answerAt;
            return `
            <button type="button" class="qg-tile qg-tile-${index} ${show ? "is-answer" : ""}" data-action="game-answer" data-choice="${index}" ${locked ? "disabled" : ""}>
              <span class="qg-shape">${SHAPES[index]}</span>
              <span class="qg-text">${esc(choice.text)}</span>
            </button>`;
          })
          .join("")}
      </div>
      ${
        locked
          ? `<div class="qg-explain">
              <p><strong>Answer.</strong> ${esc(item.question.choices[item.question.answer])}</p>
              <p>${esc(item.question.explanation)}</p>
              <button type="button" class="btn primary" data-action="game-next">${run.index + 1 >= run.items.length ? "See results" : "Next"}</button>
            </div>`
          : `<p class="qg-leave"><a href="#/class/${esc(deck.classId)}" data-action="game-leave">Leave game</a></p>`
      }
    </section>
  `;
}

function podium() {
  const total = run.results.length;
  const correct = run.results.filter((result) => result.correct).length;
  const percent = total ? Math.round((correct / total) * 100) : 0;
  const letter = gradeLetter(percent);
  const groups = new Map();
  for (const result of run.results.filter((item) => !item.correct)) {
    const key = `${result.item}. ${result.theme}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(result);
  }
  return `
    <section class="quiz-game qg-end">
      <p class="qg-kicker">Results</p>
      <div class="qg-podium" aria-label="Score summary">
        <p class="qg-score">${run.score}</p>
        <p>${percent}% correct · ${correct} of ${total}</p>
        <p class="qg-grade">Projected grade ${letter}</p>
        <p>The goal is 82% or higher.</p>
      </div>
      <h2>Review missed questions</h2>
      ${
        groups.size
          ? [...groups.entries()]
              .map(
                ([theme, items]) => `
            <section class="qg-miss">
              <h3>${esc(theme)}</h3>
              ${items
                .map(
                  (item) => `
                <article>
                  <p>${esc(item.q)}</p>
                  <p><strong>Answer.</strong> ${esc(item.correctText)}</p>
                  <p>${esc(item.explanation)}</p>
                </article>`,
                )
                .join("")}
            </section>`,
              )
              .join("")
          : `<p>No missed questions in this round.</p>`
      }
      <div class="row-actions">
        ${groups.size ? `<button type="button" class="btn primary" data-action="game-missed">Replay missed only</button>` : ""}
        <button type="button" class="btn" data-action="game-again">Play again</button>
        <a class="btn" href="#/class/${esc(deck.classId)}" data-action="game-leave">Back to Psych</a>
      </div>
    </section>
  `;
}

export function renderGame(classId) {
  ensureDeck();
  if (loadError) return `<p>${esc(loadError)}</p>`;
  if (!deck) return `<p>Loading the question deck.</p>`;
  if (deck.classId !== classId) return `<p>This game belongs to another course.</p>`;
  if (!run) return setup(classId);
  if (run.phase === "end") return podium();
  return board();
}
