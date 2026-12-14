import { requestRender } from "./bus.js";
import { cancelWrite, deferWrite } from "./defer.js";
import {
  applyClassBind,
  classIndexRow,
  detectImport,
  ensureCollections,
  moveItem,
  safeFile,
  safeId,
  uniqueId,
} from "./logic.js";

const CONTENT_KEY = "final-exam-study:content";

function asset(path) {
  const base = import.meta.env.BASE_URL || "/";
  return base + path.replace(/^\//, "");
}

const jsonCache = new Map();

async function fetchJson(path, bust) {
  if (!bust && jsonCache.has(path)) return jsonCache.get(path);
  const url = asset(path) + (bust ? `?t=${Date.now()}` : "");
  const response = await fetch(url, { cache: bust ? "no-store" : "default" });
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  const data = await response.json();
  jsonCache.set(path, data);
  return data;
}

function readLocal() {
  try {
    const raw = localStorage.getItem(CONTENT_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeLocal(working) {
  localStorage.setItem(CONTENT_KEY, JSON.stringify(working));
}

function clearLocal() {
  localStorage.removeItem(CONTENT_KEY);
}

export function sameContent(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function cloneWorking(working) {
  const copy = structuredClone(working);
  for (const data of Object.values(copy.classes)) ensureCollections(data);
  return copy;
}

function sanitize(working) {
  if (!working?.index?.classes || !working.classes) return null;
  const classes = {};
  const index = [];
  const seen = new Set();
  for (const entry of working.index.classes) {
    if (!entry?.id || seen.has(entry.id)) continue;
    const data = working.classes[entry.id];
    if (!data || typeof data !== "object") continue;
    const id = String(entry.id);
    seen.add(id);
    ensureCollections(data);
    index.push(
      classIndexRow({
        id,
        file: safeFile(entry.file, id),
        name: String(entry.name || data.class || id),
        short: entry.short,
        accent: entry.accent,
      }),
    );
    if (typeof data.class !== "string") data.class = index.at(-1).name;
    classes[id] = data;
  }
  if (!index.length) return null;
  return { index: { classes: index }, classes };
}

function blankClass(name) {
  return { class: name, about: "", topics: [], flashcards: [], passages: [], tips: [] };
}

export const store = {
  ready: false,
  published: null,
  working: null,
  loadError: null,

  isDirty() {
    return Boolean(this._dirty);
  },

  persist() {
    if (!this.working) return;
    this._dirty = true;
    deferWrite("content", () => {
      if (!this.working) return;
      if (this.published && sameContent(this.published, this.working)) {
        this._dirty = false;
        clearLocal();
      } else writeLocal(this.working);
    });
  },

  classEntry(id) {
    return this.working?.index.classes.find((entry) => entry.id === id) || null;
  },

  classData(id) {
    return this.working?.classes[id] || null;
  },

  async init() {
    const remote = await fetchJson("data/index.json");
    const classes = {};
    await Promise.all(
      (remote.classes || []).map(async (entry) => {
        classes[entry.id] = await fetchJson(`data/classes/${entry.file}`);
      }),
    );
    this.published = sanitize({ index: remote, classes });
    if (!this.published) throw new Error("The class index is empty.");
    const local = sanitize(readLocal());
    this.working = local || cloneWorking(this.published);
    this._dirty = Boolean(local && !sameContent(this.published, local));
    if (local && !this._dirty) clearLocal();
    this.ready = true;
  },

  async reloadPublished() {
    const remote = await fetchJson("data/index.json", true);
    const classes = {};
    await Promise.all(
      (remote.classes || []).map(async (entry) => {
        classes[entry.id] = await fetchJson(`data/classes/${entry.file}`, true);
      }),
    );
    const published = sanitize({ index: remote, classes });
    if (!published) throw new Error("The class index is empty.");
    this.published = published;
    return published;
  },

  touch() {
    this.persist();
  },

  apply(classId, bind, raw) {
    const data = this.classData(classId);
    const entry = this.classEntry(classId);
    if (!data) return false;
    const ok = applyClassBind(data, entry, bind, raw);
    if (ok) this.persist();
    return ok;
  },

  addClass() {
    const entries = this.working.index.classes;
    const ids = entries.map((entry) => entry.id);
    const files = new Set(entries.map((entry) => entry.file));
    let n = 2;
    while (ids.includes(`class-${n}`) || files.has(`class-${n}.json`)) n += 1;
    const id = `class-${n}`;
    const name = `Class ${n}`;
    entries.push({ id, file: `${id}.json`, name });
    this.working.classes[id] = blankClass(name);
    this.persist();
    return id;
  },

  deleteClass(id) {
    this.working.index.classes = this.working.index.classes.filter((entry) => entry.id !== id);
    delete this.working.classes[id];
    this.persist();
  },

  moveClass(id, dir) {
    const index = this.working.index.classes.findIndex((entry) => entry.id === id);
    moveItem(this.working.index.classes, index, dir);
    this.persist();
  },

  addTopic(classId) {
    const data = this.classData(classId);
    const id = uniqueId(
      data.topics.map((topic) => topic.id),
      `topic-${data.topics.length + 1}`,
    );
    data.topics.push({ id, name: "New topic", priority: false, questions: [] });
    this.persist();
    return data.topics.length - 1;
  },

  deleteTopic(classId, index) {
    this.classData(classId).topics.splice(index, 1);
    this.persist();
  },

  moveTopic(classId, index, dir) {
    const next = moveItem(this.classData(classId).topics, index, dir);
    this.persist();
    return next;
  },

  addQuestion(classId, topicIndex) {
    const topic = this.classData(classId).topics[topicIndex];
    topic.questions.push({ q: "", choices: ["", "", "", ""], answer: 0, explanation: "" });
    this.persist();
    return topic.questions.length - 1;
  },

  deleteQuestion(classId, topicIndex, questionIndex) {
    this.classData(classId).topics[topicIndex].questions.splice(questionIndex, 1);
    this.persist();
  },

  moveQuestion(classId, topicIndex, questionIndex, dir) {
    const next = moveItem(this.classData(classId).topics[topicIndex].questions, questionIndex, dir);
    this.persist();
    return next;
  },

  addCard(classId) {
    const cards = this.classData(classId).flashcards;
    const deck = cards.find((card) => card.deck)?.deck || "General";
    cards.push({ deck, term: "", definition: "", example: "" });
    this.persist();
    return cards.length - 1;
  },

  deleteCard(classId, index) {
    this.classData(classId).flashcards.splice(index, 1);
    this.persist();
  },

  moveCard(classId, index, dir) {
    const next = moveItem(this.classData(classId).flashcards, index, dir);
    this.persist();
    return next;
  },

  addPassage(classId) {
    const passages = this.classData(classId).passages;
    passages.push({ title: "", type: "prose", note: "", text: "", questions: [] });
    this.persist();
    return passages.length - 1;
  },

  deletePassage(classId, index) {
    this.classData(classId).passages.splice(index, 1);
    this.persist();
  },

  movePassage(classId, index, dir) {
    const next = moveItem(this.classData(classId).passages, index, dir);
    this.persist();
    return next;
  },

  addPassageQuestion(classId, passageIndex) {
    const passage = this.classData(classId).passages[passageIndex];
    if (!Array.isArray(passage.questions)) passage.questions = [];
    passage.questions.push({ q: "", choices: ["", "", "", ""], answer: 0, explanation: "" });
    this.persist();
    return passage.questions.length - 1;
  },

  deletePassageQuestion(classId, passageIndex, questionIndex) {
    this.classData(classId).passages[passageIndex].questions.splice(questionIndex, 1);
    this.persist();
  },

  movePassageQuestion(classId, passageIndex, questionIndex, dir) {
    const next = moveItem(this.classData(classId).passages[passageIndex].questions, questionIndex, dir);
    this.persist();
    return next;
  },

  addTip(classId) {
    const tips = this.classData(classId).tips;
    tips.push("");
    this.persist();
    return tips.length - 1;
  },

  deleteTip(classId, index) {
    this.classData(classId).tips.splice(index, 1);
    this.persist();
  },

  moveTip(classId, index, dir) {
    const next = moveItem(this.classData(classId).tips, index, dir);
    this.persist();
    return next;
  },

  replaceClass(classId, incoming) {
    const data = cloneClass(incoming);
    const entry = this.classEntry(classId);
    if (!entry) return;
    entry.name = data.class || entry.name;
    data.class = entry.name;
    this.working.classes[classId] = data;
    this.persist();
  },

  replaceAll(next) {
    const sanitized = sanitize(next);
    if (!sanitized) throw new Error("That file did not contain any classes.");
    this.working = sanitized;
    this.persist();
    return sanitized.index.classes[0]?.id || null;
  },

  async resetAll() {
    const published = await this.reloadPublished();
    this.working = cloneWorking(published);
    this._dirty = false;
    cancelWrite("content");
    clearLocal();
    requestRender({ resetScroll: true });
  },

  async resetClass(classId) {
    const published = await this.reloadPublished();
    const remoteEntry = published.index.classes.find((entry) => entry.id === classId);
    if (!remoteEntry) {
      this.deleteClass(classId);
      return null;
    }
    const localEntry = this.classEntry(classId);
    if (!localEntry) {
      this.working.index.classes.push(structuredClone(remoteEntry));
    } else {
      localEntry.name = remoteEntry.name;
      localEntry.file = remoteEntry.file;
      if (remoteEntry.short) localEntry.short = remoteEntry.short;
      else delete localEntry.short;
      if (remoteEntry.accent) localEntry.accent = remoteEntry.accent;
      else delete localEntry.accent;
    }
    this.working.classes[classId] = structuredClone(published.classes[classId]);
    ensureCollections(this.working.classes[classId]);
    this.persist();
    return classId;
  },
};

export function cloneClass(incoming) {
  const data = structuredClone(incoming || {});
  ensureCollections(data);
  if (typeof data.class !== "string") data.class = "Untitled class";
  if (typeof data.about !== "string") data.about = "";
  return data;
}

export function workingFromBundle(bundle) {
  const classes = {};
  const index = [];
  const ids = [];
  for (const entry of bundle.classes) {
    const base = safeId(entry.id || entry.data?.class || "class");
    const id = ids.includes(base) ? uniqueId(ids, base) : base;
    ids.push(id);
    const data = cloneClass(entry.data);
    const name = String(entry.name || data.class || id);
    data.class = name;
    index.push(
      classIndexRow({
        id,
        file: safeFile(entry.file, id),
        name,
        short: entry.short,
        accent: entry.accent,
      }),
    );
    classes[id] = data;
  }
  return { index: { classes: index }, classes };
}

export function workingFromSnapshot(snapshot) {
  const classes = {};
  const index = [];
  for (const entry of snapshot.index?.classes || []) {
    const data = snapshot.classes?.[entry.id];
    if (!data) continue;
    const id = safeId(entry.id);
    const copy = cloneClass(data);
    const name = String(entry.name || copy.class || id);
    copy.class = name;
    index.push(
      classIndexRow({
        id,
        file: safeFile(entry.file, id),
        name,
        short: entry.short,
        accent: entry.accent,
      }),
    );
    classes[id] = copy;
  }
  return { index: { classes: index }, classes };
}

export function parseImport(text) {
  const data = JSON.parse(String(text).replace(/^\uFEFF/, ""));
  const kind = detectImport(data);
  if (kind.type === "unknown") {
    throw new Error("That JSON is not a class file. It needs class, topics, flashcards, passages, and tips.");
  }
  return { kind: kind.type, data };
}

export function bundleFromWorking(working) {
  return {
    classes: working.index.classes.map((entry) => ({
      ...classIndexRow(entry),
      data: working.classes[entry.id],
    })),
  };
}
