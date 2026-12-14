import { requestRender } from "./bus.js";
import { esc } from "./logic.js";

const marksKey = (classId, sheetId) => `final-exam-study:sheet:${classId}:${sheetId}`;
const scratchKey = (classId, sheetId, n) => `final-exam-study:scratch:${classId}:${sheetId}:${n}`;

let focusN = null;
let redo = false;
const reveal = new Map();
let mock = null;

function readMarks(classId, sheetId) {
  try {
    return JSON.parse(localStorage.getItem(marksKey(classId, sheetId)) || "{}");
  } catch {
    return {};
  }
}

function writeMarks(classId, sheetId, marks) {
  localStorage.setItem(marksKey(classId, sheetId), JSON.stringify(marks));
}

export function sheetSummary(classId, sheets) {
  let total = 0;
  let marked = 0;
  let solid = 0;
  let shaky = 0;
  let missed = 0;
  for (const sheet of sheets || []) {
    const marks = readMarks(classId, sheet.id);
    for (const problem of sheet.problems || []) {
      total += 1;
      const mark = marks[problem.n];
      if (!mark) continue;
      marked += 1;
      if (mark === "solid") solid += 1;
      else if (mark === "shaky") shaky += 1;
      else if (mark === "missed") missed += 1;
    }
  }
  return { total, marked, solid, shaky, missed };
}

function tally(marks, problems) {
  const counts = { solid: 0, shaky: 0, missed: 0 };
  for (const problem of problems) {
    const mark = marks[problem.n];
    if (counts[mark] != null) counts[mark] += 1;
  }
  return counts;
}

function paintMock() {
  if (!mock || mock.finished || mock.paused) return;
  const node = document.querySelector(".js-sheet-timer");
  if (!node) return;
  const left = Math.max(0, mock.remaining - (performance.now() - mock.started));
  const total = Math.ceil(left / 1000);
  const minutes = String(Math.floor(total / 60)).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  node.textContent = `${minutes}:${seconds}`;
  if (left <= 0) finishMock();
}

function finishMock() {
  if (!mock) return;
  mock.finished = true;
  mock.paused = true;
  clearInterval(mock.timer);
  requestRender({ keepScroll: true });
}

export function afterRender() {
  if (!mock || mock.finished) return;
  if (!document.querySelector(".js-sheet-timer")) {
    clearInterval(mock.timer);
    return;
  }
  if (!mock.paused && !mock.timer) mock.timer = setInterval(paintMock, 250);
  paintMock();
}

export function handleAction(action, el) {
  if (action === "redo-missed") {
    redo = true;
    requestRender({ resetScroll: true });
    return true;
  }
  if (action === "show-all-problems") {
    redo = false;
    requestRender({ resetScroll: true });
    return true;
  }
  if (action === "reset-sheet") {
    const classId = el.dataset.class;
    const sheetId = el.dataset.sheet;
    localStorage.removeItem(marksKey(classId, sheetId));
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(`final-exam-study:scratch:${classId}:${sheetId}:`)) localStorage.removeItem(key);
    }
    for (const key of [...reveal.keys()]) if (key.startsWith(`${sheetId}:`)) reveal.delete(key);
    if (mock?.sheetId === sheetId) {
      clearInterval(mock.timer);
      mock = null;
    }
    requestRender({ resetScroll: true });
    return true;
  }
  if (action === "finish-sheet") {
    finishMock();
    return true;
  }
  if (action === "reveal-hint" || action === "reveal-answer" || action === "reveal-solution" || action === "next-step" || action === "show-steps") {
    const key = `${el.dataset.sheet}:${el.dataset.n}`;
    const state = reveal.get(key) || { hint: false, answer: false, step: 0, all: false };
    focusN = Number(el.dataset.n);
    if (action === "reveal-hint") state.hint = true;
    if (action === "reveal-answer") state.answer = true;
    if (action === "reveal-solution") state.step = Math.max(1, state.step);
    if (action === "next-step") state.step += 1;
    if (action === "show-steps") state.all = true;
    reveal.set(key, state);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "mark-problem") {
    const marks = readMarks(el.dataset.class, el.dataset.sheet);
    marks[el.dataset.n] = el.dataset.mark;
    writeMarks(el.dataset.class, el.dataset.sheet, marks);
    focusN = Number(el.dataset.n);
    requestRender({ keepScroll: true });
    return true;
  }
  return false;
}

export function onUi(el) {
  if (!el.dataset.ui?.startsWith("scratch-")) return false;
  localStorage.setItem(scratchKey(el.dataset.class, el.dataset.sheet, el.dataset.ui.slice("scratch-".length)), el.value);
  return true;
}

export function onKey(event) {
  if (!location.hash.includes("/sheet/")) return false;
  const problem = document.querySelector(`[data-problem="${focusN}"]`) || document.querySelector("[data-problem]");
  if (!problem) return false;
  const map = { h: "reveal-hint", a: "reveal-answer", s: "reveal-solution", n: "next-step" };
  const action = map[event.key.toLowerCase()];
  if (!action) return false;
  const button = problem.querySelector(`[data-action="${action}"]`);
  if (!button) return false;
  event.preventDefault();
  button.click();
  return true;
}

function ensureMock(sheet) {
  if (sheet.id !== "mock-final") {
    if (mock) {
      clearInterval(mock.timer);
      mock = null;
    }
    return;
  }
  if (!mock || mock.sheetId !== sheet.id) {
    mock = {
      sheetId: sheet.id,
      remaining: 50 * 60 * 1000,
      started: performance.now(),
      paused: false,
      finished: false,
      timer: setInterval(paintMock, 250),
    };
  }
}

export function renderSheetList(classId, data) {
  const sheets = data.practiceSheets || [];
  return `
    <section>
      <h2>Practice sheets</h2>
      <p class="hint">Work a problem before you open the hint. Mark it when you check the solution.</p>
      <div class="sheet-grid">
        ${sheets
          .map((sheet) => {
            const marks = readMarks(classId, sheet.id);
            const counts = tally(marks, sheet.problems || []);
            return `
            <a class="sheet-card" href="#/class/${encodeURIComponent(classId)}/sheet/${encodeURIComponent(sheet.id)}">
              <p class="eyebrow">${esc(sheet.topic)}</p>
              <h3>${esc(sheet.title)}</h3>
              <p>${sheet.problems.length} problems</p>
              <p class="tally"><span>✓ ${counts.solid}</span><span>~ ${counts.shaky}</span><span>✗ ${counts.missed}</span></p>
            </a>`;
          })
          .join("")}
      </div>
    </section>
  `;
}

function problemView(classId, sheet, problem, locked) {
  const key = `${sheet.id}:${problem.n}`;
  const state = reveal.get(key) || { hint: false, answer: false, step: 0, all: false };
  const marks = readMarks(classId, sheet.id);
  const mark = marks[problem.n] || "";
  const scratch = localStorage.getItem(scratchKey(classId, sheet.id, problem.n)) || "";
  const steps = problem.solution || [];
  const visibleSteps = state.all ? steps.length : Math.min(state.step, steps.length);
  return `
    <article class="problem" id="problem-${problem.n}" data-problem="${problem.n}">
      <header class="problem-head">
        <h3>Problem ${problem.n}</h3>
        ${problem.source ? `<p class="source-tag">${esc(problem.source)}</p>` : ""}
      </header>
      <p class="math prompt">${esc(problem.prompt)}</p>
      <label class="field">Scratch
        <textarea data-ui="scratch-${problem.n}" data-class="${esc(classId)}" data-sheet="${esc(sheet.id)}" rows="3">${esc(scratch)}</textarea>
      </label>
      ${
        locked
          ? `<p class="hint">Hints and solutions stay hidden until you finish the mock.</p>`
          : `<div class="row-actions">
              <button type="button" class="btn" data-action="reveal-hint" data-sheet="${esc(sheet.id)}" data-n="${problem.n}">Hint</button>
              <button type="button" class="btn" data-action="reveal-answer" data-sheet="${esc(sheet.id)}" data-n="${problem.n}">Answer</button>
              <button type="button" class="btn" data-action="reveal-solution" data-sheet="${esc(sheet.id)}" data-n="${problem.n}">Full solution</button>
            </div>
            ${state.hint ? `<p class="reveal"><strong>Hint.</strong> <span class="math">${esc(problem.hint)}</span></p>` : ""}
            ${state.answer ? `<p class="reveal"><strong>Answer.</strong> <span class="math">${esc(problem.answer)}</span></p>` : ""}
            ${
              visibleSteps
                ? `<ol class="solution math">${steps
                    .slice(0, visibleSteps)
                    .map((step) => `<li>${esc(step)}</li>`)
                    .join("")}</ol>
                   <div class="row-actions">
                     ${visibleSteps < steps.length ? `<button type="button" class="btn" data-action="next-step" data-sheet="${esc(sheet.id)}" data-n="${problem.n}">Next step</button>` : ""}
                     <button type="button" class="btn" data-action="show-steps" data-sheet="${esc(sheet.id)}" data-n="${problem.n}">Show all</button>
                   </div>`
                : ""
            }`
      }
      <div class="mark-row" role="group" aria-label="Self mark for problem ${problem.n}">
        ${["solid", "shaky", "missed"]
          .map((value) => {
            const glyph = value === "solid" ? "✓ Solid" : value === "shaky" ? "~ Shaky" : "✗ Missed";
            return `<button type="button" class="btn ${mark === value ? "primary" : ""}" data-action="mark-problem" data-class="${esc(classId)}" data-sheet="${esc(sheet.id)}" data-n="${problem.n}" data-mark="${value}" aria-pressed="${mark === value}">${glyph}</button>`;
          })
          .join("")}
      </div>
    </article>
  `;
}

export function renderSheet(classId, data, sheetId) {
  const sheet = (data.practiceSheets || []).find((item) => item.id === sheetId);
  if (!sheet) return `<p>That sheet isn’t in this course.</p>`;
  ensureMock(sheet);
  const locked = sheet.id === "mock-final" && !mock?.finished;
  const marks = readMarks(classId, sheet.id);
  let problems = sheet.problems || [];
  if (redo) problems = problems.filter((problem) => marks[problem.n] === "missed");
  const counts = tally(marks, sheet.problems || []);
  if (focusN == null && problems[0]) focusN = problems[0].n;
  return `
    <section class="worksheet">
      <p class="eyebrow">${esc(sheet.topic)}</p>
      <h2>${esc(sheet.title)}</h2>
      <p>${esc(sheet.instructions)}</p>
      ${
        sheet.id === "mock-final"
          ? `<div class="timer-row">
              <p>Time left <strong class="js-sheet-timer">${mock?.finished ? "Done" : "50:00"}</strong></p>
              ${mock?.finished ? "" : `<button type="button" class="btn primary" data-action="finish-sheet">Finish</button>`}
            </div>`
          : ""
      }
      <div class="row-actions">
        <button type="button" class="btn" data-action="redo-missed">Redo my ✗ problems</button>
        <button type="button" class="btn" data-action="show-all-problems">All problems</button>
        <button type="button" class="btn" data-action="reset-sheet" data-class="${esc(classId)}" data-sheet="${esc(sheet.id)}">Reset sheet</button>
      </div>
      ${
        problems.length
          ? problems.map((problem) => problemView(classId, sheet, problem, locked)).join("")
          : `<p class="hint">No missed problems on this sheet.</p>`
      }
      ${
        sheet.id === "mock-final" && mock?.finished
          ? `<section class="panel">
              <h3>Score summary</h3>
              <p>✓ ${counts.solid} solid · ~ ${counts.shaky} shaky · ✗ ${counts.missed} missed · ${sheet.problems.length - counts.solid - counts.shaky - counts.missed} unmarked</p>
            </section>`
          : ""
      }
      <p class="hint">Keys: H hint, A answer, S solution, N next step.</p>
    </section>
  `;
}
