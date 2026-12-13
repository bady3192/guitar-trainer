// Розділ «Акорди» з двома підрозділами: «Акорди» і «Акордова послідовність».
// Список акордів і послідовностей — у js/data/chords.js. Натиск на акорд чи послідовність
// відкриває тренажер (js/modules/chordtrainer.js), який перевіряє гру мікрофоном.
// Позначка на картці: «вивчив» (S.chords[назва] === true), «повторити» ("r") — за останньою точністю.
import {$} from "../core/dom.js";
import {S, onStateReplaced} from "../core/state.js";
import {CHORDS, PROGRESSIONS, chordBy} from "../data/chords.js";
import {chordSvg} from "../core/chordsvg.js";
import * as ct from "./chordtrainer.js";

const html = `
<div class="tsw" role="tablist" aria-label="Підрозділ акордів"><button role="tab" id="cswC" aria-selected="true">Акорди</button><button role="tab" id="cswP" aria-selected="false">Акордова послідовність</button></div>
<div id="cList">
<p class="sub">Натисніть на акорд, щоб відпрацювати його з мікрофоном. Схема: товста струна ліворуч, кружок — де притиснути (цифра — палець), ○ — відкрита струна, × — не грати, смуга — баре.</p>
<div class="grid" id="cgrid"></div>
</div>
<div id="pList" hidden>
<p class="sub">Акорди грають по черзі, як у пісні. Натисніть на послідовність, щоб відпрацювати її: без темпу або під клік метронома.</p>
<div id="pgrid"></div>
</div>
${ct.html}`;

let part = "c"; // "c" — акорди, "p" — послідовності

function badge(k, learned) {
  const v = learned(k);
  return v === true ? '<span class="cbadge ok">вивчив</span>' : v === "r" ? '<span class="cbadge r">повторити</span>' : '<span class="cbadge no">не відпрацьовано</span>';
}
const chordState = k => S.chords[k] === true || S.chords[k] === "r" ? S.chords[k] : S.chords[k] ? true : null;
const progState = k => { const r = S.cp && S.cp["p:" + k]; return r && r.n ? (r.a >= ct.LEARN ? true : "r") : null; };
function info(r, kind) {
  if (!r) return "";
  return '<span class="cinfo">' + (r.n ? "точність " + r.a + "% · " : "") + (kind === "c" ? "повторень " + (r.rs || 0) + " + " + (r.rb || 0) : "проходів " + (r.rb || 0)) + '</span>';
}

function render() {
  $("cgrid").innerHTML = CHORDS.map(c =>
    '<button class="chord" data-c="' + c[0] + '" aria-label="Відпрацювати акорд ' + c[0] + '"><b>' + c[0] + '</b>' + chordSvg(c[1], c[2]) + badge(c[0], chordState) + info(S.cp && S.cp[c[0]], "c") + '</button>').join("");
  $("pgrid").innerHTML = PROGRESSIONS.map((p, i) =>
    '<button class="pitem" data-p="' + i + '"><span class="pk">' + p.key + ' · ' + p.deg + '</span>' +
    '<span class="pch">' + p.ch.map(n => '<span><b>' + n + '</b>' + chordSvg(chordBy(n)[1], chordBy(n)[2]) + '</span>').join("") + '</span>' +
    badge(p.id, progState) + info(S.cp && S.cp["p:" + p.id], "p") + '</button>').join("");
}

function showPart(p) {
  part = p; ct.close();
  $("cList").hidden = p !== "c"; $("pList").hidden = p !== "p";
  $("cswC").setAttribute("aria-selected", p === "c"); $("cswP").setAttribute("aria-selected", p === "p");
  render();
}
function back() { showPart(part); window.scrollTo(0, 0); }
function openTrainer(it) { $("cList").hidden = $("pList").hidden = true; ct.open(it, back); }

/** Відкрити тренажер для довільної послідовності {id, key, deg, ch} (з розділу «Коло»); back() — куди повернутись. */
export function openProgression(p, back) { part = "p"; $("cList").hidden = $("pList").hidden = true; ct.open({kind: "p", p}, () => { showPart("p"); if (back) back(); }); }

function init() {
  ct.init();
  $("cswC").onclick = () => showPart("c");
  $("cswP").onclick = () => showPart("p");
  $("cgrid").onclick = ev => { const b = ev.target.closest("[data-c]"); if (b) openTrainer({kind: "c", name: b.dataset.c}); };
  $("pgrid").onclick = ev => { const b = ev.target.closest("[data-p]"); if (b) openTrainer({kind: "p", p: PROGRESSIONS[+b.dataset.p]}); };
  render();
  onStateReplaced(() => { if ($("ct").hidden) render(); });
}
function onShow() { if ($("ct").hidden) render(); }
function onHide() { ct.hide(); }

export default {id: "chords", title: "Акорди", html, init, onShow, onHide};
