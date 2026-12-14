import { esc, isPlaceholder, sectionFlags } from "./logic.js";
import { loadProgress } from "./progress.js";
import { sheetSummary } from "./sheets.js";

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
    return modules;
  }
  if (flags.quiz) add("quiz", "Quiz");
  if (data.practiceSheets?.length) add("sheets", "Practice Sheets");
  if (data.formulas?.length) add("formulas", "Formulas");
  if (flags.cards) add("cards", "Flashcards");
  if (flags.passages) add("passages", "Passages");
  if (flags.tips) add("tips", "Tips");
  return modules;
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

export function renderSidebar(classId, data, route) {
  const modules = courseModules(data);
  const current = activeModule(route);
  return `
    <nav class="sidebar" aria-label="Course modules">
      <ol class="module-list">
        ${modules
          .map((module, index) => {
            const on = module.id === current;
            return `
            <li>
              <a class="module-link" href="${moduleHref(classId, module.id)}" ${on ? 'aria-current="page"' : ""}>
                <span class="module-index">${index + 1}</span>
                <span>${esc(module.label)}</span>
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

export function renderCourseHead(entry, data, route) {
  const modules = courseModules(data);
  const current = activeModule(route);
  const index = Math.max(0, modules.findIndex((item) => item.id === current));
  const label = modules[index]?.label || "Course";
  const tally = counts(data);
  const summary = sheetSummary(entry.id, data.practiceSheets || []);
  const quiz = loadProgress(entry.id);
  const practiced = Object.values(quiz.topics || {}).filter((topic) => topic.seen).length;
  return `
    <header class="course-head">
      <p class="eyebrow">Module ${index + 1} · ${esc(label)}</p>
      <h1>${esc(data.class || entry.name)}</h1>
      ${data.about ? `<p class="lede about-line">${esc(data.about)}</p>` : ""}
      <ul class="progress-chips">
        ${tally.questions ? `<li>${tally.questions} questions</li>` : ""}
        ${tally.sheets ? `<li>${summary.marked}/${summary.total} problems marked</li>` : ""}
        ${tally.cards ? `<li>${tally.cards} flashcards</li>` : ""}
        ${practiced ? `<li>${practiced} topics quizzed</li>` : ""}
      </ul>
    </header>
  `;
}

export function renderTipsRail(data) {
  const tips = (data.tips || []).map((tip) => String(tip).trim()).filter(Boolean);
  if (!tips.length || data.mode !== "math") return "";
  return `
    <aside class="rail">
      <h2>Study notes</h2>
      <ol class="tips">${tips.map((tip) => `<li>${esc(tip)}</li>`).join("")}</ol>
    </aside>
  `;
}
