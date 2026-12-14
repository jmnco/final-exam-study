import { esc, formatPoints, isPlaceholder, isValidQuestion, passageQuestionCount, sectionFlags, countReadyQuestions, isValidCard } from "./logic.js";
import { loadProgress } from "./progress.js";

function accuracyOf(stats) {
  if (!stats?.seen) return null;
  return stats.correct / stats.seen;
}

function bestLine(stats) {
  if (!stats?.bestTotal) return "No finished quiz yet";
  const pct = Math.round((stats.bestAccuracy || 0) * 100);
  return `Best ${stats.bestCorrect}/${stats.bestTotal} · ${pct}% · ${formatPoints(stats.bestPoints)} pts`;
}

export function renderEmpty(classId, data) {
  const name = data?.class || "This class";
  return `
    <section class="empty">
      <p class="eyebrow">Coming soon / add your material</p>
      <h1>${esc(name)} is ready when you are</h1>
      ${data?.about?.trim() ? `<p class="lede">${esc(data.about)}</p>` : ""}
      <p>Drop a JSON file in the same shape as AP Literature, or add topics, flashcards, passages, and tips in Edit. You can rename this tab any time.</p>
      <div class="empty-actions">
        <a class="btn primary" href="#/edit/${esc(classId)}">Add material</a>
      </div>
      <div class="dropzone" data-drop="class" data-class="${esc(classId)}">
        <p>Drop a class JSON file here</p>
        <label class="btn" for="import-file">Choose JSON file</label>
        <input id="import-file" class="sr-only" type="file" accept="application/json,.json" />
      </div>
    </section>
  `;
}

export function renderOverview(classId, data) {
  if (isPlaceholder(data)) return renderEmpty(classId, data);
  const flags = sectionFlags(data);
  const progress = loadProgress(classId);
  const topics = (data.topics || []).filter((topic) => String(topic?.name || "").trim());
  const sorted = topics.slice().sort((a, b) => {
    const left = accuracyOf(progress.topics[a.id]);
    const right = accuracyOf(progress.topics[b.id]);
    if (left == null && right == null) return Number(Boolean(b.priority)) - Number(Boolean(a.priority));
    if (left == null) return 1;
    if (right == null) return -1;
    return left - right;
  });
  const weak = sorted.filter((topic) => {
    const accuracy = accuracyOf(progress.topics[topic.id]);
    return accuracy != null && accuracy < 0.7;
  });
  const questions = countReadyQuestions(data);
  const cards = (data.flashcards || []).filter(isValidCard).length;
  const passages = (data.passages || []).filter((passage) => String(passage?.text || "").trim()).length;
  const tips = (data.tips || []).filter((tip) => String(tip || "").trim()).length;
  return `
    <header class="class-hero">
      <p class="eyebrow">Overview</p>
      <h1>${esc(data.class || "Class")}</h1>
      ${data.about?.trim() ? `<p class="lede">${esc(data.about)}</p>` : ""}
    </header>
    <div class="stats">
      ${flags.quiz ? `<div class="stat"><strong>${questions}</strong><span>questions</span></div>` : ""}
      ${flags.cards ? `<div class="stat"><strong>${cards}</strong><span>flashcards</span></div>` : ""}
      ${flags.passages ? `<div class="stat"><strong>${passages}</strong><span>passages</span></div>` : ""}
      ${flags.tips ? `<div class="stat"><strong>${tips}</strong><span>tips</span></div>` : ""}
    </div>
    <div class="cta-row">
      ${flags.quiz ? `<a class="btn primary" href="#/class/${esc(classId)}/quiz">Start a quiz</a>` : ""}
      ${flags.cards ? `<a class="btn" href="#/class/${esc(classId)}/cards">Review flashcards</a>` : ""}
      ${flags.passages ? `<a class="btn" href="#/class/${esc(classId)}/passages">Practice passages</a>` : ""}
      ${flags.tips ? `<a class="btn" href="#/class/${esc(classId)}/tips">Test tips</a>` : ""}
    </div>
    ${
      weak.length
        ? `<p class="callout">Needs another look: ${weak.map((topic) => esc(topic.name)).join(", ")}.</p>`
        : ""
    }
    ${
      topics.length
        ? `<section class="panel">
            <h2>Topics</h2>
            <ul class="topic-list">
              ${sorted
                .map((topic) => {
                  const stats = progress.topics[topic.id];
                  const accuracy = accuracyOf(stats);
                  const pct = accuracy == null ? 0 : Math.round(accuracy * 100);
                  const ready = (topic.questions || []).some(isValidQuestion);
                  return `
                  <li class="topic-row">
                    <div class="topic-copy">
                      <h3>${esc(topic.name)} ${topic.priority ? '<span class="badge">On the study guide</span>' : ""}</h3>
                      <p>${accuracy == null ? "Not practiced" : `${pct}% so far`} · ${esc(bestLine(stats))}</p>
                    </div>
                    <div class="bar" role="img" aria-label="${accuracy == null ? "Not practiced" : `${pct} percent so far`}">
                      <span style="width:${accuracy == null ? 0 : pct}%"></span>
                    </div>
                    ${
                      ready
                        ? `<button type="button" class="btn" data-action="practice-topic" data-class="${esc(classId)}" data-topic="${esc(topic.id)}">Quiz</button>`
                        : `<span class="hint">No ready questions</span>`
                    }
                  </li>`;
                })
                .join("")}
            </ul>
          </section>`
        : ""
    }
  `;
}

export function renderPassages(classId, data) {
  const passages = (data.passages || [])
    .map((passage, index) => ({ passage, index }))
    .filter(({ passage }) => String(passage?.text || "").trim());
  const counts = new Map();
  for (const { passage } of passages) {
    const type = passage.type || "passage";
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  const summary = [...counts.entries()]
    .map(([type, count]) => `${count} ${type}${count === 1 ? "" : "s"}`)
    .join(" · ");
  return `
    <header class="class-hero">
      <p class="eyebrow">Practice passages</p>
      <h1>Read, then answer</h1>
      <p class="lede">${summary ? esc(summary) : "Passages"} · the passage stays on screen while you answer.</p>
    </header>
    <div class="passage-list">
      ${passages
        .map(({ passage, index }) => {
          const ready = passageQuestionCount(passage);
          const type = String(passage.type || "passage");
          return `
          <a class="passage-card" href="#/class/${esc(classId)}/passage/${index}">
            <span class="badge">${esc(type.slice(0, 1).toUpperCase() + type.slice(1))}</span>
            <h2>${esc(passage.title || "Untitled passage")}</h2>
            <p>${ready} question${ready === 1 ? "" : "s"}</p>
          </a>`;
        })
        .join("")}
    </div>
  `;
}

export function renderTips(data) {
  const tips = (data.tips || []).map((tip) => String(tip).trim()).filter(Boolean);
  return `
    <header class="class-hero">
      <p class="eyebrow">Test tips</p>
      <h1>Before you sit down</h1>
    </header>
    <ol class="tips">
      ${tips.map((tip) => `<li>${esc(tip)}</li>`).join("")}
    </ol>
  `;
}
