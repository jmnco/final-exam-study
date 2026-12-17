import "@fontsource/source-sans-3/400.css";
import studyMath from "./fonts/study-math.woff2?url";
import studyExtra from "./fonts/study-extra.woff2?url";
import "@fontsource/source-serif-4/600.css";
import "@fontsource/source-serif-4/700.css";
import "@fontsource/source-sans-3/600.css";
import "@fontsource/source-sans-3/700.css";
import "./styles.css";
import { afterQuizRender, handleAction as quizAction, isActivePlay, onField as quizField, onKey as quizKey, practiceTopic, renderPassageStart, renderPlayer, renderQuiz, playingPassage } from "./quiz.js";
import { handleAction as cardAction, onKey as cardKey, onUi as cardUi, renderCards } from "./cards.js";
import { consumeToastHold, dismissToast, editor, handleAction as editAction, importFile, onUi, renderEdit, takeFocus } from "./edit.js";
import { esc, isAccent, isPlaceholder, sectionFlags } from "./logic.js";
import { renderOverview, renderPassages, renderTips } from "./pages.js";
import { courseModules, renderCourseOverview, renderCrumbs, renderHome, renderSidebar, renderStudyNotes } from "./course.js";
import { afterRender as afterSession, handleAction as sessionAction, renderSession } from "./session.js";
import { afterRender as afterSheets, handleAction as sheetAction, onKey as sheetKey, onUi as sheetUi, renderSheet, renderSheetList } from "./sheets.js";
import { handleAction as formulaAction, renderFormulas } from "./formulas.js";
import { afterRender as afterCalc, handleAction as calcAction, onUi as calcUi, renderCalculator } from "./calculator.js";
import { afterRender as afterGame, gameCoversPage, handleAction as gameAction, onKey as gameKey, renderGame } from "./game.js";
import { setRenderer, requestRender } from "./bus.js";
import { store } from "./store.js";

let routeNow = { name: "overview", classId: null };
let seenHash = "";

function parseRoute(hash) {
  const parts = (hash || "").replace(/^#/, "").split("/").filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  if (!parts.length) return { name: "home" };
  if (parts[0] === "edit") return { name: "edit", classId: parts[1] || null };
  if (parts[0] === "class" && parts[1]) {
    const classId = parts[1];
    if (parts[2] === "passage") {
      const passageIndex = Number(parts[3]);
      return { name: "passage", classId, passageIndex: Number.isInteger(passageIndex) ? passageIndex : 0 };
    }
    if (parts[2] === "sheet") return { name: "sheet", classId, sheetId: parts[3] || "" };
    if (parts[2] === "calc") return { name: "calc", classId, setId: parts[3] || "" };
    const name = parts[2] || "overview";
    if (["overview", "quiz", "cards", "passages", "tips", "sheets", "formulas", "calculator", "session", "game"].includes(name)) {
      return { name, classId };
    }
    return { name: "overview", classId };
  }
  return { name: "home" };
}

function routeToHash(route) {
  if (route.name === "home") return "#/";
  if (route.name === "edit") return route.classId ? `#/edit/${encodeURIComponent(route.classId)}` : "#/edit";
  if (!route.classId) return "#/";
  const id = encodeURIComponent(route.classId);
  if (route.name === "overview") return `#/class/${id}`;
  if (route.name === "passage") return `#/class/${id}/passage/${route.passageIndex || 0}`;
  if (route.name === "sheet") return `#/class/${id}/sheet/${encodeURIComponent(route.sheetId || "")}`;
  if (route.name === "calc") return `#/class/${id}/calc/${encodeURIComponent(route.setId || "")}`;
  return `#/class/${id}/${route.name}`;
}

function normalize(route) {
  if (route.name === "home") return route;
  const ids = store.working.index.classes.map((entry) => entry.id);
  if (route.name === "edit") {
    const classId = route.classId && ids.includes(route.classId) ? route.classId : ids[0] || null;
    return { name: "edit", classId };
  }
  const classId = route.classId && ids.includes(route.classId) ? route.classId : null;
  if (!classId) return { name: "home" };
  return { ...route, classId };
}

function titleFor(route) {
  const name = route.classId ? store.classEntry(route.classId)?.name : "";
  const labels = {
    overview: "Overview",
    quiz: "Quiz",
    cards: "Flashcards",
    passages: "Passages",
    passage: "Passage",
    tips: "Tips",
    sheets: "Practice sheets",
    formulas: store.classData(route.classId)?.mode === "math" ? "Formulas" : "Quick reference",
    calculator: "Calculator",
    session: "Study session",
    game: "Quiz Game",
    edit: "Edit",
  };
  if (route.name === "home") return "Final Exam Study · Fall 2026";
  if (!name) return "Final Exam Study";
  return `${labels[route.name] || "Study"} · ${name}`;
}

function icon(theme) {
  if (theme === "dark") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8"></path></svg>';
  }
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14.5A6.5 6.5 0 0 1 9 5.1 7 7 0 1 0 15.5 14.5z"></path></svg>';
}

function hexToRgb(hex) {
  const h = hex.slice(1);
  return [0, 2, 4].map((index) => Number.parseInt(h.slice(index, index + 2), 16));
}

function mixHex(base, other, weight) {
  const a = hexToRgb(base);
  const b = hexToRgb(other);
  const mixed = a.map((channel, index) => Math.round(channel * weight + b[index] * (1 - weight)));
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function applyClassAccent(entry) {
  const root = document.documentElement;
  const accent = isAccent(entry?.accent) ? entry.accent.toLowerCase() : "";
  if (!accent) {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-ink");
    root.style.removeProperty("--accent-soft");
    return;
  }
  const dark = root.dataset.theme === "dark";
  if (dark) {
    root.style.setProperty("--accent", mixHex(accent, "#ffffff", 0.55));
    root.style.setProperty("--accent-ink", "#14110e");
    root.style.setProperty("--accent-soft", mixHex(accent, "#1c1f19", 0.4));
  } else {
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--accent-ink", "#fffdf8");
    root.style.setProperty("--accent-soft", mixHex(accent, "#fffdf8", 0.16));
  }
}

function tabLabel(entry) {
  return String(entry.short || "").trim() || entry.name;
}

function topbar(route) {
  const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const entries = store.working.index.classes;
  const currentId = route.classId || entries[0]?.id;
  const editHref = currentId ? `#/edit/${encodeURIComponent(currentId)}` : "#/edit";
  const homeHref = "#/";
  return `
    <header class="topbar">
      <div class="wrap topbar-row">
        <a class="brand" href="${homeHref}">
          <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 8.5c3-1.6 6.2-1.2 10 1.2 3.8-2.4 7-2.8 10-1.2V24c-3-1.6-6.2-1.2-10 1.2C12.2 22.8 9 22.4 6 24V8.5z"></path><path d="M16 9.7v14.2"></path></svg>
          <span>Final Exam Study <span class="brand-term">· Fall 2026</span></span>
        </a>
        <div class="top-actions">
          <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}">${icon(theme)}</button>
          <a class="btn ${route.name === "edit" ? "primary" : ""}" href="${editHref}">Edit</a>
        </div>
      </div>
      ${
        entries.length
          ? `<div class="wrap tab-scroller"><nav class="class-tabs" aria-label="Classes">${entries
              .map((entry) => {
                const href = route.name === "edit" ? `#/edit/${encodeURIComponent(entry.id)}` : `#/class/${encodeURIComponent(entry.id)}`;
                const current = entry.id === route.classId;
                const accent = isAccent(entry.accent) ? entry.accent.toLowerCase() : "";
                const dot = accent ? `<span class="tab-dot" ${current ? "" : `style="background:${accent}"`}></span>` : "";
                return `<a class="class-tab" href="${href}" title="${esc(entry.name)}" ${current ? 'aria-current="page"' : ""}>${dot}${esc(tabLabel(entry))}</a>`;
              })
              .join("")}</nav></div>`
          : ""
      }
    </header>
  `;
}

function modeNav(route, data) {
  if (!data || !route.classId || route.name === "edit" || isPlaceholder(data)) return "";
  const flags = sectionFlags(data);
  const id = encodeURIComponent(route.classId);
  const items = [{ name: "overview", label: "Overview", href: `#/class/${id}` }];
  if (flags.quiz) items.push({ name: "quiz", label: "Quiz", href: `#/class/${id}/quiz` });
  if (flags.cards) items.push({ name: "cards", label: "Flashcards", href: `#/class/${id}/cards` });
  if (flags.passages) items.push({ name: "passages", label: "Passages", href: `#/class/${id}/passages` });
  if (flags.tips) items.push({ name: "tips", label: "Tips", href: `#/class/${id}/tips` });
  const current = route.name === "passage" ? "passages" : route.name;
  return `<nav class="mode-nav" aria-label="Study modes">${items
    .map((item) => `<a href="${item.href}" ${item.name === current ? 'aria-current="page"' : ""}>${item.label}</a>`)
    .join("")}</nav>`;
}

function banner(route) {
  if (!store.isDirty() || isActivePlay(route)) return "";
  return `
    <div class="banner">
      <p>Edits are saved in this browser. They are not on the live site until you publish or export them.</p>
      <button type="button" class="btn" data-action="reset-all">Reset to published version</button>
    </div>
  `;
}

function moduleBody(route, data) {
  const flags = sectionFlags(data);
  if (route.name === "quiz" && flags.quiz) return renderQuiz(route.classId, data);
  if (route.name === "cards" && flags.cards) return renderCards(route.classId, data);
  if (route.name === "passages" && flags.passages) return renderPassages(route.classId, data);
  if (route.name === "passage" && flags.passages) {
    if (playingPassage(route.classId, route.passageIndex)) return renderPlayer();
    const passage = data.passages?.[route.passageIndex];
    if (!passage || !String(passage.text || "").trim()) {
      return `<p>That passage isn’t here. <a href="#/class/${esc(route.classId)}/passages">Back to passages</a></p>`;
    }
    return `<div class="passage-play">${renderPassageStart(route.classId, passage, route.passageIndex)}</div>`;
  }
  if (route.name === "tips" && flags.tips) return renderTips(data);
  if (route.name === "sheets" && data.practiceSheets?.length) return renderSheetList(route.classId, data);
  if (route.name === "sheet") return renderSheet(route.classId, data, route.sheetId);
  if (route.name === "formulas" && data.formulas?.length) return renderFormulas(data);
  if ((route.name === "calculator" || route.name === "calc") && data.calculator) return renderCalculator(route.classId, data);
  if (route.name === "session") return renderSession(route.classId);
  if (route.name === "game" && data.quizGame) return renderGame(route.classId);
  if (route.name === "overview") return renderCourseOverview(route.classId, data);
  return renderOverview(route.classId, data);
}

function body(route) {
  if (route.name === "home") return renderHome(store.working.index.classes, store.working.classes);
  if (route.name === "edit") return renderEdit(route.classId);
  if (!route.classId) {
    return `<section class="empty"><h1>No classes yet</h1><p><a class="btn primary" href="#/edit">Add a class</a></p></section>`;
  }
  const data = store.classData(route.classId);
  const entry = store.classEntry(route.classId);
  if (!data || !entry) return `<p>That class is missing.</p>`;
  if (!courseModules(data).length && route.name !== "overview") return renderOverview(route.classId, data);
  if (!courseModules(data).length) return renderOverview(route.classId, data);
  return `
    ${renderCrumbs(entry, data, route)}
    <div class="course-layout">
      ${renderSidebar(route.classId, data, route)}
      <div class="course-main">
        ${moduleBody(route, data)}
        ${route.name === "session" ? "" : renderStudyNotes(data)}
      </div>
    </div>
  `;
}

function toastHtml() {
  if (!editor.toast) return "";
  return `<div class="toast ${editor.toast.error ? "is-bad" : ""}" role="status"><p>${esc(editor.toast.text)}</p><button type="button" class="btn" data-action="dismiss-toast">Dismiss</button></div>`;
}

function captureFocus() {
  const el = document.activeElement;
  if (!el?.dataset) return null;
  const key = el.dataset.bind ? `b:${el.dataset.bind}` : el.dataset.ui ? `u:${el.dataset.ui}` : null;
  if (!key) return null;
  return { key, start: el.selectionStart, end: el.selectionEnd };
}

function restoreFocus(saved) {
  if (!saved) return;
  const id = saved.key.slice(2);
  const selector = saved.key.startsWith("b:") ? `[data-bind="${CSS.escape(id)}"]` : `[data-ui="${CSS.escape(id)}"]`;
  const el = document.querySelector(selector);
  if (!el) return;
  el.focus({ preventScroll: true });
  if (typeof saved.start === "number" && el.setSelectionRange) {
    try {
      el.setSelectionRange(saved.start, saved.end);
    } catch {
      /* number inputs */
    }
  }
}

function captureScrolls() {
  return [...document.querySelectorAll("[data-scroll]")].map((node) => ({
    id: node.dataset.scroll,
    top: node.scrollTop,
    left: node.scrollLeft,
  }));
}

function restoreScrolls(saved) {
  for (const item of saved) {
    const node = document.querySelector(`[data-scroll="${CSS.escape(item.id)}"]`);
    if (!node) continue;
    node.scrollTop = item.top;
    node.scrollLeft = item.left;
  }
}

function render(options = {}) {
  if (!store.ready) return;
  const focus = captureFocus();
  const scrolls = captureScrolls();
  const y = options.resetScroll ? 0 : window.scrollY;
  const route = normalize(parseRoute(location.hash));
  const canonical = routeToHash(route);
  if ((location.hash || "#/") !== canonical) history.replaceState(null, "", canonical);
  const hold = consumeToastHold();
  const routeChanged = Boolean(seenHash && seenHash !== canonical);
  if (routeChanged && !hold) editor.toast = null;
  seenHash = canonical;
  routeNow = route;
  applyClassAccent(route.classId ? store.classEntry(route.classId) : null);
  document.title = titleFor(route);
  const playing = isActivePlay(route) || (route.name === "game" && gameCoversPage());
  const app = document.getElementById("app");
  let shell = app.querySelector(":scope > .app-shell");
  if (!shell) {
    app.innerHTML = `<div class="app-shell"></div>`;
    shell = app.querySelector(".app-shell");
  }
  const top = shell.querySelector(":scope > .topbar");
  if (top) top.remove();
  shell.insertAdjacentHTML("afterbegin", topbar(route));
  let main = shell.querySelector("#main");
  if (!main) {
    shell.insertAdjacentHTML("beforeend", `<main class="wrap page" id="main"></main>`);
    main = shell.querySelector("#main");
  }
  main.innerHTML = `${banner(route)}${body(route)}`;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if ((routeChanged || options.enter) && !reduce) {
    main.classList.remove("is-enter");
    void main.offsetWidth;
    main.classList.add("is-enter");
  }
  const foot = shell.querySelector(":scope > .footer");
  if (playing) foot?.remove();
  else if (!foot) {
    shell.insertAdjacentHTML(
      "beforeend",
      `<footer class="wrap footer"><p>Scores, card marks, and edits stay in this browser until you publish.</p></footer>`,
    );
  }
  shell.querySelector(":scope > .toast")?.remove();
  if (editor.toast) shell.insertAdjacentHTML("beforeend", toastHtml());
  window.scrollTo(0, y);
  restoreScrolls(scrolls);
  const pending = takeFocus();
  if (focus) restoreFocus(focus);
  else if (pending) {
    document.querySelector(`[data-bind="${CSS.escape(pending)}"]`)?.focus({ preventScroll: true });
  }
  afterQuizRender(route);
  afterSheets();
  afterCalc();
  afterSession();
  afterGame();
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("final-exam-study:theme", next);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next === "dark" ? "#131511" : "#f7f5f0");
  requestRender({ keepScroll: true });
}

function isTyping(target) {
  if (!target?.tagName) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function onClick(event) {
  const control = event.target.closest?.("[data-action]");
  if (!control || !store.ready) return;
  if (control.matches("input, select, textarea")) return;
  const action = control.dataset.action;
  if (action === "toggle-theme") {
    toggleTheme();
    return;
  }
  if (action === "dismiss-toast") {
    dismissToast();
    requestRender({ keepScroll: true });
    return;
  }
  if (action === "practice-topic") {
    const classId = control.dataset.class;
    practiceTopic(classId, store.classData(classId), control.dataset.topic);
    location.hash = `#/class/${encodeURIComponent(classId)}/quiz`;
    return;
  }
  if (gameAction(action, control)) return;
  if (sessionAction(action, control)) return;
  if (quizAction(action, control)) return;
  if (cardAction(action, control)) return;
  if (sheetAction(action, control)) return;
  if (formulaAction(action, control)) return;
  if (calcAction(action, control)) return;
  editAction(action, control);
}

function onInput(event) {
  const el = event.target;
  if (!store.ready || !el?.dataset) return;
  if (el.matches("input[type=checkbox], input[type=radio], input[type=file], select")) return;
  if (el.dataset.ui === "seconds") {
    quizField(el);
    return;
  }
  if (sheetUi(el) || calcUi(el) || cardUi(el)) return;
  if (el.dataset.bind) {
    store.apply(routeNow.classId, el.dataset.bind, el.value);
    requestRender({ keepScroll: true });
    return;
  }
  if (el.dataset.ui) onUi(el);
}

function onChange(event) {
  const el = event.target;
  if (!store.ready || !el) return;
  if (el.matches('input[type="file"]')) {
    const file = el.files?.[0];
    el.value = "";
    if (file) importFile(file, el.closest("[data-drop]")?.dataset.class || routeNow.classId);
    return;
  }
  if (!el.matches("input[type=checkbox], input[type=radio], select")) return;
  if (el.dataset.action) {
    if (gameAction(el.dataset.action, el)) return;
    if (cardAction(el.dataset.action, el)) return;
    if (calcAction(el.dataset.action, el)) return;
    if (editAction(el.dataset.action, el)) return;
    return;
  }
  if (el.dataset.bind) {
    const value = el.type === "checkbox" ? el.checked : el.type === "radio" ? Number(el.value) : el.value;
    store.apply(routeNow.classId, el.dataset.bind, value);
    requestRender({ keepScroll: true });
  }
}

function onKey(event) {
  if (!store.ready || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
  if (gameKey(event)) return;
  if (quizKey(event)) return;
  if (sheetKey(event)) return;
  cardKey(event);
}

function onDragOver(event) {
  if (event.target.closest?.("[data-drop]")) event.preventDefault();
}

function onDrop(event) {
  const zone = event.target.closest?.("[data-drop]");
  if (!zone || !store.ready) return;
  event.preventDefault();
  const file = event.dataTransfer?.files?.[0];
  if (file) importFile(file, zone.dataset.class || routeNow.classId);
}

function showFatal(error) {
  document.getElementById("app").innerHTML = `
    <main class="wrap page" id="main">
      <h1>Couldn’t load the study files</h1>
      <p>${esc(error.message || "Unknown error")}</p>
    </main>
  `;
}

function preloadFont(href) {
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "font";
  link.type = "font/woff2";
  link.crossOrigin = "anonymous";
  link.href = href;
  document.head.appendChild(link);
}
preloadFont(studyMath);
preloadFont(studyExtra);

setRenderer(render);
document.addEventListener("click", onClick);
document.addEventListener("input", onInput);
document.addEventListener("change", onChange);
document.addEventListener("keydown", onKey);
document.addEventListener("dragover", onDragOver);
document.addEventListener("drop", onDrop);
window.addEventListener("hashchange", () => requestRender({ resetScroll: true }));

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
}

store.init().then(() => render({ resetScroll: true })).catch(showFatal);
