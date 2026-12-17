import { esc, isPlaceholder, sectionFlags } from "./logic.js";
import { loadProgress } from "./progress.js";
import { renderSessionStart } from "./session.js";

export function courseModules(data) {
  if (!data || isPlaceholder(data)) return [];
  const flags = sectionFlags(data);
  const math = data.mode === "math";
  const modules = [];
  const add = (id, label) => modules.push({ id, label });
  if (math) {
    if (data.practiceSheets?.length) add("sheets", "Practice Sheets");
    if (data.calculator?.sets?.length) add("calculator", "Calculator Section");
    if (flags.quiz) add("quiz", "Quiz");
    if (data.formulas?.length) add("formulas", "Formulas");
    if (flags.cards) add("cards", "Flashcards");
  } else {
    if (flags.quiz) add("quiz", "Quiz");
    if (data.quizGame) add("game", "Quiz Game");
    if (data.practiceSheets?.length) add("sheets", "Practice Sheets");
    if (data.formulas?.length) add("formulas", "Quick reference");
    if (flags.cards) add("cards", "Flashcards");
    if (flags.passages) add("passages", "Passages");
    if (flags.tips) add("tips", "Tips");
  }
  if (!modules.length) return [];
  return [{ id: "overview", label: "Overview" }, ...modules, { id: "session", label: "Study session" }];
}

export function defaultModule(data) {
  return courseModules(data)[0]?.id || "overview";
}

function counts(data) {
  const questions = (data.topics || []).reduce(
    (sum, topic) => sum + (topic.questions || []).filter((question) => question?.q).length,
    0,
  );
  return {
    questions,
    cards: (data.flashcards || []).length,
    sheets: (data.practiceSheets || []).length,
    formulas: (data.formulas || []).reduce((sum, group) => sum + (group.items || []).length, 0),
    tips: (data.tips || []).filter((tip) => String(tip || "").trim()).length,
  };
}

export function courseMeta(data) {
  const parts = ["Final review"];
  const tally = counts(data);
  if (tally.questions) parts.push(`${tally.questions} questions`);
  if (tally.sheets) parts.push(`${tally.sheets} practice sheet${tally.sheets === 1 ? "" : "s"}`);
  if (!tally.questions && !tally.sheets) parts.push("Open slot");
  return parts.join(" · ");
}

export function renderHome(entries, classes) {
  return `
    <header class="course-head">
      <p class="eyebrow">Fall 2026</p>
      <h1>Course list</h1>
      <p class="lede">Pick a course. Scores and worksheet marks stay in this browser.</p>
    </header>
    <ul class="syllabus">
      ${entries
        .map((entry) => {
          const data = classes[entry.id];
          const accent = /^#[0-9a-f]{6}$/i.test(entry.accent || "") ? entry.accent : "#5b616b";
          return `
          <li>
            <a class="syllabus-card" href="#/class/${encodeURIComponent(entry.id)}" style="border-left-color:${accent}">
              <h2>${esc(data?.class || entry.name)}</h2>
              <p>${esc(courseMeta(data || {}))}</p>
            </a>
          </li>`;
        })
        .join("")}
    </ul>
  `;
}

function moduleHref(classId, id) {
  const base = `#/class/${encodeURIComponent(classId)}`;
  if (id === "overview") return base;
  if (id === "sheets") return `${base}/sheets`;
  if (id === "calculator") return `${base}/calculator`;
  if (id === "formulas") return `${base}/formulas`;
  return `${base}/${id}`;
}

function activeModule(route) {
  if (route.name === "sheet") return "sheets";
  if (route.name === "calc") return "calculator";
  if (route.name === "passage") return "passages";
  return route.name;
}

const SHORT_MODULE = {
  overview: "Overview",
  quiz: "Quiz",
  sheets: "Sheets",
  calculator: "Calc",
  formulas: "Reference",
  cards: "Cards",
  passages: "Passages",
  tips: "Tips",
  session: "Session",
  game: "Game",
};

export function renderSidebar(classId, data, route) {
  const modules = courseModules(data);
  const current = activeModule(route);
  return `
    <nav class="sidebar" aria-label="Course modules">
      <ol class="module-list">
        ${modules
          .map((module, index) => {
            const on = module.id === current;
            const short = SHORT_MODULE[module.id] || module.label;
            return `
            <li>
              <a class="module-link" href="${moduleHref(classId, module.id)}" ${on ? 'aria-current="page"' : ""}>
                <span class="module-index">${index + 1}</span>
                <span class="module-full">${esc(module.label)}</span>
                <span class="module-short">${esc(short)}</span>
              </a>
            </li>`;
          })
          .join("")}
      </ol>
    </nav>
  `;
}

export function renderCrumbs(entry, data, route) {
  const name = data?.class || entry?.name || "Course";
  const modules = courseModules(data);
  const current = activeModule(route);
  const module = modules.find((item) => item.id === current);
  const crumbs = [`<a href="#/">Home</a>`, `<a href="#/class/${encodeURIComponent(entry.id)}">${esc(name)}</a>`];
  if (module) crumbs.push(`<a href="${moduleHref(entry.id, module.id)}">${esc(module.label)}</a>`);
  if (route.name === "sheet") {
    const sheet = (data.practiceSheets || []).find((item) => item.id === route.sheetId);
    crumbs.push(`<span>${esc(sheet?.title || "Sheet")}</span>`);
  }
  if (route.name === "calc") {
    const set = (data.calculator?.sets || []).find((item) => item.id === route.setId);
    crumbs.push(`<span>${esc(set?.name || "Mock")}</span>`);
  }
  return `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.join('<span aria-hidden="true">›</span>')}</nav>`;
}

function shortAbout(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const head = clean.split(/\s+\(/)[0].split(/(?<=\.)\s+/)[0];
  if (head.length <= 160) return head;
  const cut = head.slice(0, 150);
  const space = cut.lastIndexOf(" ");
  return cut.slice(0, space > 80 ? space : 150);
}

function progressLine(classId) {
  const topics = Object.values(loadProgress(classId).topics || {});
  const seen = topics.reduce((sum, topic) => sum + (topic.seen || 0), 0);
  const correct = topics.reduce((sum, topic) => sum + (topic.correct || 0), 0);
  if (!seen) return "No quiz answers yet.";
  return `${correct} of ${seen} quiz answers correct so far.`;
}

function cramSheets(data) {
  const sheets = Array.isArray(data?.cram) ? data.cram : data?.cram?.file ? [data.cram] : [];
  return sheets.filter((sheet) => sheet?.file && Number.isInteger(sheet.pages) && sheet.pages > 0);
}

function cramRow(data) {
  return cramSheets(data)
    .map((sheet) => {
      const href = `${import.meta.env.BASE_URL}assets/cram/${encodeURIComponent(sheet.file)}`;
      const pages = `${sheet.pages} page${sheet.pages === 1 ? "" : "s"}`;
      const title = sheet.title || "Cram sheet (PDF)";
      return `
    <li class="cram-row">
      <a class="line-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer">
        <span>${esc(title)}</span>
        <span class="chip-count">${esc(pages)}</span>
      </a>
      <a class="btn" href="${esc(href)}" download="${esc(sheet.file)}">Download</a>
    </li>`;
    })
    .join("");
}

function pathSteps(data) {
  const flags = sectionFlags(data);
  const steps = [];
  if (flags.cards) steps.push("Recall five flashcards.");
  if (flags.quiz) steps.push(data.mode === "math" ? "Quiz the exam-heavy topic you miss most, with the timer off." : "Quiz the study-guide topic you miss most, with the timer off.");
  if (data.practiceSheets?.length) steps.push("Work one practice sheet and mark each problem.");
  else if (flags.passages) steps.push("Read one passage and answer with the text still on screen.");
  if (data.formulas?.length) steps.push(data.mode === "math" ? "Check the formula sheet before you stop." : "Review the quick reference before you stop.");
  return steps;
}

export function renderCourseOverview(classId, data) {
  const tally = counts(data);
  const modules = courseModules(data).filter((module) => module.id !== "overview" && module.id !== "session");
  const notes = {
    quiz: tally.questions ? `${tally.questions} questions` : "",
    cards: tally.cards ? `${tally.cards} cards` : "",
    sheets: tally.sheets ? `${tally.sheets} sheets` : "",
    formulas: tally.formulas ? (data.mode === "math" ? `${tally.formulas} formulas` : `${data.formulas.length} groups`) : "",
    calculator: "Five-question mocks",
    passages: "Passage on screen",
    tips: tally.tips ? `${tally.tips} notes` : "",
    game: "Final exam set",
  };
  const steps = pathSteps(data);
  return `
    <header class="course-head">
      <h1>${esc(data.class || "Course")}</h1>
      ${shortAbout(data.about) ? `<p class="lede">${esc(shortAbout(data.about))}</p>` : ""}
    </header>
    <section>
      <h2>In this course</h2>
      <ul class="line-list">
        ${cramRow(data)}
        ${modules
          .map(
            (module) => `
          <li>
            <a class="line-btn" href="${moduleHref(classId, module.id)}">
              <span>${esc(module.label)}</span>
              <span class="chip-count">${esc(notes[module.id] || "")}</span>
            </a>
          </li>`,
          )
          .join("")}
      </ul>
    </section>
    ${
      steps.length
        ? `<section>
            <h2>Suggested path</h2>
            <ol class="path">${steps.map((step) => `<li>${esc(step)}</li>`).join("")}</ol>
          </section>`
        : ""
    }
    <p class="hint">${esc(progressLine(classId))}</p>
    ${renderSessionStart(classId)}
  `;
}

export function renderStudyNotes(data) {
  const tips = (data.tips || []).map((tip) => String(tip).trim()).filter(Boolean);
  if (!tips.length || data.mode !== "math") return "";
  return `
    <details class="notes">
      <summary>Study notes</summary>
      <ol class="tips">${tips.map((tip) => `<li>${esc(tip)}</li>`).join("")}</ol>
    </details>
  `;
}
