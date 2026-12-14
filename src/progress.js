import { deferWrite } from "./defer.js";
import { applyFinishedQuiz, cardKey } from "./logic.js";

const KEY = (classId) => `final-exam-study:progress:${classId}`;

export function emptyProgress() {
  return { topics: {}, cards: {} };
}

const memory = new Map();

export function loadProgress(classId) {
  if (memory.has(classId)) return memory.get(classId);
  let progress = emptyProgress();
  try {
    const raw = localStorage.getItem(KEY(classId));
    if (raw) {
      const parsed = JSON.parse(raw);
      progress = {
        topics: parsed.topics && typeof parsed.topics === "object" ? parsed.topics : {},
        cards: parsed.cards && typeof parsed.cards === "object" ? parsed.cards : {},
      };
    }
  } catch {
    progress = emptyProgress();
  }
  memory.set(classId, progress);
  return progress;
}

export function saveProgress(classId, progress) {
  memory.set(classId, progress);
  deferWrite(KEY(classId), () => localStorage.setItem(KEY(classId), JSON.stringify(progress)));
}

export function recordFinishedQuiz(classId, results) {
  const progress = loadProgress(classId);
  progress.topics = applyFinishedQuiz(progress.topics, results);
  saveProgress(classId, progress);
  return progress;
}

export function cardStatus(progress, card) {
  return progress?.cards?.[cardKey(card)] || null;
}

export function setCardStatus(classId, card, status) {
  const progress = loadProgress(classId);
  const key = cardKey(card);
  if (status) progress.cards[key] = status;
  else delete progress.cards[key];
  saveProgress(classId, progress);
  return progress;
}
