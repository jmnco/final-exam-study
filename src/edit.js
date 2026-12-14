import { requestRender } from "./bus.js";
import {
  checkToken,
  clearToken,
  hasToken,
  publishContent,
  readToken,
  writeToken,
} from "./github.js";
import {
  answerIndex,
  cardErrors,
  choiceText,
  esc,
  incompleteCount,
  isValidCard,
  isValidQuestion,
  passageQuestionCount,
  publishBlockers,
  questionErrors,
} from "./logic.js";
import { go } from "./nav.js";
import { renderAnswerPreview } from "./quiz.js";
import {
  bundleFromWorking,
  parseImport,
  store,
  workingFromBundle,
  workingFromSnapshot,
} from "./store.js";

export const editor = {
  section: "topics",
  topic: 0,
  question: 0,
  card: 0,
  passage: 0,
  passageQuestion: 0,
  filter: "",
  cardDeck: "All",
  previewFlip: false,
  tokenDraft: "",
  showToken: false,
  commitMessage: "Update study content from Edit mode",
  publishing: false,
  status: "",
  statusError: false,
  statusUrl: "",
  toast: null,
  focusBind: null,
};

export function takeFocus() {
  const value = editor.focusBind;
  editor.focusBind = null;
  return value;
}

export function dismissToast() {
  editor.toast = null;
}

function clampIndex(index, length) {
  if (length <= 0) return 0;
  return Math.min(Math.max(0, index), length - 1);
}

let keepToast = false;

export function consumeToastHold() {
  const value = keepToast;
  keepToast = false;
  return value;
}

export function onUi(el) {
  if (el.dataset.ui === "filter-questions") editor.filter = el.value;
  else if (el.dataset.ui === "token") editor.tokenDraft = el.value;
  else if (el.dataset.ui === "commit-message") editor.commitMessage = el.value;
  else return false;
  requestRender({ keepScroll: true });
  return true;
}

function toast(text, error = false) {
  editor.toast = { text, error };
  keepToast = true;
}

function friendlyGitHubError(error) {
  const message = String(error?.message || error);
  if (message.startsWith("401")) {
    return "GitHub rejected that token. Use a fine-grained token for jmnco/final-exam-study with Contents set to Read and write.";
  }
  if (message.startsWith("403")) {
    return `${message} If main is protected, export JSON and commit it on github.com instead.`;
  }
  if (message.startsWith("404")) {
    return "GitHub could not find jmnco/final-exam-study with this token. The token has to be allowed to see this repository.";
  }
  return message;
}

function tokenInUse() {
  const draft = editor.tokenDraft.trim();
  if (draft) {
    writeToken(draft);
    editor.tokenDraft = "";
    return draft;
  }
  return readToken();
}

async function publish() {
  if (editor.publishing) return;
  const blockers = publishBlockers(store.working);
  if (blockers.length) {
    editor.status = blockers.join(" ");
    editor.statusError = true;
    editor.statusUrl = "";
    requestRender({ keepScroll: true });
    return;
  }
  const token = tokenInUse();
  if (!token) {
    editor.status = "Paste a personal access token first.";
    editor.statusError = true;
    editor.statusUrl = "";
    requestRender({ keepScroll: true });
    return;
  }
  const incomplete = incompleteCount(store.working);
  const extra = incomplete
    ? ` ${incomplete} incomplete item${incomplete === 1 ? "" : "s"} will be saved but stay hidden in quizzes and flashcards until they are finished.`
    : "";
  if (!confirm(`Commit the class files to main on jmnco/final-exam-study?${extra}`)) return;
  editor.publishing = true;
  editor.status = "Publishing…";
  editor.statusError = false;
  editor.statusUrl = "";
  requestRender({ keepScroll: true });
  try {
    const result = await publishContent({
      token,
      working: store.working,
      message: editor.commitMessage,
    });
    editor.status = `Published ${result.sha.slice(0, 7)}. GitHub Pages rebuilds from that commit. Give it a minute.`;
    editor.statusUrl = result.url || "";
    editor.statusError = false;
  } catch (error) {
    editor.status = friendlyGitHubError(error);
    editor.statusError = true;
    editor.statusUrl = "";
  } finally {
    editor.publishing = false;
    requestRender({ keepScroll: true });
  }
}

async function check() {
  const token = tokenInUse();
  if (!token) {
    editor.status = "Paste a token first.";
    editor.statusError = true;
    requestRender({ keepScroll: true });
    return;
  }
  editor.status = "Checking token…";
  editor.statusError = false;
  editor.statusUrl = "";
  requestRender({ keepScroll: true });
  try {
    const info = await checkToken(token);
    editor.status = info.push
      ? `Token can see ${info.name}, and this token is allowed to push.`
      : `Token can see ${info.name}. If publish fails, set Contents to Read and write.`;
    editor.statusError = false;
  } catch (error) {
    editor.status = friendlyGitHubError(error);
    editor.statusError = true;
  }
  requestRender({ keepScroll: true });
}

function download(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function importFile(file, classId) {
  try {
    const text = await file.text();
    const { kind, data } = parseImport(text);
    if (kind === "class") {
      if (!classId || !store.classEntry(classId)) throw new Error("Add a class first, then import into it.");
      const name = data.class || "Untitled class";
      const current = store.classEntry(classId)?.name || "this class";
      if (!confirm(`Replace ${current} with “${name}” from this file?`)) return;
      store.replaceClass(classId, data);
      toast(`Imported ${name} into this class.`);
      requestRender({ keepScroll: true });
      return;
    }
    if (!confirm("Replace every class with this backup?")) return;
    const next = kind === "bundle" ? workingFromBundle(data) : workingFromSnapshot(data);
    const id = store.replaceAll(next);
    toast("Imported the full backup.");
    go(id ? `#/edit/${id}` : "#/edit");
  } catch (error) {
    toast(error.message || "Could not read that JSON file.", true);
    requestRender({ keepScroll: true });
  }
}

export function handleAction(action, el) {
  const classId = editor.currentId;
  const data = classId ? store.classData(classId) : null;
  if (action === "add-class") {
    const id = store.addClass();
    editor.section = "topics";
    go(`#/edit/${id}`);
    return true;
  }
  if (action === "delete-class") {
    const id = el.dataset.id || classId;
    const name = store.classEntry(id)?.name || "this class";
    if (!confirm(`Delete ${name} from this browser? Publish afterward if you also want it gone from GitHub.`)) return true;
    store.deleteClass(id);
    const next = store.working.index.classes[0]?.id || null;
    go(next ? `#/edit/${next}` : "#/edit");
    return true;
  }
  if (action === "move-class") {
    store.moveClass(el.dataset.id, Number(el.dataset.dir));
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "edit-section") {
    editor.section = el.dataset.section || "topics";
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "reset-all") {
    if (!confirm("Reset every class to the files currently on the live site? Edits saved only in this browser will be dropped. A publish from the last minute may not be live yet. This does not delete commits.")) return true;
    store.resetAll().catch((error) => {
      toast(error.message, true);
      requestRender({ keepScroll: true });
    });
    return true;
  }
  if (!data) return false;
  if (action === "open-topic") {
    editor.topic = Number(el.dataset.index);
    editor.section = "topics";
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "add-topic") {
    editor.topic = store.addTopic(classId);
    editor.question = 0;
    editor.focusBind = `topic.${editor.topic}.name`;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "delete-topic") {
    const topic = data.topics[editor.topic];
    if (!confirm(`Delete topic “${topic?.name || "this topic"}” and its questions?`)) return true;
    store.deleteTopic(classId, editor.topic);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "move-topic") {
    const next = store.moveTopic(classId, editor.topic, Number(el.dataset.dir));
    if (next >= 0) editor.topic = next;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "open-question") {
    editor.question = Number(el.dataset.index);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "add-question") {
    editor.question = store.addQuestion(classId, editor.topic);
    editor.focusBind = `topic.${editor.topic}.question.${editor.question}.q`;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "delete-question") {
    const question = data.topics[editor.topic]?.questions?.[editor.question];
    const preview = (question?.q || "this question").slice(0, 80);
    if (!confirm(`Delete “${preview}”?`)) return true;
    store.deleteQuestion(classId, editor.topic, editor.question);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "move-question") {
    const next = store.moveQuestion(classId, editor.topic, editor.question, Number(el.dataset.dir));
    if (next >= 0) editor.question = next;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "open-card") {
    editor.card = Number(el.dataset.index);
    editor.section = "cards";
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "add-card") {
    editor.card = store.addCard(classId);
    editor.focusBind = `card.${editor.card}.term`;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "delete-card") {
    const card = data.flashcards[editor.card];
    if (!confirm(`Delete flashcard “${card?.term || "this card"}”?`)) return true;
    store.deleteCard(classId, editor.card);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "move-card") {
    const next = store.moveCard(classId, editor.card, Number(el.dataset.dir));
    if (next >= 0) editor.card = next;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "editor-deck") {
    editor.cardDeck = el.value || "All";
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "open-passage") {
    editor.passage = Number(el.dataset.index);
    editor.section = "passages";
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "add-passage") {
    editor.passage = store.addPassage(classId);
    editor.focusBind = `passage.${editor.passage}.title`;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "delete-passage") {
    const passage = data.passages[editor.passage];
    if (!confirm(`Delete passage “${passage?.title || "this passage"}”?`)) return true;
    store.deletePassage(classId, editor.passage);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "move-passage") {
    const next = store.movePassage(classId, editor.passage, Number(el.dataset.dir));
    if (next >= 0) editor.passage = next;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "open-passage-question") {
    editor.passageQuestion = Number(el.dataset.index);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "add-passage-question") {
    editor.passageQuestion = store.addPassageQuestion(classId, editor.passage);
    editor.focusBind = `passage.${editor.passage}.question.${editor.passageQuestion}.q`;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "delete-passage-question") {
    if (!confirm("Delete this passage question?")) return true;
    store.deletePassageQuestion(classId, editor.passage, editor.passageQuestion);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "move-passage-question") {
    const next = store.movePassageQuestion(classId, editor.passage, editor.passageQuestion, Number(el.dataset.dir));
    if (next >= 0) editor.passageQuestion = next;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "add-tip") {
    const index = store.addTip(classId);
    editor.focusBind = `tip.${index}`;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "delete-tip") {
    store.deleteTip(classId, Number(el.dataset.index));
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "move-tip") {
    store.moveTip(classId, Number(el.dataset.index), Number(el.dataset.dir));
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "preview-flip") {
    editor.previewFlip = !editor.previewFlip;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "export-class") {
    download(store.classEntry(classId)?.file || "class.json", data);
    return true;
  }
  if (action === "export-all") {
    download("final-exam-study-backup.json", bundleFromWorking(store.working));
    return true;
  }
  if (action === "reset-class") {
    const name = store.classEntry(classId)?.name || "this class";
    if (!confirm(`Reset ${name} to the files currently on the live site? Edits to this class saved only in this browser will be dropped. A publish from the last minute may not be live yet. This does not delete commits.`)) return true;
    store.resetClass(classId).catch((error) => {
      toast(error.message, true);
      requestRender({ keepScroll: true });
    });
    return true;
  }
  if (action === "save-token") {
    const draft = editor.tokenDraft.trim();
    if (!draft) {
      editor.status = "Paste a token before saving it.";
      editor.statusError = true;
      requestRender({ keepScroll: true });
      return true;
    }
    writeToken(draft);
    editor.tokenDraft = "";
    editor.status = "Token saved in this browser only.";
    editor.statusError = false;
    editor.statusUrl = "";
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "clear-token") {
    clearToken();
    editor.tokenDraft = "";
    editor.status = "Token removed from this browser.";
    editor.statusError = false;
    editor.statusUrl = "";
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "toggle-token") {
    editor.showToken = !editor.showToken;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "check-token") {
    check();
    return true;
  }
  if (action === "apply-ext") {
    const key = el.dataset.key;
    const area = document.querySelector(`[data-ui="ext-${key}"]`);
    const text = area?.value?.trim() || "";
    try {
      if (!text) delete data[key];
      else data[key] = JSON.parse(text);
      editor.extError = "";
      store.touch();
    } catch (error) {
      editor.extError = error.message;
    }
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "publish") {
    publish();
    return true;
  }
  return false;
}

function questionFields(prefix, question) {
  const errors = questionErrors(question);
  const group = prefix.replaceAll(".", "-");
  const answer = answerIndex(question);
  return `
    <div class="question-form">
      <label class="field">Question
        <textarea data-bind="${prefix}.q" rows="3">${esc(question?.q || "")}</textarea>
      </label>
      ${[0, 1, 2, 3]
        .map(
          (index) => `
        <div class="choice-edit">
          <label class="mark-correct">
            <input type="radio" name="correct-${group}" data-bind="${prefix}.answer" value="${index}" ${answer === index ? "checked" : ""} />
            Correct
          </label>
          <label class="field">Choice ${index + 1}
            <textarea data-bind="${prefix}.choice.${index}" rows="2">${esc(choiceText(question, index))}</textarea>
          </label>
        </div>`,
        )
        .join("")}
      <label class="field">Explanation
        <textarea data-bind="${prefix}.explanation" rows="3">${esc(question?.explanation || "")}</textarea>
      </label>
      ${errors.length ? `<ul class="errors">${errors.map((error) => `<li>${esc(error)}</li>`).join("")}</ul>` : `<p class="ok-note">This question will show up in the quiz.</p>`}
      <h3 class="preview-label">Live preview</h3>
      ${renderAnswerPreview(question || { choices: ["", "", "", ""], answer: 0 })}
    </div>
  `;
}

function moveButtons(action) {
  return `
    <button type="button" class="btn" data-action="${action}" data-dir="-1">Move up</button>
    <button type="button" class="btn" data-action="${action}" data-dir="1">Move down</button>
  `;
}

function topicsSection(data) {
  const topics = data.topics || [];
  editor.topic = clampIndex(editor.topic, topics.length);
  const topic = topics[editor.topic];
  const questions = topic?.questions || [];
  editor.question = clampIndex(editor.question, questions.length);
  const filter = editor.filter.trim().toLowerCase();
  const listed = questions
    .map((question, index) => ({ question, index }))
    .filter(({ question }) => !filter || String(question.q || "").toLowerCase().includes(filter));
  return `
    <div class="split">
      <div class="picker-col" data-scroll="topic-list">
        ${topics
          .map((item, index) => {
            const ready = (item.questions || []).filter(isValidQuestion).length;
            const total = item.questions?.length || 0;
            return `<button type="button" class="list-btn ${index === editor.topic ? "is-on" : ""}" data-action="open-topic" data-index="${index}">
              <span>${esc(item.name || "Untitled topic")}</span>
              <span class="chip-count">${ready}/${total}</span>
            </button>`;
          })
          .join("")}
        <button type="button" class="btn" data-action="add-topic">Add topic</button>
      </div>
      <div>
        ${
          topic
            ? `
          <div class="row-actions">
            ${moveButtons("move-topic")}
            <button type="button" class="btn danger" data-action="delete-topic">Delete topic</button>
          </div>
          <label class="field">Topic name
            <input data-bind="topic.${editor.topic}.name" value="${esc(topic.name || "")}" />
          </label>
          <label class="check">
            <input type="checkbox" data-bind="topic.${editor.topic}.priority" ${topic.priority ? "checked" : ""} />
            On the study guide
          </label>
          <p class="hint">Score id <code>${esc(topic.id)}</code> stays put when you rename the topic, so saved results still match.</p>
          <div class="subhead">
            <h3>Questions</h3>
            <button type="button" class="btn" data-action="add-question">Add question</button>
          </div>
          <label class="field">Filter
            <input type="search" data-ui="filter-questions" value="${esc(editor.filter)}" placeholder="Search this topic" />
          </label>
          <div class="q-list" data-scroll="question-list">
            ${
              listed.length
                ? listed
                    .map(({ question, index }) => {
                      const ready = isValidQuestion(question);
                      return `<button type="button" class="list-btn ${index === editor.question ? "is-on" : ""}" data-action="open-question" data-index="${index}">
                        <span>${esc((question.q || "Empty question").slice(0, 90))}</span>
                        <span class="chip-count">${ready ? "Ready" : "Draft"}</span>
                      </button>`;
                    })
                    .join("")
                : `<p class="hint">No questions${filter ? " match that filter" : " yet"}.</p>`
            }
          </div>
          ${
            questions.length
              ? `${questionFields(`topic.${editor.topic}.question.${editor.question}`, questions[editor.question])}
                 <div class="row-actions">${moveButtons("move-question")}<button type="button" class="btn danger" data-action="delete-question">Delete question</button></div>`
              : ""
          }`
            : `<p>Add a topic to start writing questions.</p>`
        }
      </div>
    </div>
  `;
}

function cardsSection(data) {
  const cards = data.flashcards || [];
  const decks = [];
  for (const card of cards) if (card?.deck && !decks.includes(card.deck)) decks.push(card.deck);
  if (editor.cardDeck !== "All" && !decks.includes(editor.cardDeck)) editor.cardDeck = "All";
  const listed = cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => editor.cardDeck === "All" || card.deck === editor.cardDeck);
  const open = listed.find((item) => item.index === editor.card) || listed[0];
  if (open) editor.card = open.index;
  editor.card = clampIndex(editor.card, cards.length);
  const card = cards[editor.card];
  const errors = card ? cardErrors(card) : [];
  return `
    <div class="split">
      <div class="picker-col" data-scroll="card-list">
        <label class="field">Deck
          <select data-action="editor-deck" aria-label="Filter flashcards by deck">
            <option value="All" ${editor.cardDeck === "All" ? "selected" : ""}>All decks</option>
            ${decks.map((deck) => `<option value="${esc(deck)}" ${editor.cardDeck === deck ? "selected" : ""}>${esc(deck)}</option>`).join("")}
          </select>
        </label>
        ${listed
          .map(
            ({ card: item, index }) => `
          <button type="button" class="list-btn ${index === editor.card ? "is-on" : ""}" data-action="open-card" data-index="${index}">
            <span>${esc(item.term || "New card")}</span>
            <span class="chip-count">${isValidCard(item) ? "Ready" : "Draft"}</span>
          </button>`,
          )
          .join("")}
        <button type="button" class="btn" data-action="add-card">Add flashcard</button>
      </div>
      <div>
        ${
          card
            ? `
          <div class="row-actions">
            ${moveButtons("move-card")}
            <button type="button" class="btn danger" data-action="delete-card">Delete card</button>
          </div>
          <label class="field">Deck
            <input data-bind="card.${editor.card}.deck" value="${esc(card.deck || "")}" />
          </label>
          <label class="field">Term
            <input data-bind="card.${editor.card}.term" value="${esc(card.term || "")}" />
          </label>
          <label class="field">Definition
            <textarea data-bind="card.${editor.card}.definition" rows="4">${esc(card.definition || "")}</textarea>
          </label>
          <label class="field">Example <span class="hint">optional</span>
            <textarea data-bind="card.${editor.card}.example" rows="3">${esc(card.example || "")}</textarea>
          </label>
          ${errors.length ? `<ul class="errors">${errors.map((error) => `<li>${esc(error)}</li>`).join("")}</ul>` : `<p class="ok-note">This card will show up in Flashcards.</p>`}
          <h3 class="preview-label">Live preview</h3>
          <div class="mini-card">
            <p class="eyebrow">${esc(card.deck || "Deck")}</p>
            ${
              editor.previewFlip
                ? `<p class="card-def">${esc(card.definition || "Definition")}</p>${card.example?.trim() ? `<p class="card-example">${esc(card.example)}</p>` : ""}`
                : `<p class="card-term">${esc(card.term || "Term")}</p>`
            }
            <button type="button" class="btn" data-action="preview-flip">${editor.previewFlip ? "Show front" : "Show back"}</button>
          </div>`
            : `<p>Add a flashcard to start a deck.</p>`
        }
      </div>
    </div>
  `;
}

function passagesSection(data) {
  const passages = data.passages || [];
  editor.passage = clampIndex(editor.passage, passages.length);
  const passage = passages[editor.passage];
  const questions = passage?.questions || [];
  editor.passageQuestion = clampIndex(editor.passageQuestion, questions.length);
  const types = ["poem", "prose", "other"];
  if (passage?.type && !types.includes(passage.type)) types.unshift(passage.type);
  return `
    <div class="split">
      <div class="picker-col" data-scroll="passage-list">
        ${passages
          .map((item, index) => {
            const ready = passageQuestionCount(item);
            return `<button type="button" class="list-btn ${index === editor.passage ? "is-on" : ""}" data-action="open-passage" data-index="${index}">
              <span>${esc(item.title || "Untitled passage")}</span>
              <span class="chip-count">${ready}</span>
            </button>`;
          })
          .join("")}
        <button type="button" class="btn" data-action="add-passage">Add passage</button>
      </div>
      <div>
        ${
          passage
            ? `
          <div class="row-actions">
            ${moveButtons("move-passage")}
            <button type="button" class="btn danger" data-action="delete-passage">Delete passage</button>
          </div>
          <label class="field">Title
            <input data-bind="passage.${editor.passage}.title" value="${esc(passage.title || "")}" />
          </label>
          <label class="field">Type
            <select data-bind="passage.${editor.passage}.type">
              ${types.map((type) => `<option value="${esc(type)}" ${passage.type === type ? "selected" : ""}>${esc(type)}</option>`).join("")}
            </select>
          </label>
          <label class="field">Note <span class="hint">optional</span>
            <input data-bind="passage.${editor.passage}.note" value="${esc(passage.note || "")}" />
          </label>
          <label class="field">Passage text
            <textarea data-bind="passage.${editor.passage}.text" rows="12">${esc(passage.text || "")}</textarea>
          </label>
          <h3 class="preview-label">Live preview</h3>
          <div class="passage-text preview-passage">${esc(passage.text || "")}</div>
          <div class="subhead">
            <h3>Questions</h3>
            <button type="button" class="btn" data-action="add-passage-question">Add question</button>
          </div>
          <div class="q-list" data-scroll="passage-questions">
            ${questions
              .map(
                (question, index) => `
              <button type="button" class="list-btn ${index === editor.passageQuestion ? "is-on" : ""}" data-action="open-passage-question" data-index="${index}">
                <span>${esc((question.q || "Empty question").slice(0, 90))}</span>
                <span class="chip-count">${isValidQuestion(question) ? "Ready" : "Draft"}</span>
              </button>`,
              )
              .join("")}
          </div>
          ${
            questions.length
              ? `${questionFields(`passage.${editor.passage}.question.${editor.passageQuestion}`, questions[editor.passageQuestion])}
                 <div class="row-actions">${moveButtons("move-passage-question")}<button type="button" class="btn danger" data-action="delete-passage-question">Delete question</button></div>`
              : `<p class="hint">A passage with no questions can still be read. Add questions when you want a quiz beside it.</p>`
          }`
            : `<p>Add a passage to practice close reading.</p>`
        }
      </div>
    </div>
  `;
}

function tipsSection(data) {
  const tips = data.tips || [];
  return `
    <div class="subhead">
      <h3>Tips</h3>
      <button type="button" class="btn" data-action="add-tip">Add tip</button>
    </div>
    ${
      tips.length
        ? tips
            .map(
              (tip, index) => `
          <div class="tip-edit">
            <label class="field">Tip ${index + 1}
              <textarea data-bind="tip.${index}" rows="3">${esc(tip || "")}</textarea>
            </label>
            <div class="row-actions">
              <button type="button" class="btn" data-action="move-tip" data-index="${index}" data-dir="-1">Move up</button>
              <button type="button" class="btn" data-action="move-tip" data-index="${index}" data-dir="1">Move down</button>
              <button type="button" class="btn danger" data-action="delete-tip" data-index="${index}">Delete</button>
            </div>
          </div>`,
            )
            .join("")
        : `<p>No tips yet. Short reminders show on the Test tips tab.</p>`
    }
  `;
}

function extensionsSection(data) {
  const blocks = [
    ["practiceSheets", "Practice sheets"],
    ["calculator", "Calculator"],
    ["formulas", "Formulas"],
  ];
  return `
    <section>
      <h2>Sheets, calculator, and formulas</h2>
      <p class="hint">These are stored as JSON. Edit the text, then apply. An empty box removes that block.</p>
      ${editor.extError ? `<p class="status is-bad" role="alert">${esc(editor.extError)}</p>` : ""}
      ${blocks
        .map(([key, label]) => {
          const value = data[key];
          const text = value == null ? "" : JSON.stringify(value, null, 2);
          return `
          <label class="field">${label}
            <textarea data-ui="ext-${key}" rows="12" spellcheck="false">${esc(text)}</textarea>
          </label>
          <button type="button" class="btn" data-action="apply-ext" data-key="${key}">Apply ${esc(label)}</button>`;
        })
        .join("")}
    </section>
  `;
}

function publishSection(entry) {
  const paths = ["data/index.json", ...(store.working?.index.classes || []).map((item) => `data/classes/${item.file}`)];
  const incomplete = store.working ? incompleteCount(store.working) : 0;
  return `
    <div class="publish-grid">
      <section class="panel">
        <h3>Backup</h3>
        <p>Export is the fallback if you don’t want to use a token. Import accepts one class file, or a backup of every class.</p>
        <div class="row-actions">
          <button type="button" class="btn" data-action="export-class">Download this class</button>
          <button type="button" class="btn" data-action="export-all">Download all classes</button>
          <label class="btn" for="import-file">Import JSON</label>
        </div>
        <div class="dropzone" data-drop="class" data-class="${esc(entry.id)}">
          <p>Drop a JSON file here to import it.</p>
        </div>
        <div class="row-actions">
          <button type="button" class="btn" data-action="reset-class">Reset this class</button>
          <button type="button" class="btn" data-action="reset-all">Reset to published version</button>
        </div>
        <p class="hint">Reset reloads the files currently deployed. It drops edits saved only in this browser. It does not delete a commit you already published. Wait for the Pages action if you want reset to include a publish from the last minute.</p>
      </section>
      <section class="panel">
        <h3>Publish to GitHub</h3>
        <p>This commits the JSON files to <strong>main</strong> on jmnco/final-exam-study. The Pages workflow then redeploys the site.</p>
        <aside class="token-note">
          <p><strong>The token stays in this browser.</strong> It is saved only in localStorage, never in the study files. Publishing sends it only to api.github.com. Treat it like a password and clear it on a shared computer.</p>
          <ol>
            <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained tokens</a> and generate a new token.</li>
            <li>Resource owner: <strong>jmnco</strong>.</li>
            <li>Repository access: Only select repositories → <strong>final-exam-study</strong>.</li>
            <li>Repository permissions: <strong>Contents → Read and write</strong>. Metadata (read) is included automatically.</li>
            <li>Generate the token, paste it here, and save it in this browser.</li>
          </ol>
        </aside>
        <label class="field">Personal access token
          <input data-ui="token" type="${editor.showToken ? "text" : "password"}" autocomplete="off" spellcheck="false" value="${esc(editor.tokenDraft)}" />
        </label>
        <p class="hint">${hasToken() ? "A token is already saved in this browser." : "No token saved yet."} Fine-grained tokens usually start with github_pat_.</p>
        <div class="row-actions">
          <button type="button" class="btn" data-action="save-token">Save token in this browser</button>
          <button type="button" class="btn" data-action="toggle-token">${editor.showToken ? "Hide token" : "Show token"}</button>
          <button type="button" class="btn" data-action="clear-token">Clear token</button>
          <button type="button" class="btn" data-action="check-token">Check token</button>
        </div>
        <label class="field">Commit message
          <input data-ui="commit-message" value="${esc(editor.commitMessage)}" />
        </label>
        <p class="hint">Files in the commit: ${paths.map((path) => esc(path)).join(", ")}.</p>
        ${incomplete ? `<p class="callout">${incomplete} incomplete item${incomplete === 1 ? "" : "s"} will be stored but hidden until finished.</p>` : ""}
        <button type="button" class="btn primary" data-action="publish" ${editor.publishing ? "disabled" : ""}>${editor.publishing ? "Publishing…" : "Publish to GitHub"}</button>
        ${
          editor.status
            ? `<p class="status ${editor.statusError ? "is-bad" : ""}" role="status">${esc(editor.status)}${editor.statusUrl && !editor.statusError ? ` <a href="${esc(editor.statusUrl)}">View commit</a>` : ""}</p>`
            : ""
        }
      </section>
    </div>
  `;
}

export function renderEdit(classId) {
  editor.currentId = classId;
  const entries = store.working?.index.classes || [];
  if (!classId) {
    return `
      <section class="empty">
        <h1>No classes yet</h1>
        <p>Add a class, then fill it here or import a JSON file.</p>
        <button type="button" class="btn primary" data-action="add-class">Add a class</button>
      </section>
    `;
  }
  const entry = store.classEntry(classId);
  const data = store.classData(classId);
  if (!entry || !data) return `<p>That class is missing.</p>`;
  const sections = [
    ["topics", "Topics"],
    ["cards", "Flashcards"],
    ["passages", "Passages"],
    ["tips", "Tips"],
    ["extensions", "Sheets & formulas"],
    ["publish", "Publish"],
  ];
  return `
    <section class="editor" data-drop="class" data-class="${esc(classId)}">
      <header class="class-hero">
        <p class="eyebrow">Edit mode</p>
        <h1>Change the desk</h1>
        <p class="lede">Edits save in this browser immediately. Open the class tab to study with them. Publish when you want the live site to match.</p>
      </header>
      <div class="edit-classes" data-scroll="edit-classes">
        ${entries
          .map(
            (item) => `
          <div class="edit-class">
            <a href="#/edit/${esc(item.id)}" ${item.id === classId ? 'aria-current="page"' : ""} title="${esc(item.name)}">${esc(item.name)}</a>
            <button type="button" data-action="move-class" data-id="${esc(item.id)}" data-dir="-1" aria-label="Move ${esc(item.name)} left">←</button>
            <button type="button" data-action="move-class" data-id="${esc(item.id)}" data-dir="1" aria-label="Move ${esc(item.name)} right">→</button>
          </div>`,
          )
          .join("")}
        <button type="button" class="btn" data-action="add-class">Add class</button>
      </div>
      <input id="import-file" class="sr-only" type="file" accept="application/json,.json" />
      <div class="panel class-head">
        <label class="field">Class name
          <input data-bind="name" value="${esc(entry.name || "")}" />
        </label>
        <div class="split-fields">
          <label class="field">Tab label
            <input data-bind="short" value="${esc(entry.short || "")}" />
          </label>
          <label class="field">Accent
            <input data-bind="accent" type="color" value="${esc(/^#[0-9a-fA-F]{6}$/.test(entry.accent || "") ? entry.accent : "#0f6f6a")}" />
          </label>
        </div>
        <p class="hint">The tab uses the short label. The accent colors that class’s buttons and active tab.</p>
        <label class="field">About
          <textarea data-bind="about" rows="3">${esc(data.about || "")}</textarea>
        </label>
        <div class="row-actions">
          <a class="btn" href="#/class/${esc(classId)}">Preview class</a>
          <button type="button" class="btn danger" data-action="delete-class" data-id="${esc(classId)}">Delete class</button>
        </div>
      </div>
      <div class="mode-nav" role="tablist" aria-label="Edit sections">
        ${sections
          .map(
            ([id, label]) => `
          <button type="button" data-action="edit-section" data-section="${id}" aria-pressed="${editor.section === id}">${label}</button>`,
          )
          .join("")}
      </div>
      ${editor.section === "cards" ? cardsSection(data) : ""}
      ${editor.section === "passages" ? passagesSection(data) : ""}
      ${editor.section === "tips" ? tipsSection(data) : ""}
      ${editor.section === "extensions" ? extensionsSection(data) : ""}
      ${editor.section === "publish" ? publishSection(entry) : ""}
      ${editor.section === "topics" || !["cards", "passages", "tips", "extensions", "publish"].includes(editor.section) ? topicsSection(data) : ""}
    </section>
  `;
}
