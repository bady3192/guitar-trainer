// Розділ «Акорди». Список акордів — у js/data/chords.js.
import {$} from "../core/dom.js";
import {S, mark, onStateReplaced} from "../core/state.js";
import {CHORDS} from "../data/chords.js";

const html = `
<p class="sub">Читайте знизу вгору: товста струна ліворуч. Кружок — де притиснути, ○ — відкрита струна, × — не грати.</p>
<div class="grid" id="cgrid"></div>`;

function svg(f) {
  let s = '<svg viewBox="0 0 120 130" role="img" aria-label="Схема акорда">', i;
  s += '<rect x="15" y="26" width="90" height="4" fill="currentColor"/>';
  for (i = 0; i < 6; i++) s += '<line x1="' + (15 + i * 18) + '" y1="28" x2="' + (15 + i * 18) + '" y2="124" stroke="currentColor" stroke-width="1.5" opacity=".7"/>';
  for (i = 1; i <= 4; i++) s += '<line x1="15" y1="' + (28 + i * 24) + '" x2="105" y2="' + (28 + i * 24) + '" stroke="currentColor" opacity=".5"/>';
  f.forEach((v, i) => {
    const x = 15 + i * 18;
    if (v === -1) s += '<text x="' + x + '" y="18" font-size="14" text-anchor="middle" fill="currentColor">×</text>';
    else if (v === 0) s += '<circle cx="' + x + '" cy="14" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/>';
    else s += '<circle cx="' + x + '" cy="' + (28 + (v - 0.5) * 24) + '" r="8" fill="var(--acc)"/>';
  });
  return s + '</svg>';
}

function syncChecks() {
  document.querySelectorAll("#cgrid input").forEach((inp, i) => { inp.checked = !!S.chords[CHORDS[i][0]]; });
}

function init() {
  const cg = $("cgrid");
  CHORDS.forEach(c => {
    const d = document.createElement("div");
    d.className = "chord";
    d.innerHTML = '<b style="font:700 22px Georgia,serif">' + c[0] + '</b>' + svg(c[1]) + '<label><input type="checkbox"' + (S.chords[c[0]] ? " checked" : "") + '> вивчив</label>';
    d.querySelector("input").onchange = function () { S.chords[c[0]] = this.checked; mark(); };
    cg.appendChild(d);
  });
  onStateReplaced(syncChecks);
}

export default {id: "chords", title: "Акорди", html, init};
