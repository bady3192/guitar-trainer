// Розділ «Коло»: хроматичне коло з 12 нот і геометрією акордів, режим «Тональність» (діатонічні акорди,
// готові послідовності), конструктор послідовності з програванням у темпі, аплікатура й гриф,
// підказки «що далі», перемикач хроматичне ↔ квінтове коло, перехід у тренажер акордів.
// Теорія й аплікатури — js/data/harmony.js. Звук — власний AudioContext (проста гітароподібна синтезa-нота).
// Збереження на цьому пристрої (localStorage "gt1-circle"): режим, коло, тональність, темп, послідовність.
import {$} from "../core/dom.js";
import {goTab} from "../core/tabs.js";
import {chordSvg} from "../core/chordsvg.js";
import {chordBy} from "../data/chords.js";
import * as H from "../data/harmony.js";
import {openProgression} from "./chords.js";

const KEY = "gt1-circle", MAXP = 16;
// mode: "chord" — вільний вибір тоніки й типу; "key" — акорди тональності. layout: "chrom" | "fifths"
const st = {mode: "chord", layout: "chrom", root: 0, q: "", key: {t: 0, m: false}, sev: false, bpm: 70, click: true, prog: []};
try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* немає збереження */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* приватний режим */ } };

const html = `
<div class="tsw" role="tablist" aria-label="Режим кола"><button role="tab" id="ccModeC" aria-selected="true">Акорд</button><button role="tab" id="ccModeK" aria-selected="false">Тональність</button></div>
<div class="card cc-wrap">
<div class="cc-top">
<div class="tsw cc-lay" role="tablist" aria-label="Вигляд кола"><button role="tab" id="ccLayC" aria-selected="true">Хроматичне</button><button role="tab" id="ccLayF" aria-selected="false">Квінтове</button></div>
</div>
<div id="ccKeyBar" hidden>
<label class="cc-lbl">Тональність <select id="ccKey" class="sel"></select></label>
<label class="cttog"><input type="checkbox" id="ccSev"> Септакорди</label>
</div>
<svg id="ccSvg" viewBox="-150 -150 300 300" role="img" aria-label="Коло з 12 нот"></svg>
<p class="msg" id="ccHint"></p>
</div>
<div class="card" id="ccQCard"><div class="cc-lbl">Тип акорду</div><div class="cc-chips" id="ccQ"></div></div>
<div class="card center">
<div class="cc-name" id="ccName"></div>
<div class="msg" id="ccNotes"></div>
<div class="cc-two"><div id="ccDiag"></div><div id="ccFret"></div></div>
<p><button class="btn" id="ccAdd">+ Додати в послідовність</button> <button class="btn ghost" id="ccHear">♪ Прослухати</button></p>
</div>
<div class="card">
<div class="cc-lbl">Що далі? <span class="msg" id="ccNextFor"></span></div>
<div class="cc-chips" id="ccNext"></div>
</div>
<div class="card" id="ccPresetCard" hidden>
<div class="cc-lbl">Готові послідовності в цій тональності</div>
<div id="ccPresets"></div>
</div>
<div class="card">
<div class="cc-lbl">Моя послідовність</div>
<div class="cc-seq" id="ccSeq"></div>
<div class="cc-romans msg" id="ccRom"></div>
<div class="cttrow"><button class="btn ghost" id="ccBpmM" aria-label="Повільніше">−</button><div><b id="ccBpmV"></b> уд/хв</div><button class="btn ghost" id="ccBpmP" aria-label="Швидше">+</button></div>
<label class="cttog"><input type="checkbox" id="ccClick"> З метрономом (кожен акорд — такт на 4 долі)</label>
<p><button class="btn" id="ccPlay">▶ Грати</button> <button class="btn ghost" id="ccUndo">Видалити останній</button> <button class="btn ghost" id="ccClear">Очистити</button></p>
<p><button class="btn ghost" id="ccTrain">Тренувати цю послідовність →</button></p>
<p class="msg" id="ccTrainMsg"></p>
</div>
<p class="msg">Хроматичне коло — 12 нот підряд, по півтону. Подивіться: усі мажорні акорди — це однаковий трикутник (0–4–7 півтонів), лише повернутий; мінорні — інший трикутник (0–3–7); септакорди — чотирикутники. У квінтовому колі сусідні ноти — на квінту одна від одної, тож акорди однієї тональності лежать поруч.</p>`;

const QL = H.QUALITIES.map(q => q.s);
const ID = "cc";
const cur = () => ({root: st.root, q: st.q});
const cname = c => H.chordName(c.root, c.q, st.mode === "key" ? st.key : null);
const keyOrNull = () => (st.mode === "key" ? st.key : null);
const pos = pc => (st.layout === "fifths" ? (pc * 7) % 12 : pc); // місце ноти на колі (0 — угорі)
const ang = p => (p * 30 - 90) * Math.PI / 180, R = 112;
const xy = (pc, r = R) => { const a = ang(pos(pc)); return [Math.cos(a) * r, Math.sin(a) * r]; };
const fmt = n => Math.round(n * 10) / 10;

let play = null, playIdx = -1, ac = null, vizChord = null;

/* ---------- Коло ---------- */
function drawCircle() {
  const k = keyOrNull(), c = vizChord || cur(), pcs = H.chordPcs(c.root, c.q), inKey = k ? new Set(H.scale(k)) : null;
  let s = '<circle r="' + R + '" fill="none" stroke="var(--line)" stroke-width="1.5"/>';
  // лінії переходів між акордами послідовності (кореневі ноти)
  const pr = st.prog.map(n => H.parseChord(n)).filter(Boolean);
  if (pr.length > 1) {
    s += '<defs><marker id="ccArr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" fill="var(--acc)"/></marker></defs>';
    for (let i = 0; i + 1 < pr.length; i++) {
      const a = pr[i].root, b = pr[i + 1].root;
      if (a === b) continue;
      const [x1, y1] = xy(a, R - 18), [x2, y2] = xy(b, R - 22), on = playIdx === i;
      s += '<path d="M' + fmt(x1) + " " + fmt(y1) + " Q0 0 " + fmt(x2) + " " + fmt(y2) + '" fill="none" stroke="var(--acc)" stroke-width="' + (on ? 2.6 : 1.2) + '" opacity="' + (on ? 1 : 0.4) + '" marker-end="url(#ccArr)"/>';
    }
  }
  // геометрія акорду: многокутник через ноти акорду по порядку на колі
  const pts = pcs.slice().sort((a, b) => pos(a) - pos(b)).map(p => xy(p, R - 2).map(fmt).join(","));
  if (pts.length > 2) s += '<polygon points="' + pts.join(" ") + '" fill="var(--acc)" fill-opacity=".22" stroke="var(--acc)" stroke-width="2.2" stroke-linejoin="round"/>';
  else if (pts.length === 2) s += '<polyline points="' + pts.join(" ") + '" stroke="var(--acc)" stroke-width="2.2"/>';
  const dia = k ? H.diatonic(k, st.sev) : null;
  for (let pc = 0; pc < 12; pc++) {
    const [x, y] = xy(pc), on = pcs.includes(pc), root = pc === c.root, dim = inKey && !inKey.has(pc);
    const d = dia ? dia.find(e => e.root === pc) : null;
    const label = H.noteName(pc, k);
    s += '<g class="cc-n' + (on ? " on" : "") + (root ? " root" : "") + (dim ? " dim" : "") + '" data-pc="' + pc + '" tabindex="0" role="button" aria-label="' + H.noteUa(pc, k) + (d ? ", " + d.roman : "") + '">' +
      '<circle cx="' + fmt(x) + '" cy="' + fmt(y) + '" r="' + (d ? 17 : 15) + '"/>' +
      '<text x="' + fmt(x) + '" y="' + fmt(y + (d ? -1 : 5)) + '" class="cc-t">' + H.pretty(label) + '</text>' +
      (d ? '<text x="' + fmt(x) + '" y="' + fmt(y + 9) + '" class="cc-r">' + H.pretty(d.roman) + '</text>' : '') + '</g>';
  }
  s += '<text x="0" y="-4" class="cc-c">' + H.pretty(H.chordName(c.root, c.q, k)) + '</text><text x="0" y="14" class="cc-cs">' + (k ? H.keyName(k) : H.quality(c.q).ua) + '</text>';
  $("ccSvg").innerHTML = s;
  $("ccHint").textContent = k ? "Торкніться ноти тональності, щоб вибрати її акорд. Тьмяні ноти — поза тональністю." : "Торкніться ноти, щоб зробити її тонікою акорду. Фігура всередині — геометрія акорду.";
}

/* ---------- Аплікатура й гриф ---------- */
function fretSvg(f, c) {
  const pcs = H.chordPcs(c.root, c.q), W = 300, N = 12, x0 = 22, fw = (W - x0 - 6) / N;
  let s = '<svg viewBox="0 0 ' + W + ' 96" role="img" aria-label="Де ноти акорду лежать на грифі">';
  for (let i = 0; i <= N; i++) s += '<line x1="' + fmt(x0 + i * fw) + '" y1="10" x2="' + fmt(x0 + i * fw) + '" y2="80" stroke="currentColor" opacity="' + (i ? 0.3 : 0.8) + '" stroke-width="' + (i ? 1 : 3) + '"/>';
  [3, 5, 7, 9].forEach(i => { s += '<text x="' + fmt(x0 + (i - 0.5) * fw) + '" y="93" font-size="8" text-anchor="middle" fill="currentColor" opacity=".6">' + i + '</text>'; });
  s += '<text x="' + fmt(x0 + 11.5 * fw) + '" y="93" font-size="8" text-anchor="middle" fill="currentColor" opacity=".6">12</text>';
  for (let i = 0; i < 6; i++) {
    const y = 10 + i * 14, string = 5 - i; // зверху тонка 1-ша
    s += '<line x1="' + x0 + '" y1="' + y + '" x2="' + (W - 6) + '" y2="' + y + '" stroke="currentColor" opacity=".55"/>';
    for (let fr = 0; fr <= N; fr++) {
      const pc = (H.OPEN_MIDI[string] + fr) % 12;
      if (!pcs.includes(pc)) continue;
      const x = fr ? x0 + (fr - 0.5) * fw : x0 - 9, r = pc === c.root;
      const played = f && f[string] === fr;
      s += '<circle cx="' + fmt(x) + '" cy="' + y + '" r="' + (played ? 5.2 : 4.2) + '" fill="' + (r ? "var(--acc)" : played ? "var(--ok)" : "none") + '" stroke="' + (r ? "var(--acc)" : played ? "var(--ok)" : "currentColor") + '" stroke-width="1.4" opacity="' + (played || r ? 1 : 0.6) + '"/>';
    }
  }
  return s + "</svg>";
}

function drawChord() {
  const c = cur(), k = keyOrNull(), name = H.chordName(c.root, c.q, k), ch = chordBy(name), pcs = H.chordPcs(c.root, c.q);
  $("ccName").textContent = H.pretty(name);
  $("ccNotes").textContent = pcs.map((p, i) => H.noteUa(p, k) + " (" + H.DEGREE_UA[H.quality(c.q).iv[i]] + ")").join(" · ");
  $("ccDiag").innerHTML = ch ? '<div class="cc-cap">Аплікатура</div>' + chordSvg(ch[1], ch[2]) : '<p class="msg">Для цього акорду аплікатури немає</p>';
  $("ccFret").innerHTML = '<div class="cc-cap">Ноти на грифі (до 12-го ладу)</div>' + fretSvg(ch && ch[1], c) + '<div class="msg cc-leg"><i class="r"></i> тоніка <i class="p"></i> ноти акорду <i class="g"></i> з аплікатури</div>';
  $("ccQ").innerHTML = H.QUALITIES.map(q => '<button class="cc-chip' + (q.s === st.q ? " on" : "") + '" data-q="' + q.s + '" title="' + q.ua + '">' + H.pretty(H.noteName(c.root, k) + q.s) + '</button>').join("");
  $("ccQCard").hidden = st.mode === "key";
  // що далі
  const nx = H.nextChords(c, k, st.sev);
  $("ccNextFor").textContent = "після " + H.pretty(name);
  $("ccNext").innerHTML = nx.map(n => '<button class="cc-chip next" data-r="' + n.root + '" data-q="' + n.q + '"><b>' + H.pretty(H.chordName(n.root, n.q, k)) + '</b><small>' + n.why + '</small></button>').join("");
}

/* ---------- Тональність ---------- */
function drawKey() {
  $("ccKeyBar").hidden = st.mode !== "key";
  $("ccPresetCard").hidden = st.mode !== "key";
  if (st.mode !== "key") return;
  $("ccKey").value = (st.key.m ? "m" : "M") + st.key.t;
  $("ccSev").checked = st.sev;
  const ps = H.PRESETS[st.key.m ? "min" : "maj"];
  $("ccPresets").innerHTML = ps.map((p, i) => '<button class="cc-preset" data-i="' + i + '"><b>' + p.n + '</b><span>' + H.presetRoman(p, st.key) + '</span><em>' + H.presetChords(p, st.key).map(c => H.pretty(H.chordName(c.root, c.q, st.key))).join(" – ") + '</em></button>').join("");
}

/* ---------- Послідовність ---------- */
function drawSeq() {
  const k = keyOrNull();
  $("ccSeq").innerHTML = st.prog.length ? st.prog.map((n, i) => '<button class="cc-sc' + (i === playIdx ? " play" : "") + '" data-i="' + i + '" aria-label="Акорд ' + n + ', натисніть, щоб вибрати">' + H.pretty(n) + '</button>').join("") : '<span class="msg">Порожньо: додайте акорди кнопкою «+» або виберіть готову послідовність.</span>';
  const dia = k ? H.diatonic(k, false).concat(H.diatonic(k, true)) : null;
  $("ccRom").textContent = k && st.prog.length ? st.prog.map(n => { const c = H.parseChord(n), d = c && dia.find(e => e.root === c.root && e.q === c.q); return d ? d.roman : "?"; }).join(" – ") : "";
  $("ccBpmV").textContent = st.bpm;
  $("ccClick").checked = st.click;
  $("ccPlay").textContent = play ? "■ Стоп" : "▶ Грати";
  $("ccTrain").disabled = !st.prog.length;
}
function progOf() {
  const ch = st.prog.filter(n => chordBy(n));
  const k = st.mode === "key" ? H.keyName(st.key) : "Моя послідовність";
  return {id: "x-" + ch.join("-"), key: k, deg: ch.map(H.pretty).join(" – "), ch};
}

function redraw() { drawCircle(); drawChord(); drawKey(); drawSeq(); const lay = st.layout === "fifths"; $("ccLayC").setAttribute("aria-selected", !lay); $("ccLayF").setAttribute("aria-selected", lay); $("ccModeC").setAttribute("aria-selected", st.mode === "chord"); $("ccModeK").setAttribute("aria-selected", st.mode === "key"); }

function pick(root, q) {
  if (play) stopPlay();
  st.root = root; st.q = q; save(); redraw();
}
function add(name) {
  if (st.prog.length >= MAXP) { $("ccTrainMsg").textContent = "Найбільше " + MAXP + " акордів."; return; }
  $("ccTrainMsg").textContent = ""; st.prog.push(name); save(); drawSeq(); drawCircle();
}

/* ---------- Звук ---------- */
function ctx() { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "suspended") ac.resume(); return ac; }
function pluck(a, t, midi, dur, vol) {
  const f = 440 * Math.pow(2, (midi - 69) / 12), g = a.createGain(), o = a.createOscillator(), o2 = a.createOscillator();
  o.type = "triangle"; o2.type = "sine"; o.frequency.value = f; o2.frequency.value = f * 2;
  const g2 = a.createGain(); g2.gain.value = 0.25; o2.connect(g2); g2.connect(g); o.connect(g); g.connect(a.destination);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
}
function strum(a, t, name, dur) {
  const ch = chordBy(name); if (!ch) return;
  let i = 0;
  ch[1].forEach((f, s) => { if (f >= 0) pluck(a, t + (i++) * 0.022, H.OPEN_MIDI[s] + f, dur, 0.16); });
}
function click(a, t, acc) {
  const o = a.createOscillator(), g = a.createGain(); o.frequency.value = acc ? 2200 : 1500;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(acc ? 0.5 : 0.3, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 0.06);
}
function hear() { const a = ctx(); strum(a, a.currentTime + 0.02, H.chordName(st.root, st.q, keyOrNull()), 1.6); }

function startPlay() {
  if (!st.prog.length) return;
  const a = ctx(), beat = 60 / st.bpm, t0 = a.currentTime + 0.15, total = st.prog.length * 4;
  play = {t0, beat, n: 0, total, loop: true, timer: 0, shown: -1};
  playLoop(); play.timer = setInterval(playLoop, 25);
  drawSeq();
}
function playLoop() {
  const a = ac; if (!play || !a) return;
  const now = a.currentTime;
  // розкладаємо долі на 0,3 с наперед
  while (play.t0 + play.n * play.beat < now + 0.3) {
    const b = play.n % play.total, t = play.t0 + play.n * play.beat, ci = Math.floor(b / 4);
    if (b % 4 === 0) strum(a, t, st.prog[ci], play.beat * 4 * 0.95);
    if (st.click) click(a, t, b % 4 === 0);
    play.n++;
  }
  const idx = now < play.t0 ? -1 : Math.floor(((now - play.t0) / play.beat) % play.total / 4);
  if (idx !== play.shown && idx >= 0) {
    play.shown = idx; playIdx = idx;
    const c = H.parseChord(st.prog[idx]); vizChord = c; drawCircle(); drawSeq();
  }
}
function stopPlay() {
  if (play) clearInterval(play.timer);
  play = null; playIdx = -1; vizChord = null; drawCircle(); drawSeq();
}

/* ---------- Події ---------- */
function setMode(m) {
  if (st.mode === m) return; if (play) stopPlay();
  st.mode = m;
  if (m === "key") { const d = H.diatonic(st.key, st.sev)[0]; st.root = d.root; st.q = d.q; }
  else if (!QL.includes(st.q)) st.q = "";
  save(); redraw();
}
function init() {
  $("ccKey").innerHTML = ["M", "m"].map(t => H.SHARP.map((_, pc) => {
    const k = {t: pc, m: t === "m"}; return '<option value="' + t + pc + '">' + H.keyName(k) + '</option>';
  }).join("")).join("");
  $("ccModeC").onclick = () => setMode("chord"); $("ccModeK").onclick = () => setMode("key");
  $("ccLayC").onclick = () => { st.layout = "chrom"; save(); redraw(); };
  $("ccLayF").onclick = () => { st.layout = "fifths"; save(); redraw(); };
  $("ccKey").onchange = e => { st.key = {t: +e.target.value.slice(1), m: e.target.value[0] === "m"}; const d = H.diatonic(st.key, st.sev)[0]; pick(d.root, d.q); };
  $("ccSev").onchange = e => { st.sev = e.target.checked; const d = H.diatonic(st.key, st.sev).find(x => x.root === st.root); if (d) { st.q = d.q; } save(); redraw(); };
  const tap = ev => {
    const g = ev.target.closest("[data-pc]"); if (!g) return;
    const pc = +g.dataset.pc;
    if (st.mode === "key") { const d = H.diatonic(st.key, st.sev).find(x => x.root === pc); if (d) pick(pc, d.q); }
    else pick(pc, st.q);
  };
  $("ccSvg").onclick = tap;
  $("ccSvg").onkeydown = ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); tap(ev); } };
  $("ccQ").onclick = ev => { const b = ev.target.closest("[data-q]"); if (b) pick(st.root, b.dataset.q); };
  $("ccNext").onclick = ev => { const b = ev.target.closest("[data-r]"); if (b) { pick(+b.dataset.r, b.dataset.q); hear(); } };
  $("ccAdd").onclick = () => add(H.chordName(st.root, st.q, keyOrNull()));
  $("ccHear").onclick = hear;
  $("ccPresets").onclick = ev => {
    const b = ev.target.closest("[data-i]"); if (!b) return;
    const p = H.PRESETS[st.key.m ? "min" : "maj"][+b.dataset.i];
    if (play) stopPlay();
    st.prog = H.presetChords(p, st.key).map(c => H.chordName(c.root, c.q, st.key)).slice(0, MAXP);
    save(); drawSeq(); drawCircle();
    $("ccTrainMsg").textContent = "Завантажено: " + p.n + ".";
  };
  $("ccSeq").onclick = ev => { const b = ev.target.closest("[data-i]"); if (!b) return; const c = H.parseChord(st.prog[+b.dataset.i]); if (c) pick(c.root, c.q); };
  $("ccUndo").onclick = () => { st.prog.pop(); save(); drawSeq(); drawCircle(); };
  $("ccClear").onclick = () => { if (play) stopPlay(); st.prog = []; save(); drawSeq(); drawCircle(); };
  const bpm = d => { st.bpm = Math.max(30, Math.min(160, st.bpm + d)); save(); drawSeq(); if (play) { const i = play.shown; stopPlay(); startPlay(); void i; } };
  $("ccBpmM").onclick = () => bpm(-5); $("ccBpmP").onclick = () => bpm(5);
  $("ccClick").onchange = e => { st.click = e.target.checked; save(); };
  $("ccPlay").onclick = () => (play ? stopPlay() : startPlay());
  $("ccTrain").onclick = () => {
    const p = progOf(); if (!p.ch.length) return;
    stopPlay(); goTab("chords"); openProgression(p, () => goTab("circle"));
  };
  if (!H.parseChord(H.chordName(st.root, st.q, null))) { st.root = 0; st.q = ""; }
  if (!st.key || typeof st.key.t !== "number") st.key = {t: 0, m: false};
  st.prog = (Array.isArray(st.prog) ? st.prog : []).filter(n => H.parseChord(n)).slice(0, MAXP);
  redraw();
}
function onHide() { if (play) stopPlay(); }

export default {id: "circle", title: "Коло", html, init, onHide};
