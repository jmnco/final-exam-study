import { requestRender } from "./bus.js";
import { cancelWrite, deferWrite } from "./defer.js";
import { buildPool, esc, focusTopic, isValidCard, isValidQuestion, makeItems, splitSource, usableTopics } from "./logic.js";
import { loadProgress, recordFinishedQuiz } from "./progress.js";
import { store } from "./store.js";

const STEPS = [
  ["cards", "Recall"],
  ["quiz", "Quiz"],
  ["practice", "Practice"],
  ["review", "Review"],
  ["summary", "Summary"],
];

let run = null;
let clockId = null;

function key(classId) {
  return `final-exam-study:session:${classId}`;
}

function save() {
  if (!run) return;
  const classId = run.classId;
  deferWrite(key(classId), () => {
    if (!run || run.classId !== classId) return;
    localStorage.setItem(key(classId), JSON.stringify({ ...run, elapsed: elapsed() }));
  });
}

function commitQuiz() {
  if (!run || run.quizCommitted || !run.quizResults.length) return;
  recordFinishedQuiz(run.classId, run.quizResults);
  run.quizCommitted = true;
}

function elapsed() {
  if (!run) return 0;
  const extra = run.running && !run.paused ? performance.now() - run.mark : 0;
  return run.elapsed + extra;
}

function paint() {
  const node = document.querySelector(".js-session-clock");
  if (!node || !run) return;
  const ms = elapsed();
  const total = Math.floor(ms / 1000);
  const text = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  node.textContent = run.length === "open" ? text : `${text} of ${run.length}:00`;
}

export function afterRender() {
  clearInterval(clockId);
  if (!run || !document.querySelector(".js-session-clock")) return;
  clockId = setInterval(paint, 1000);
  paint();
}

function load(classId) {
  try {
    return JSON.parse(localStorage.getItem(key(classId)) || "null");
  } catch {
    return null;
  }
}

export function hasSession(classId) {
  const saved = load(classId);
  return Boolean(saved && saved.step && saved.step !== "summary");
}

function pickSheet(data, topic) {
  const sheets = (data.practiceSheets || []).filter((sheet) => sheet.id !== "mock-final" && sheet.problems?.length);
  if (!sheets.length) return null;
  const name = (topic?.name || "").toLowerCase();
  return sheets.find((sheet) => name && (sheet.topic || "").toLowerCase().includes(name.split(" ")[0])) || sheets[0];
}

export function startStudySession(classId, length) {
  const data = store.classData(classId);
  if (!data) return;
  const topic = focusTopic(usableTopics(data), loadProgress(classId).topics);
  const pool = topic ? buildPool(data, [topic.id]) : [];
  const questions = makeItems(pool).slice(0, 10);
  const sheet = pickSheet(data, topic);
  const passage = (data.passages || []).find((item) => String(item.text || "").trim()) || null;
  run = {
    classId,
    length,
    step: "cards",
    paused: false,
    running: true,
    elapsed: 0,
    mark: performance.now(),
    topicId: topic?.id || null,
    topicName: topic?.name || "this course",
    cards: (data.flashcards || []).filter(isValidCard).slice(0, 5),
    cardIndex: 0,
    cardShown: false,
    questions,
    quizIndex: 0,
    quizPhase: "ask",
    quizResults: [],
    sheetId: sheet?.id || null,
    problemIndex: 0,
    problemHint: false,
    problemAnswer: false,
    passageTitle: passage?.title || null,
    passageIndex: passage ? (data.passages || []).indexOf(passage) : -1,
    passageQuestion: 0,
    passageResults: [],
  };
  if (!run.cards.length) run.step = run.questions.length ? "quiz" : run.sheetId || run.passageIndex >= 0 ? "practice" : "summary";
  save();
}

function resume(classId) {
  const saved = load(classId);
  if (!saved) return false;
  run = { ...saved, running: true, paused: false, mark: performance.now() };
  return true;
}

function snapshot() {
  if (!run || run.paused) return;
  run.elapsed = elapsed();
  run.mark = performance.now();
  save();
}

export function handleAction(action, el) {
  if (action === "start-session") {
    startStudySession(el.dataset.class, el.dataset.length === "open" ? "open" : Number(el.dataset.length));
    location.hash = `#/class/${encodeURIComponent(el.dataset.class)}/session`;
    requestRender({ resetScroll: true, enter: true });
    return true;
  }
  if (action === "resume-session") {
    resume(el.dataset.class);
    location.hash = `#/class/${encodeURIComponent(el.dataset.class)}/session`;
    return true;
  }
  if (!run) return false;
  if (action === "session-pause") {
    if (run.paused) {
      run.paused = false;
      run.mark = performance.now();
    } else {
      run.elapsed = elapsed();
      run.paused = true;
    }
    save();
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "session-show-card") {
    run.cardShown = true;
    save();
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "session-next-card") {
    run.cardIndex += 1;
    run.cardShown = false;
    if (run.cardIndex >= run.cards.length) run.step = "quiz";
    save();
    requestRender({ resetScroll: true, enter: true });
    return true;
  }
  if (action === "session-answer") {
    const item = run.questions[run.quizIndex];
    if (!item || run.quizPhase !== "ask" || run.paused) return true;
    const picked = Number(el.dataset.choice);
    const correct = picked === item.dealt.answerAt;
    run.quizResults.push({
      original: item.original,
      pickedOriginal: item.dealt.choices[picked].index,
      correct,
      points: 0,
      timedOut: false,
    });
    run.quizPhase = "feedback";
    run.lastPick = picked;
    save();
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "session-next-question") {
    if (run.quizIndex + 1 >= run.questions.length) {
      commitQuiz();
      run.step = run.sheetId || run.passageIndex >= 0 ? "practice" : "review";
    } else {
      run.quizIndex += 1;
      run.quizPhase = "ask";
    }
    save();
    requestRender({ resetScroll: true, enter: true });
    return true;
  }
  if (action === "session-hint") {
    run.problemHint = true;
    save();
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "session-answer-problem") {
    run.problemAnswer = true;
    save();
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "session-next-problem") {
    const data = store.classData(run.classId);
    const sheet = (data?.practiceSheets || []).find((item) => item.id === run.sheetId);
    const last = !sheet || run.problemIndex + 1 >= Math.min(3, sheet.problems.length);
    if (last) run.step = "review";
    else {
      run.problemIndex += 1;
      run.problemHint = false;
      run.problemAnswer = false;
    }
    save();
    requestRender({ resetScroll: true, enter: true });
    return true;
  }
  if (action === "session-passage-answer") {
    const data = store.classData(run.classId);
    const passage = data?.passages?.[run.passageIndex];
    const question = (passage?.questions || []).filter(isValidQuestion)[run.passageQuestion];
    if (!question || run.passageShown) return true;
    run.passageResults.push({ correct: Number(el.dataset.choice) === question.answer, question });
    run.passageShown = true;
    save();
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "session-next-passage") {
    const data = store.classData(run.classId);
    const passage = data?.passages?.[run.passageIndex];
    const questions = (passage?.questions || []).filter(isValidQuestion);
    if (run.passageQuestion + 1 >= Math.min(3, questions.length)) run.step = "review";
    else {
      run.passageQuestion += 1;
      run.passageShown = false;
    }
    save();
    requestRender({ resetScroll: true, enter: true });
    return true;
  }
  if (action === "session-continue") {
    const order = STEPS.map((step) => step[0]);
    const next = order[order.indexOf(run.step) + 1];
    if (!next) return true;
    if (run.step === "quiz") commitQuiz();
    run.step = next === "practice" && !run.sheetId && run.passageIndex < 0 ? "review" : next;
    save();
    requestRender({ resetScroll: true, enter: true });
    return true;
  }
  if (action === "session-end") {
    cancelWrite(key(run.classId));
    localStorage.removeItem(key(run.classId));
    const classId = run.classId;
    run = null;
    location.hash = `#/class/${encodeURIComponent(classId)}`;
    return true;
  }
  return false;
}

function shell(inner) {
  const index = Math.max(0, STEPS.findIndex((step) => step[0] === run.step));
  return `
    <section class="study-session">
      <div class="session-bar">
        <ol class="step-indicator">
          ${STEPS.map((step, stepIndex) => `<li ${stepIndex === index ? 'aria-current="step"' : ""}>${esc(step[1])}</li>`).join("")}
        </ol>
        <p class="js-session-clock">${run.length === "open" ? "Open" : `${run.length}:00`}</p>
        <button type="button" class="btn" data-action="session-pause">${run.paused ? "Resume" : "Pause"}</button>
      </div>
      ${run.length !== "open" && elapsed() > run.length * 60 * 1000 ? `<p class="hint">Planned time is up. Finish this step or go back to the overview.</p>` : ""}
      ${run.paused ? `<p class="hint">Paused. Resume when you are ready.</p>` : inner}
    </section>
  `;
}

function cardsStep() {
  const card = run.cards[run.cardIndex];
  if (!card) return `<p>No flashcards in this course.</p><button type="button" class="btn primary" data-action="session-continue">Continue</button>`;
  return `
    <p class="eyebrow">Card ${run.cardIndex + 1} of ${run.cards.length}</p>
    <h2>${esc(card.term)}</h2>
    ${run.cardShown ? `<p class="math">${esc(card.definition)}</p>${card.example ? `<p class="hint">${esc(card.example)}</p>` : ""}` : `<p class="hint">Say what this means before you check it.</p>`}
    <div class="row-actions">
      ${run.cardShown ? "" : `<button type="button" class="btn" data-action="session-show-card">Show answer</button>`}
      <button type="button" class="btn primary" data-action="session-next-card">${run.cardIndex + 1 >= run.cards.length ? "Start quiz" : "Next card"}</button>
    </div>
  `;
}

function quizStep() {
  const item = run.questions[run.quizIndex];
  if (!item) return `<p>No questions for ${esc(run.topicName)}.</p><button type="button" class="btn primary" data-action="session-continue">Continue</button>`;
  const correct = run.quizResults.at(-1);
  const stem = splitSource(item.original.q);
  return `
    <p class="eyebrow">${esc(run.topicName)} · ${run.quizIndex + 1} of ${run.questions.length}</p>
    ${stem.source ? `<p class="source-tag">${esc(stem.source)}</p>` : ""}
    <h2 class="math">${esc(stem.stem)}</h2>
    <ul class="line-list">
      ${item.dealt.choices
        .map((choice, index) => {
          const locked = run.quizPhase === "feedback";
          const isCorrect = locked && index === item.dealt.answerAt;
          const picked = locked && index === run.lastPick;
          return `<li><button type="button" class="line-btn ${isCorrect ? "is-on" : ""}" data-action="session-answer" data-choice="${index}" ${locked ? "disabled" : ""}><span>${esc(choice.text)}</span>${picked && !isCorrect ? `<span>Your pick</span>` : ""}${isCorrect ? `<span>Answer</span>` : ""}</button></li>`;
        })
        .join("")}
    </ul>
    ${
      run.quizPhase === "feedback"
        ? `<p>${correct?.correct ? "Correct." : "Not quite."} ${esc(item.original.explanation || "")}</p>
           <button type="button" class="btn primary" data-action="session-next-question">Next</button>`
        : ""
    }
  `;
}

function practiceStep() {
  const data = store.classData(run.classId);
  if (run.sheetId) {
    const sheet = (data?.practiceSheets || []).find((item) => item.id === run.sheetId);
    const problem = sheet?.problems?.[run.problemIndex];
    if (!problem) return `<button type="button" class="btn primary" data-action="session-continue">Continue</button>`;
    return `
      <p class="eyebrow">${esc(sheet.title)}</p>
      <h2>Problem ${problem.n}</h2>
      <p class="math">${esc(problem.prompt)}</p>
      <div class="row-actions">
        <button type="button" class="btn" data-action="session-hint">Hint</button>
        <button type="button" class="btn" data-action="session-answer-problem">Answer</button>
      </div>
      ${run.problemHint ? `<p>${esc(problem.hint)}</p>` : ""}
      ${run.problemAnswer ? `<p><strong>Answer.</strong> ${esc(problem.answer)}</p>` : ""}
      <button type="button" class="btn primary" data-action="session-next-problem">${run.problemIndex + 1 >= Math.min(3, sheet.problems.length) ? "Review" : "Next problem"}</button>
    `;
  }
  const passage = data?.passages?.[run.passageIndex];
  const questions = (passage?.questions || []).filter(isValidQuestion);
  const question = questions[run.passageQuestion];
  if (!passage || !question) return `<button type="button" class="btn primary" data-action="session-continue">Continue</button>`;
  const shown = run.passageResults[run.passageQuestion];
  return `
    <p class="eyebrow">${esc(passage.title || "Passage")}</p>
    <div class="passage-text session-passage">${esc(passage.text || "")}</div>
    <h2 class="math">${esc(question.q)}</h2>
    <ul class="line-list">
      ${question.choices
        .map(
          (choice, index) =>
            `<li><button type="button" class="line-btn" data-action="session-passage-answer" data-choice="${index}" ${shown ? "disabled" : ""}><span>${esc(choice)}</span></button></li>`,
        )
        .join("")}
    </ul>
    ${shown ? `<p>${shown.correct ? "Correct." : "Not quite."} ${esc(question.explanation || "")}</p><button type="button" class="btn primary" data-action="session-next-passage">Next</button>` : ""}
  `;
}

function reviewStep() {
  const missed = run.quizResults.filter((result) => !result.correct);
  if (!missed.length) return `<h2>Review</h2><p>You did not miss a quiz question in this session.</p><button type="button" class="btn primary" data-action="session-continue">Summary</button>`;
  return `
    <h2>Review</h2>
    <p>${missed.length} quiz question${missed.length === 1 ? "" : "s"} to look at again.</p>
    ${missed
      .map(
        (result) => `
      <article class="problem">
        <h3 class="math">${esc(result.original.q)}</h3>
        <p><strong>Answer.</strong> ${esc(result.original.choices[result.original.answer] || "")}</p>
        <p>${esc(result.original.explanation || "")}</p>
      </article>`,
      )
      .join("")}
    <button type="button" class="btn primary" data-action="session-continue">Summary</button>
  `;
}

function summaryStep() {
  const correct = run.quizResults.filter((result) => result.correct).length;
  const total = run.quizResults.length;
  return `
    <h2>Session summary</h2>
    <p>${total ? `${correct} of ${total} on ${esc(run.topicName)}.` : `No quiz questions for ${esc(run.topicName)}.`} Next time, stay with ${esc(run.topicName)} until that score is comfortable, then add a second topic.</p>
    <div class="row-actions">
      <a class="btn primary" href="#/class/${encodeURIComponent(run.classId)}/quiz">Quiz ${esc(run.topicName)}</a>
      <button type="button" class="btn" data-action="session-end">Back to overview</button>
    </div>
  `;
}

export function renderSession(classId) {
  if (!run || run.classId !== classId) {
    if (!resume(classId)) {
      return `<p>No session is running.</p><a class="btn" href="#/class/${encodeURIComponent(classId)}">Back to overview</a>`;
    }
  }
  const body =
    run.step === "cards"
      ? cardsStep()
      : run.step === "quiz"
        ? quizStep()
        : run.step === "practice"
          ? practiceStep()
          : run.step === "review"
            ? reviewStep()
            : summaryStep();
  return shell(body);
}

export function renderSessionStart(classId) {
  const resumeReady = hasSession(classId);
  return `
    <section class="session-start">
      <h2>Study session</h2>
      <p>Five cards, then about ten questions on your weakest topic, then a short practice set and a review of what you missed.</p>
      <div class="row-actions">
        <button type="button" class="btn" data-action="start-session" data-class="${esc(classId)}" data-length="25">25 minutes</button>
        <button type="button" class="btn" data-action="start-session" data-class="${esc(classId)}" data-length="50">50 minutes</button>
        <button type="button" class="btn" data-action="start-session" data-class="${esc(classId)}" data-length="open">Open-ended</button>
        ${resumeReady ? `<button type="button" class="btn primary" data-action="resume-session" data-class="${esc(classId)}">Resume</button>` : ""}
      </div>
    </section>
  `;
}
