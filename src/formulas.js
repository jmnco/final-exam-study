import { requestRender } from "./bus.js";
import { esc } from "./logic.js";

let blurt = false;
const shown = new Set();

export function handleAction(action, el) {
  if (action === "toggle-formula-blurt") {
    blurt = !blurt;
    requestRender({ keepScroll: true });
    return true;
  }
  if (action === "show-formula") {
    const key = el.dataset.formula;
    if (shown.has(key)) shown.delete(key);
    else shown.add(key);
    requestRender({ keepScroll: true });
    return true;
  }
  return false;
}

export function renderFormulas(data) {
  const groups = data.formulas || [];
  const reference = data.mode !== "math";
  return `
    <section class="formula-sheet">
      <div class="section-row">
        <div>
          <h2>${reference ? "Quick reference" : "Formula sheet"}</h2>
          <p class="hint">${reference ? "Open one group at a time. Cover a line and say it back." : "Print this page for a one- or two-page reference. Blurt mode hides each formula until you hover or tap it."}</p>
        </div>
        <div class="row-actions">
          <button type="button" class="btn ${blurt ? "primary" : ""}" data-action="toggle-formula-blurt" aria-pressed="${blurt}">Blurt mode</button>
          <button type="button" class="btn" onclick="window.print()">Print</button>
        </div>
      </div>
      <div class="formula-stack">
        ${groups
          .map(
            (group, groupIndex) => `
          <details class="fold formula-card" ${groupIndex === 0 ? "open" : ""}>
            <summary>${esc(group.group)}</summary>
            <ul>
              ${(group.items || [])
                .map((item, index) => {
                  const key = `${group.group}-${index}`;
                  const open = !blurt || shown.has(key);
                  return `
                  <li>
                    <p class="formula-name">${esc(item.name)}</p>
                    <button type="button" class="formula-math ${open ? "" : "is-hidden"}" data-action="show-formula" data-formula="${esc(key)}">${esc(item.formula)}</button>
                    ${item.note ? `<p class="hint">${esc(item.note)}</p>` : ""}
                  </li>`;
                })
                .join("")}
            </ul>
          </details>`,
          )
          .join("")}
      </div>
    </section>
  `;
}
