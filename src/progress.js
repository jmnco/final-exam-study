import { applyFinishedQuiz, cardKey } from "./logic.js";

const KEY = (classId) => `final-exam-study:progress:${classId}`;

export function emptyProgress() {
  return { topics: {}, cards: {} };
}

export function loadProgress(classId) {
  try {
    const raw = localStorage.getItem(KEY(classId));
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw);
    return {
      topics: parsed.topics && typeof parsed.topics === "object" ? parsed.topics : {},
      cards: parsed.cards && typeof parsed.cards === "object" ? parsed.cards : {},
    };
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(classId, progress) {
  localStorage.setItem(KEY(classId), JSON.stringify(progress));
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
