// Розділ «Акорди». Список акордів — у js/data/chords.js.
import {$} from "../core/dom.js";
import {S, mark, onStateReplaced} from "../core/state.js";
import {CHORDS} from "../data/chords.js";
import {chordSvg} from "../core/chordsvg.js";

const html = `
<p class="sub">Читайте знизу вгору: товста струна ліворуч. Кружок — де притиснути, ○ — відкрита струна, × — не грати.</p>
<div class="grid" id="cgrid"></div>`;

function syncChecks() {
  document.querySelectorAll("#cgrid input").forEach((inp, i) => { inp.checked = !!S.chords[CHORDS[i][0]]; });
}

function init() {
  const cg = $("cgrid");
  CHORDS.forEach(c => {
    const d = document.createElement("div");
    d.className = "chord";
    d.innerHTML = '<b style="font:700 22px Georgia,serif">' + c[0] + '</b>' + chordSvg(c[1]) + '<label><input type="checkbox"' + (S.chords[c[0]] ? " checked" : "") + '> вивчив</label>';
    d.querySelector("input").onchange = function () { S.chords[c[0]] = this.checked; mark(); };
    cg.appendChild(d);
  });
  onStateReplaced(syncChecks);
}

export default {id: "chords", title: "Акорди", html, init};
