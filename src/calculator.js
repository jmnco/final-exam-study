import { requestRender } from "./bus.js";
import { esc, gradeNumeric, setWorkUntimed, workUntimed } from "./logic.js";
import { store } from "./store.js";

const bestKey = (classId, setId) => `final-exam-study:calc:${classId}:${setId}`;

let run = null;

function readBest(classId, setId) {
  try {
    return JSON.parse(localStorage.getItem(bestKey(classId, setId)) || "null");
  } catch {
    return null;
  }
}

function writeBest(classId, setId, correct, total) {
  const previous = readBest(classId, setId);
  if (!previous || correct > previous.correct || (correct === previous.correct && total >= previous.total)) {
    localStorage.setItem(bestKey(classId, setId), JSON.stringify({ correct, total }));
  }
}

function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function paint() {
  if (!run || run.untimed || run.phase === "end" || run.paused) return;
  const node = document.querySelector(".js-calc-timer");
  if (!node) return;
  const left = Math.max(0, run.remaining - (performance.now() - run.started));
  node.textContent = clock(left);
  if (left <= 0) finish(true);
}

function current() {
  return run?.items[run.index];
}

function judge(question) {
  const draft = String(run.draft || "").trim();
  if (Array.isArray(question.accept) && draft) return gradeNumeric(draft, question.accept);
  if (run.choice != null) return run.choice === question.answerIndex;
  return false;
}

function recordCurrent() {
  const question = current();
  if (!question || run.recorded) return;
  run.results.push({
    question,
    draft: run.draft,
    choice: run.choice,
    correct: judge(question),
  });
  run.recorded = true;
}

function finish(timedOut) {
  if (!run || run.phase === "end") return;
  if (run.phase === "play") recordCurrent();
  clearInterval(run.timer);
  run.phase = "end";
  run.timedOut = Boolean(timedOut);
  const correct = run.results.filter((result) => result.correct).length;
  writeBest(run.classId, run.setId, correct, run.results.length);
  requestRender({ resetScroll: true });
}

export function afterRender() {
  if (!run || run.untimed || run.phase !== "play") return;
  if (!document.querySelector(".js-calc-timer")) {
    clearInterval(run.timer);
    return;
  }
  if (!run.paused && !run.timer) run.timer = setInterval(paint, 250);
  paint();
}

function start(classId, set, questions) {
  clearInterval(run?.timer);
  run = {
    classId,
    setId: set.id,
    title: set.name,
    items: questions,
    index: 0,
    phase: "play",
    draft: "",
    choice: null,
    recorded: false,
    results: [],
    checkEach: false,
    remaining: Math.max(1, questions.length) * 3 * 60 * 1000,
    started: performance.now(),
    paused: false,
    untimed: workUntimed(),
    timer: null,
  };
  if (!run.untimed) run.timer = setInterval(paint, 250);
  requestRender({ resetScroll: true });
}

export function handleAction(action, el) {
  if (action === "set-work-untimed") {
    setWorkUntimed(el.checked);
    if (run) {
      run.untimed = el.checked;
      clearInterval(run.timer);
      run.timer = null;
      if (!run.untimed && run.phase === "play" && !run.paused) {
        run.started = performance.now();
        run.timer = setInterval(paint, 250);
      }
    }
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "start-mock") {
    const data = store.classData(el.dataset.class);
    const set = data?.calculator?.sets?.find((item) => item.id === el.dataset.set);
    if (!set) return true;
    start(el.dataset.class, set, set.questions);
    return true;
  }
  if (!run) return false;
  if (action === "calc-pause") {
    if (run.untimed) {
      run.paused = !run.paused;
      requestRender({ keepScroll: true });
      return true;
    }
    if (run.paused) {
      run.paused = false;
      run.started = performance.now();
      run.timer = setInterval(paint, 250);
    } else {
      run.remaining = Math.max(0, run.remaining - (performance.now() - run.started));
      run.paused = true;
      clearInterval(run.timer);
      run.timer = null;
    }
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "calc-choice") {
    run.choice = Number(el.dataset.choice);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "calc-check-each") {
    run.checkEach = el.checked;
    return true;
  }
  if (action === "calc-submit") {
    if (run.phase !== "play") return true;
    recordCurrent();
    if (run.checkEach) {
      run.phase = "feedback";
      clearInterval(run.timer);
      run.timer = null;
      run.remaining = Math.max(0, run.remaining - (performance.now() - run.started));
      requestRender({ keepScroll: true });
      return true;
    }
    if (run.index + 1 >= run.items.length) finish(false);
    else {
      run.index += 1;
      run.draft = "";
      run.choice = null;
      run.recorded = false;
      requestRender({ keepScroll: true });
    }
    return true;
  }
  if (action === "calc-next") {
    if (run.index + 1 >= run.items.length) finish(false);
    else {
      run.index += 1;
      run.phase = "play";
      run.draft = "";
      run.choice = null;
      run.recorded = false;
      run.started = performance.now();
      run.timer = setInterval(paint, 250);
      requestRender({ keepScroll: true });
    }
    return true;
  }
  if (action === "retry-calc") {
    const missed = run.results.filter((result) => !result.correct).map((result) => result.question);
    if (!missed.length) return true;
    start(run.classId, { id: run.setId, name: run.title }, missed);
    return true;
  }
  if (action === "exit-calc") {
    clearInterval(run.timer);
    run = null;
    location.hash = `#/class/${encodeURIComponent(el.dataset.class)}/calculator`;
    return true;
  }
  return false;
}

export function onUi(el) {
  if (el.dataset.ui !== "calc-input" || !run) return false;
  run.draft = el.value;
  return true;
}

export function renderCalculatorHome(classId, data) {
  const calc = data.calculator;
  return `
    <section>
      <h2>Calculator section</h2>
      <p>${esc(calc.intro || "")}</p>
      <details class="routine">
        <summary>Routine</summary>
        <ol>${(calc.method || []).map((step) => `<li>${esc(step)}</li>`).join("")}</ol>
      </details>
      <label class="check"><input type="checkbox" data-action="set-work-untimed" ${workUntimed() ? "checked" : ""} /> Untimed</label>
      <ul class="line-list">
        ${(calc.sets || [])
          .map((set, index) => {
            const best = readBest(classId, set.id);
            return `
            <li>
              <button type="button" class="line-btn" data-action="start-mock" data-class="${esc(classId)}" data-set="${esc(set.id)}">
                <span>${esc(set.name)}</span>
                <span class="chip-count">${set.questions.length} questions${best ? ` · Best ${best.correct}/${best.total}` : ""}</span>
              </button>
            </li>`;
          })
          .join("")}
      </ul>
    </section>
  `;
}

function feedbackBlock(result) {
  const question = result.question;
  return `
    <div class="result-banner ${result.correct ? "is-good" : "is-bad"}">
      <p class="result-title">${result.correct ? "Correct" : "Not quite"}</p>
      <p><strong>Answer.</strong> <span class="math">${esc(question.answer)}</span></p>
      <ol class="solution math">${(question.steps || []).map((step) => `<li>${esc(step)}</li>`).join("")}</ol>
      <p class="ti84"><span>TI-84</span> ${esc(question.calcTip || "")}</p>
    </div>
  `;
}

export function renderCalculator(classId, data) {
  if (run && run.classId === classId) return renderMock(data);
  return renderCalculatorHome(classId, data);
}

export function renderMock(data) {
  if (!run) return renderCalculatorHome("", data);
  const calc = data.calculator;
  if (run.phase === "end") {
    const correct = run.results.filter((result) => result.correct).length;
    const total = run.results.length;
    const missed = run.results.filter((result) => !result.correct);
    return `
      <section>
        <p class="eyebrow">${esc(run.title)}</p>
        <h2>${correct}/${total}</h2>
        <p class="${correct === total ? "target met" : "target"}">${correct === total ? "100% target met" : "100% target"}</p>
        ${missed
          .map(
            (result) => `
          <article class="review-card">
            <h3 class="math">${esc(result.question.q)}</h3>
            ${feedbackBlock(result)}
          </article>`,
          )
          .join("")}
        <div class="row-actions">
          ${missed.length ? `<button type="button" class="btn primary" data-action="retry-calc">Retry missed</button>` : ""}
          <button type="button" class="btn" data-action="exit-calc" data-class="${esc(run.classId)}">All mocks</button>
        </div>
      </section>
    `;
  }
  const question = current();
  const showChoices = Array.isArray(question.choices) && question.choices.length === 4;
  return `
    <section>
      <p class="eyebrow">${esc(run.title)}</p>
      <details class="routine">
        <summary>Routine</summary>
        <ol>${(calc?.method || []).map((step) => `<li>${esc(step)}</li>`).join("")}</ol>
      </details>
      <div class="timer-row">
        ${run.untimed ? `<p>Untimed</p>` : `<p>Time left <strong class="js-calc-timer">${clock(run.remaining)}</strong></p>`}
        <button type="button" class="btn" data-action="calc-pause">${run.paused ? "Resume" : "Pause"}</button>
        <label class="check"><input type="checkbox" data-action="set-work-untimed" ${run.untimed ? "checked" : ""} /> Untimed</label>
        <label class="check"><input type="checkbox" data-action="calc-check-each" ${run.checkEach ? "checked" : ""} /> Check as I go</label>
      </div>
      <p class="dots" aria-label="Question progress">
        ${run.items
          .map((item, index) => `<span class="${index === run.index ? "is-on" : ""}">${index + 1}</span>`)
          .join("")}
      </p>
      ${question.source ? `<p class="source-tag">${esc(question.source)}</p>` : ""}
      <h2 class="prompt math">${esc(question.q)}</h2>
      ${
        Array.isArray(question.accept)
          ? `<label class="field">Numeric answer
              <input data-ui="calc-input" inputmode="decimal" value="${esc(run.draft)}" autocomplete="off" />
            </label>
            <p class="hint">Use at least 3 decimal places, unless the value is an exact integer.</p>`
          : ""
      }
      ${
        showChoices
          ? `<div class="tiles" role="group" aria-label="Choices">${question.choices
              .map(
                (choice, index) => `
              <button type="button" class="tile tile-${index} ${run.choice === index ? "is-correct" : ""}" data-action="calc-choice" data-choice="${index}">
                <span class="tile-key">${index + 1}</span>
                <span class="tile-text math">${esc(choice)}</span>
              </button>`,
              )
              .join("")}</div>`
          : ""
      }
      ${run.phase === "feedback" ? feedbackBlock(run.results.at(-1)) : ""}
      <button type="button" class="btn primary" data-action="${run.phase === "feedback" ? "calc-next" : "calc-submit"}">${run.phase === "feedback" ? "Next" : "Submit"}</button>
    </section>
  `;
}
