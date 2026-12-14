import { requestRender } from "./bus.js";
import { cardStatus, loadProgress, setCardStatus } from "./progress.js";
import { decksOf, esc, isValidCard, shuffle } from "./logic.js";
import { store } from "./store.js";

let state = null;

function ensure(classId) {
  if (!state || state.classId !== classId) {
    state = {
      classId,
      deck: "All",
      learningOnly: false,
      cursor: 0,
      flipped: false,
      finished: false,
      order: null,
    };
  }
  return state;
}

function visible(data, progress) {
  let items = data.flashcards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => isValidCard(card))
    .filter(({ card }) => state.deck === "All" || card.deck === state.deck)
    .filter(({ card }) => !state.learningOnly || cardStatus(progress, card) !== "know");
  if (state.order) {
    const rank = new Map(state.order.map((index, position) => [index, position]));
    items = items.slice().sort((a, b) => (rank.get(a.index) ?? 9999) - (rank.get(b.index) ?? 9999));
  }
  return items;
}

export function handleAction(action, el) {
  const classId = state?.classId || el.dataset.class;
  if (!classId || (!action.startsWith("card-") && action !== "flip-card" && action !== "learning-only" && action !== "blurt-first")) return false;
  const data = store.classData(classId);
  if (!data) return false;
  ensure(classId);
  if (action === "flip-card") {
    state.flipped = !state.flipped;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "card-deck") {
    state.deck = el.value || "All";
    state.cursor = 0;
    state.finished = false;
    state.flipped = false;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "learning-only") {
    state.learningOnly = Boolean(el.checked);
    state.cursor = 0;
    state.finished = false;
    state.flipped = false;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "card-shuffle") {
    const progress = loadProgress(classId);
    state.order = shuffle(visible(data, progress).map((item) => item.index));
    state.cursor = 0;
    state.finished = false;
    state.flipped = false;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "card-know") return mark(classId, data, "know");
  if (action === "card-learning") return mark(classId, data, "learning");
  if (action === "card-next") return step(classId, data, 1);
  if (action === "card-prev") return step(classId, data, -1);
  if (action === "blurt-first") {
    state.blurtFirst = Boolean(el.checked);
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "card-restart") {
    state.cursor = 0;
    state.finished = false;
    state.flipped = false;
    requestRender({ keepScroll: true });
    return true;
  }
  return false;
}

function mark(classId, data, status) {
  const progress = loadProgress(classId);
  const items = visible(data, progress);
  const current = items[state.cursor];
  if (!current || state.finished) return true;
  setCardStatus(classId, current.card, status);
  const nextItems = visible(data, loadProgress(classId));
  if (!(state.learningOnly && status === "know")) state.cursor += 1;
  if (state.cursor >= nextItems.length) state.finished = true;
  state.flipped = false;
  state.blurt = "";
  requestRender({ keepScroll: true });
  return true;
}

function step(classId, data, dir) {
  const items = visible(data, loadProgress(classId));
  if (dir < 0) {
    state.finished = false;
    state.cursor = Math.max(0, (state.finished ? items.length : state.cursor) - 1);
  } else if (state.cursor + 1 >= items.length) {
    state.finished = true;
  } else {
    state.cursor += 1;
  }
  state.flipped = false;
  state.blurt = "";
  requestRender({ keepScroll: true });
  return true;
}

if (typeof document !== "undefined") {
  let swipeStart = null;
  let swallowClick = false;
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest?.(".card-hit") || !state) return;
    swipeStart = { x: event.clientX, y: event.clientY };
  });
  document.addEventListener("pointerup", (event) => {
    if (!swipeStart || !state) return;
    const dx = event.clientX - swipeStart.x;
    const dy = event.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy)) return;
    swallowClick = true;
    const data = store.classData(state.classId);
    if (data) step(state.classId, data, dx < 0 ? 1 : -1);
  });
  document.addEventListener("pointercancel", () => {
    swipeStart = null;
  });
  document.addEventListener(
    "click",
    (event) => {
      if (!swallowClick || !event.target.closest?.(".card-hit")) return;
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}

export function onKey(event) {
  if (!state || !decodeURIComponent(location.hash || "").endsWith("/cards")) return false;
  const tag = event.target?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
  if (event.key === "ArrowRight") {
    handleAction("card-know", { dataset: { class: state.classId } });
    event.preventDefault();
    return true;
  }
  if (event.key === "ArrowLeft") {
    handleAction("card-learning", { dataset: { class: state.classId } });
    event.preventDefault();
    return true;
  }
  if (event.key === " " && (event.target === document.body || event.target === document.documentElement)) {
    event.preventDefault();
    handleAction("flip-card", { dataset: { class: state.classId } });
    return true;
  }
  return false;
}

export function renderCards(classId, data) {
  ensure(classId);
  const progress = loadProgress(classId);
  const decks = decksOf(data.flashcards);
  if (state.deck !== "All" && !decks.includes(state.deck)) state.deck = "All";
  const items = visible(data, progress);
  if (state.cursor > items.length) state.cursor = items.length;
  const inDeck = data.flashcards.filter(
    (card) => isValidCard(card) && (state.deck === "All" || card.deck === state.deck),
  );
  const know = inDeck.filter((card) => cardStatus(progress, card) === "know").length;
  const learning = inDeck.length - know;
  const current = !state.finished ? items[state.cursor] : null;
  const status = current ? cardStatus(progress, current.card) : null;
  return `
    <section class="cards-page">
      <header class="class-hero">
        <p class="eyebrow">Flashcards</p>
        <h1>Flip, then sort</h1>
        <p class="lede">${know} know it · ${learning} still learning. Tap the card to flip. Arrow keys mark it.</p>
      </header>
      <div class="card-tools">
        <label class="field compact">Deck
          <select data-action="card-deck" aria-label="Filter by deck">
            <option value="All" ${state.deck === "All" ? "selected" : ""}>All decks</option>
            ${decks.map((deck) => `<option value="${esc(deck)}" ${state.deck === deck ? "selected" : ""}>${esc(deck)}</option>`).join("")}
          </select>
        </label>
        <button type="button" class="btn" data-action="card-shuffle">Shuffle</button>
        <label class="check">
          <input type="checkbox" data-action="learning-only" ${state.learningOnly ? "checked" : ""} />
          Still learning only
        </label>
        <label class="check">
          <input type="checkbox" data-action="blurt-first" ${state.blurtFirst ? "checked" : ""} />
          Blurt first
        </label>
      </div>
      ${
        current
          ? cardView(current.card, state.cursor, items.length, state.flipped, status)
          : doneView(items.length, know, learning)
      }
    </section>
  `;
}

export function onUi(el) {
  if (el.dataset.ui !== "blurt" || !state) return false;
  state.blurt = el.value;
  return true;
}

function cardView(card, index, total, flipped, status) {
  const label = status === "know" ? "Know it" : status === "learning" ? "Still learning" : "Not marked";
  return `
    <p class="card-count">Card ${index + 1} of ${total} · ${label}</p>
    ${
      state?.blurtFirst
        ? `<label class="field blurt">Blurt it first
            <textarea data-ui="blurt" rows="3" placeholder="Write the idea, then flip the card.">${esc(state.blurt || "")}</textarea>
          </label>`
        : ""
    }
    <button type="button" class="card-hit" data-action="flip-card">
      <span class="card-inner ${flipped ? "is-flipped" : ""}">
        <span class="card-face card-front" ${flipped ? 'aria-hidden="true"' : ""}>
          <span class="eyebrow">${esc(card.deck)}</span>
          <span class="card-term">${esc(card.term)}</span>
          <span class="hint">Tap to flip. Swipe for another card.</span>
        </span>
        <span class="card-face card-back" ${flipped ? "" : 'aria-hidden="true"'}>
          <span class="eyebrow">${esc(card.deck)}</span>
          <span class="card-def">${esc(card.definition)}</span>
          ${card.example?.trim() ? `<span class="card-example"><span>Example</span> ${esc(card.example)}</span>` : ""}
          <span class="hint">Tap to flip back. Swipe for another card.</span>
        </span>
      </span>
    </button>
    <div class="card-actions">
      <button type="button" class="btn" data-action="card-prev">Previous</button>
      <button type="button" class="btn" data-action="card-learning">Still learning</button>
      <button type="button" class="btn primary" data-action="card-know">Know it</button>
      <button type="button" class="btn" data-action="card-next">Next</button>
    </div>
  `;
}

function doneView(count, know, learning) {
  if (!count && state.learningOnly) {
    return `
      <div class="panel">
        <h2>Nothing left in still learning</h2>
        <p>Every card in this deck is marked know it, or none are ready yet.</p>
        <button type="button" class="btn" data-action="learning-only" data-checked="off">Show all cards</button>
      </div>
    `;
  }
  if (!count) {
    return `<div class="panel"><h2>No cards in this deck</h2><p>Pick another deck, or add cards in Edit.</p></div>`;
  }
  return `
    <div class="panel">
      <h2>End of the deck</h2>
      <p>${know} marked know it · ${learning} still learning.</p>
      <button type="button" class="btn primary" data-action="card-restart">Start over</button>
    </div>
  `;
}
