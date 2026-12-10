// Розділ «Тренажер» із двома підрозділами: «Ноти» (ноти, гами, пентатоніка; дані —
// у js/data/trainer.js) і «Ритм» (окремий файл js/modules/rhythm.js).
// Залежність: бере висоту звуку зі спільного мікрофона core/pitch.js
// (того самого, що й Тюнер), і за потреби сам його вмикає. Глави з input: "piano"
// замість мікрофона використовують екранну клавіатуру піаніно.
import {$} from "../core/dom.js";
import {S, mark, onStateReplaced} from "../core/state.js";
import {onPitch, startMic, stopMic, isListening} from "../core/pitch.js";
import {noteOk, noteBad} from "../core/stats.js";
import rhythm from "./rhythm.js";
import {SCALES, SCALE_RANGE, PENTATONICS, STRING_NAMES, PC_NAMES, LEVELS, EX_LEN, NEW_SHARE, UNLOCK_STARS} from "../data/trainer.js";

const html = `
<div class="tsw" role="tablist" aria-label="Підрозділ тренажера"><button role="tab" id="tswN" aria-selected="true">Тренажер нот</button><button role="tab" id="tswR" aria-selected="false">Тренажер ритму</button></div>
<div id="tNotes">
<div id="sub" style="display:flex;gap:6px;margin-bottom:10px"></div>
<select id="sel" class="sel" aria-label="Вибір гами" style="display:none"></select>
<div id="nnav"></div>
<div id="nplay">
<div id="nhead" class="nhead"></div>
<div class="card center">
<svg id="staff" viewBox="0 0 300 130" role="img" aria-label="Нотний стан" style="width:100%;max-width:360px"></svg>
<p id="nmsg" class="msg">Натисніть «Старт» і зіграйте ноту на гітарі</p>
<div id="nhint" style="min-height:24px;margin:0"></div>
<svg id="piano" class="piano" viewBox="0 0 282 122" role="group" aria-label="Клавіатура піаніно" hidden></svg>
<div id="nres" class="nres" hidden></div>
<p><button class="btn" id="nstart">Старт</button> <button class="btn ghost" id="nskip">Спочатку</button> <button class="btn ghost" id="nh">Підказка</button></p>
</div>
</div>
<p class="msg">Гітарні ноти записують на октаву вище, ніж вони звучать. Зелені ноти вже зіграні, жовта — та, яку грати зараз, сірі — наступні. Якщо зіграти не ту ноту, вона стане червоною. У вправі 100 нот. Рахунок залежить від швидкості (до 100 балів за ноту, найбільше — якщо зіграти за 1,5 с) і помилок (−30 за кожну). Наступна вправа відкривається, коли маєте 3 зірки. Басовий і змішані ключі вводяться клавіатурою піаніно на екрані: натисніть клавішу з назвою ноти. Гами (усі 12 мажорних і 12 мінорних, перша позиція) граються від нижньої тоніки вгору до найвищої ноти, униз до найнижчої і назад до тоніки. У пентатоніці грайте ноти по порядку, зліва направо.</p>
</div>
<div id="tRhythm" hidden>${rhythm.html}</div>`;

const MODES = [["n", "Ноти"], ["s", "Гами"], ["p", "Пентатоніка"]];
// mode: "n" ноти, "s" гами, "p" пентатоніка; seq — ноти на нотоносці; idx — яку грати; non — чи йде вправа
let mode = "n", sel = 0, seq = [], idx = 0, hint = false, hold = 0, done = false, non = false;
// Режим «Ноти»: Рівень → Глава → Вправа. view — що показано: "levels" | "chapters" | "ex" | "play";
// L, C, E — вибрані рівень, глава, вправа; exSeq — 100 нот вправи, pos — яку грати,
// errs — помилки, score — рахунок, t0 — коли поточна нота стала поточною (для швидкості).
// На нотоносці до 3 зіграних, поточна і 3 наступні.
const PREV = 3, AHEAD = 3;
let view = "levels", L = 0, C = 0, E = 0, exSeq = [], pos = 0, errs = 0, score = 0, t0 = 0, times = [];
// Неправильна нота: wm — яку чуємо, wh — скільки кадрів поспіль, bad — чи червоне зараз
let wm = -1, wh = 0, bad = 0, badT = 0, last = -1;
// Вправа з уроку «Теорії» (див. practice()): {title, notes | scale, key, len, back, ex}
let pract = null;

/* ---------- Нота: {s: ступінь (октава×7 + До..Сі), a: −1/0/1 знак, c: "g"|"f" ключ, k: ключові знаки} ---------- */
const SEMI = [0, 2, 4, 5, 7, 9, 11], LNAMES = ["До", "Ре", "Мі", "Фа", "Соль", "Ля", "Сі"];
const SHARPS = [3, 0, 4, 1, 5, 2, 6], FLATS = [6, 2, 5, 1, 4, 0, 3];       // порядок знаків (номер ноти)
const SH_D = [8, 5, 9, 6, 3, 7, 4], FL_D = [4, 7, 3, 6, 2, 5, 1];          // їхні місця на скрипковому ключі
const OPEN = [0, 76, 71, 67, 62, 57, 52];                                  // записані MIDI відкритих струн
/** Знак ноти в тональності з k знаками. */
function alt(li, k) { return k > 0 && SHARPS.slice(0, k).indexOf(li) >= 0 ? 1 : k < 0 && FLATS.slice(0, -k).indexOf(li) >= 0 ? -1 : 0; }
/** Записана MIDI-нота (у скрипковому ключі — гітарний запис). */
function wMidi(it) { return Math.floor(it.s / 7) * 12 + 12 + SEMI[it.s % 7] + it.a; }
/** Як нота звучить (MIDI). */
function sMidi(it) { return wMidi(it) - (it.c === "g" ? 12 : 0); }
/** Місце на нотоносці: 0 — нижня лінія, 1 — перший проміжок… */
function dOf(it) { return it.s - (it.c === "g" ? 30 : 18); }
function nameOf(it) { return LNAMES[it.s % 7] + (it.a > 0 ? "♯" : it.a < 0 ? "♭" : ""); }
/** Струна й лад: із даних гами або найнижчий лад для звуку (ноти поза гітарою — на октаву вище). */
function fretOf(it) {
  if (it.str) return [it.str, it.fr];
  let w = sMidi(it) + 12, best = [1, 99];
  while (w < 52) w += 12;
  while (w > 88) w -= 12;
  for (let i = 1; i <= 6; i++) { const f = w - OPEN[i]; if (f >= 0 && f < best[1]) best = [i, f]; }
  return best;
}
/** Нота гами з даних [MIDI, струна, лад]. */
function fromData(n) {
  const m = n[0], li = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][m % 12];
  return {s: (Math.floor(m / 12) - 1) * 7 + li, a: [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0][m % 12], c: "g", k: 0, str: n[1], fr: n[2]};
}

/* ---------- Малювання ---------- */
const MUS = 'fill="currentColor" font-family="Noto Music,Segoe UI Symbol,serif"';
function clefSvg(c, x, small) {
  if (c === "g") return small ? '<text x="' + x + '" y="72" font-size="34" ' + MUS + '>𝄞</text>' : '<text x="' + x + '" y="82" font-size="62" ' + MUS + '>𝄞</text>';
  return small ? '<text x="' + x + '" y="64" font-size="32" ' + MUS + '>𝄢</text>' : '<text x="' + x + '" y="76" font-size="56" ' + MUS + '>𝄢</text>';
}
function keySvg(c, k, x0) {
  let s = ""; const n = Math.abs(k), D = k > 0 ? SH_D : FL_D;
  for (let i = 0; i < n; i++) { const y = 80 - (D[i] - (c === "f" ? 2 : 0)) * 5; s += '<text x="' + (x0 + i * 8) + '" y="' + (y + (k > 0 ? 5 : 3)) + '" font-size="17" ' + MUS + '>' + (k > 0 ? "♯" : "♭") + '</text>'; }
  return s;
}
function exData() { return pract && pract.ex ? pract.ex : LEVELS[L].chapters[C].ex[E]; }
/** Рядок нот із вікном (зіграні, поточна, наступні): вправи «Нот» і гами. */
function running() { return mode === "n" || mode === "s"; }
/** Скільки зіграних нот видно ліворуч (у змішаних ключах — 2, бо потрібне місце для знаків ключа). */
function prevN() { return mode === "n" && exData().t === "mixclef" ? 2 : PREV; }
function piano() { return mode === "n" && !pract && LEVELS[L].chapters[C].input === "piano"; }
function geo() {
  if (running()) {
    // поточна нота завжди на тому самому місці (4-та з 7); місце під ключові знаки
    const k = seq.length ? Math.abs(seq[0].k) : 0, base = 66 + k * 8 + 14, pv = prevN();
    const dx = Math.min(prevN() < PREV ? 40 : 28, (285 - base) / (pv + AHEAD));
    return {x0: base + (pv - idx) * dx, dx};
  }
  const n = seq.length; return n > 1 ? {x0: 95, dx: Math.min(28, 190 / (n - 1))} : {x0: 170, dx: 0};
}
function col(k) {
  if (k === idx && bad && !done) return "var(--bad)";
  return seq.length > 1 ? (k < idx ? "var(--ok)" : k === idx ? "var(--acc)" : "var(--mute)") : (done ? "var(--ok)" : "currentColor");
}
function led(x, y) { return '<line x1="' + (x - 12) + '" x2="' + (x + 12) + '" y1="' + y + '" y2="' + y + '" stroke="currentColor" opacity=".7"/>'; }

function drawStaff() {
  const g = geo(); let s = '', i;
  for (i = 0; i < 5; i++) s += '<line x1="10" x2="290" y1="' + (40 + i * 10) + '" y2="' + (40 + i * 10) + '" stroke="currentColor" opacity=".7"/>';
  const c0 = seq.length ? seq[0].c : "g";
  s += clefSvg(c0, 14, false) + keySvg(c0, seq.length ? seq[0].k : 0, 62);
  seq.forEach((it, k) => {
    const d = dOf(it), y = 80 - d * 5, x = g.x0 + k * g.dx, c = col(k), st = 'style="fill:' + c + ';stroke:' + c + '"';
    if (k > 0 && it.c !== seq[k - 1].c) s += clefSvg(it.c, x - 33, true); // зміна ключа
    let l;
    for (l = -2; l >= d; l -= 2) s += led(x, 80 - l * 5);
    for (l = 10; l <= d; l += 2) s += led(x, 80 - l * 5);
    s += '<ellipse cx="' + x + '" cy="' + y + '" rx="7.5" ry="5" ' + st + ' transform="rotate(-18 ' + x + ' ' + y + ')"/>';
    s += d >= 4 ? '<line x1="' + (x - 7) + '" x2="' + (x - 7) + '" y1="' + y + '" y2="' + (y + 30) + '" stroke-width="1.8" ' + st + '/>'
                : '<line x1="' + (x + 7) + '" x2="' + (x + 7) + '" y1="' + y + '" y2="' + (y - 30) + '" stroke-width="1.8" ' + st + '/>';
  });
  $("staff").innerHTML = s;
}

function showHint() {
  const h = $("nhint");
  drawPiano();
  if (!hint || !seq.length) { h.innerHTML = ""; return; }
  const g = geo(), cu = seq[Math.min(idx, seq.length - 1)];
  if (piano()) { h.innerHTML = '<div class="msg">' + nameOf(cu) + '</div>'; return; } // на клавіатурі клавіша підсвічена
  let s = '<svg viewBox="0 0 300 90" role="img" aria-label="Табулатура" style="width:100%;max-width:360px">', i;
  for (i = 0; i < 6; i++) s += '<line x1="40" x2="290" y1="' + (10 + i * 14) + '" y2="' + (10 + i * 14) + '" stroke="currentColor" opacity=".7"/>';
  s += '<g font-size="15" font-weight="700" fill="currentColor"><text x="12" y="34">T</text><text x="12" y="52">A</text><text x="12" y="70">B</text></g>';
  seq.forEach((it, k) => {
    const sf = fretOf(it), y = 10 + (sf[0] - 1) * 14, x = g.x0 + k * g.dx, c = seq.length > 1 ? col(k) : (done ? "var(--ok)" : "var(--acc)");
    s += '<rect x="' + (x - 9) + '" y="' + (y - 8) + '" width="18" height="16" style="fill:var(--panel)"/><text x="' + x + '" y="' + (y + 6) + '" text-anchor="middle" font-size="15" font-weight="700" style="fill:' + c + '">' + sf[1] + '</text>';
  });
  const sf = fretOf(cu);
  h.innerHTML = s + '</svg><div class="msg">' + nameOf(cu) + " — " + STRING_NAMES[sf[0]] + " струна, " + (sf[1] ? sf[1] + "-й лад" : "відкрита") + '</div>';
}

/* ---------- Клавіатура піаніно (одна октава: потрібна лише назва ноти) ---------- */
const WHITE = [0, 2, 4, 5, 7, 9, 11], BLACK = [[1, 28], [3, 68], [6, 148], [8, 188], [10, 228]];
let flash = -1, flashOk = false, flashT = 0;
function drawPiano() {
  const p = $("piano"), show = piano() && view === "play";
  p.toggleAttribute("hidden", !show); // у SVG немає властивості hidden
  if (!show) return;
  const cu = seq[Math.min(idx, seq.length - 1)], hp = hint && cu && !done ? ((sMidi(cu) % 12) + 12) % 12 : -1;
  const fill = (pc, base) => pc === flash ? (flashOk ? "var(--ok)" : "var(--bad)") : pc === hp ? "var(--acc)" : base;
  let s = "";
  WHITE.forEach((pc, i) => {
    s += '<rect data-pc="' + pc + '" x="' + (1 + i * 40) + '" y="1" width="40" height="120" rx="4" style="fill:' + fill(pc, "#fbfaf4") + ';stroke:var(--line)" role="button" aria-label="' + LNAMES[i] + '"/>' +
      '<text x="' + (21 + i * 40) + '" y="110" text-anchor="middle" font-size="12" pointer-events="none" style="fill:#14302c">' + LNAMES[i] + '</text>';
  });
  BLACK.forEach(b => { s += '<rect data-pc="' + b[0] + '" x="' + b[1] + '" y="1" width="26" height="74" rx="3" style="fill:' + fill(b[0], "#1d2b29") + '" role="button" aria-label="' + PC_NAMES[b[0]] + '"/>'; });
  p.innerHTML = s;
}
function pianoKey(pc) {
  if (!piano() || view !== "play" || done) return;
  if (!non) { non = true; $("nstart").textContent = "Стоп"; }
  const it = seq[idx], ok = ((sMidi(it) % 12) + 12) % 12 === pc;
  flash = pc; flashOk = ok; clearTimeout(flashT); flashT = setTimeout(() => { flash = -1; drawPiano(); }, 250);
  if (ok) { clearBad(); correct(it); } else wrong(pc, it);
  drawPiano();
}

function msg(t) { $("nmsg").textContent = t; }
function refresh() {
  drawStaff(); showHint();
  if (mode === "n" && piano() && !non) { msg("Натисніть клавішу з назвою жовтої ноти"); return; }
  msg(!non ? "Натисніть «Старт»" : running() ? "Нота " + (pos + 1) + " з " + exSeq.length + " · помилок " + errs + " · рахунок " + Math.max(0, score) : seq.length > 1 ? "Грайте ноти по порядку: " + Math.min(idx + 1, seq.length) + " з " + seq.length : "Зіграйте цю ноту");
}

/* ---------- Вправи: дані, прогрес, відкриття ---------- */
const ORD_F = ["першій", "другій", "третій", "четвертій", "п'ятій"], ORD_M = ["першому", "другому", "третьому", "четвертому"], ORD_I = ["першою", "другою", "третьою"];
/** Де нота на нотоносці, словами. */
function where(d) {
  if (d >= 0 && d <= 8) return d % 2 ? "на " + ORD_M[(d - 1) / 2] + " проміжку" : "на " + ORD_F[d / 2] + " лінії";
  if (d === -1) return "під першою лінією";
  if (d === 9) return "над п'ятою лінією";
  const below = d < 0, k = below ? Math.floor((-d) / 2) : Math.floor((d - 8) / 2), side = below ? " під нотоносцем" : " над нотоносцем";
  return ((below ? -d : d) % 2 === 0 ? "на " + ORD_F[k - 1] + " додатковій лінії" : (below ? "під " : "над ") + ORD_I[k - 1] + " додатковою лінією") + side;
}
function nm(s, c) { const it = {s, a: 0, c}; return nameOf(it) + " " + where(dOf(it)); }
const KEY_NAMES = {1: "Соль мажор / Мі мінор", "-1": "Фа мажор / Ре мінор", 2: "Ре мажор / Сі мінор", "-2": "Сі♭ мажор / Соль мінор",
  3: "Ля мажор / Фа♯ мінор", "-3": "Мі♭ мажор / До мінор", 4: "Мі мажор / До♯ мінор", "-4": "Ля♭ мажор / Фа мінор",
  5: "Сі мажор / Соль♯ мінор", "-5": "Ре♭ мажор / Сі♭ мінор", 6: "Фа♯ мажор / Ре♯ мінор", "-6": "Соль♭ мажор / Мі♭ мінор"};
function plural(n, one, few, many) { return n + " " + (n === 1 ? one : n < 5 ? few : many); }
function exList(l) { const a = []; LEVELS[l].chapters.forEach((c, ci) => c.ex.forEach((x, ei) => a.push([ci, ei]))); return a; }
function key(l, c, e) { return (l + 1) + "." + (c + 1) + "." + (e + 1); }
function rec(l, c, e) { return (S.nex && S.nex[key(l, c, e)]) || [0, 0]; }
function descOf(l, c, e) {
  const x = LEVELS[l].chapters[c].ex[e];
  if (x.t === "rev") return "Усі попередні ноти.";
  if (x.t === "new") return (x.add.length > 1 ? "Ноти: " + x.add.map(s => nm(s, x.c)).join(" та ") : "Нова нота: " + nm(x.add[0], x.c)) + ".";
  if (x.t === "key") return KEY_NAMES[x.k] + " (" + (x.k > 0 ? plural(x.k, "дієз", "дієзи", "дієзів") : plural(-x.k, "бемоль", "бемолі", "бемолів")) + ").";
  if (x.t === "mixkey") return "Змішані ключові знаки, до " + x.n + " дієзів і бемолів.";
  return "Скрипковий і басовий ключі, " + (x.ledg ? "до 2 додаткових ліній" : "ноти на нотоносці") + ", ключ змінюється кожні " + x.run[0] + "–" + x.run[1] + (x.run[1] > 4 ? " нот." : " ноти.");
}
/** Вправа відкрита, якщо це перша вправа рівня або попередня має ≥ UNLOCK_STARS зірок. */
function isOpen(l, c, e) {
  const a = exList(l), i = a.findIndex(x => x[0] === c && x[1] === e);
  return i === 0 || rec(l, a[i - 1][0], a[i - 1][1])[1] >= UNLOCK_STARS;
}
function pct(list) { return list.length ? Math.round(100 * list.reduce((s, x) => s + x, 0) / (5 * list.length)) : 0; }
function chapterPct(l, c) { return pct(LEVELS[l].chapters[c].ex.map((x, e) => rec(l, c, e)[1])); }
function levelPct(l) { return pct(exList(l).map(x => rec(l, x[0], x[1])[1])); }
function stars(n) { return "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n); }
function bar(p) { return '<span class="nbar"><i style="width:' + p + '%"></i></span> <span class="npct">' + p + '%</span>' + (p === 100 ? ' <span class="nperf">ідеально</span>' : ""); }
function esc(t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }

/** Бали за ноту: до 1,5 с — 100, далі менше, від 6 с — 20. */
function notePts(t) { return Math.round(100 * Math.max(0.2, Math.min(1, (6 - t) / 4.5))); }
/** Зірки за часткою від максимуму (EX_LEN × 100). */
function starsOf(sc) { const q = sc / (EX_LEN * 100); return q >= 0.85 ? 5 : q >= 0.7 ? 4 : q >= 0.55 ? 3 : q >= 0.35 ? 2 : 1; }

function rnd(n) { return Math.floor(Math.random() * n); }
/** 100 нот вправи. Нова нота — приблизно NEW_SHARE; без двох однакових поспіль.
 *  У mixkey тональність змінюється кожні 10 нот (b — номер блоку, на нотоносці лише один блок). */
function makeEx() {
  const x = exData();
  let clef = x.c || "g", key = x.k || 0, run = 0, blk = 0;
  exSeq = [];
  for (let i = 0, len = pract && pract.ex ? pract.len : EX_LEN; i < len; i++) {
    if (x.t === "mixkey" && i % 10 === 0) { let nk; do nk = (1 + rnd(x.n)) * (Math.random() < 0.5 ? 1 : -1); while (nk === key); key = nk; blk++; }
    if (x.t === "mixclef") { if (run <= 0) { clef = i === 0 ? (Math.random() < 0.5 ? "g" : "f") : clef === "g" ? "f" : "g"; run = x.run[0] + rnd(x.run[1] - x.run[0] + 1); } run--; }
    const pool = x.t === "mixclef" ? x.pools[clef] : x.t === "new" && x.pool.length > x.add.length && Math.random() < NEW_SHARE ? x.add : x.pool;
    const pv = exSeq[i - 1]; let s, n = 0;
    do s = pool[rnd(pool.length)]; while (pv && pv.s === s && pv.c === clef && ++n < 20);
    exSeq.push({s, a: alt(s % 7, key), c: clef, k: key, b: blk});
  }
  pos = 0; errs = 0; score = 0; times = []; t0 = performance.now();
}
/** Гама: від нижньої тоніки вгору до найвищої ноти позиції, униз до найнижчої і назад до тоніки. */
function makeScale() {
  const sc = SCALES[sel], notes = [];
  for (let st = 20; st < 50; st++) {
    const it = {s: st, a: alt(st % 7, sc.k), c: "g", k: sc.k, b: 0}, m = wMidi(it);
    if (m >= SCALE_RANGE[0] && m <= SCALE_RANGE[1]) notes.push(it);
  }
  const t = notes.findIndex(x => x.s % 7 === sc.li), top = notes.length - 1, run = [];
  for (let i = t; i <= top; i++) run.push(notes[i]);
  for (let i = top - 1; i >= 0; i--) run.push(notes[i]);
  for (let i = 1; i <= t; i++) run.push(notes[i]);
  exSeq = run.map(x => Object.assign({}, x));
  pos = 0; errs = 0; score = 0; times = []; t0 = performance.now();
}
/** Вікно на нотоносці: до 3 зіграних, поточна, 3 наступні (у межах однієї тональності). */
function buildN() {
  const b = exSeq[Math.min(pos, exSeq.length - 1)].b;
  let a = Math.max(0, pos - prevN()), z = Math.min(exSeq.length, pos + AHEAD + 1);
  while (exSeq[a].b !== b) a++;
  while (z > a && exSeq[z - 1].b !== b) z--;
  seq = exSeq.slice(a, z); idx = pos - a;
}

/* ---------- Списки: рівні, глави, вправи ---------- */
function item(cls, attrs, inner) { return '<button class="nitem ' + cls + '" ' + attrs + '>' + inner + '</button>'; }
function render() {
  const nav = $("nnav"), playing = mode === "n" && view === "play";
  nav.hidden = mode !== "n" || playing; $("nplay").hidden = mode === "n" && !playing;
  $("nhead").hidden = !playing && !pract;
  $("nstart").hidden = playing && piano();
  drawPiano();
  if (mode !== "n") return;
  let h = "";
  if (view === "levels") {
    h = '<h3 class="th">Рівні</h3>' + LEVELS.map((lv, l) => item("", lv.chapters.length ? 'data-l="' + l + '"' : "disabled",
      '<b class="nt">' + esc(lv.name) + '</b><span class="nd">' + esc(lv.desc) + '</span>' + (lv.chapters.length ? bar(levelPct(l)) : ""))).join("");
  } else if (view === "chapters") {
    h = '<button class="nback" data-go="levels">← Рівні</button><h3 class="th">' + esc(LEVELS[L].name) + '</h3>' +
      LEVELS[L].chapters.map((ch, c) => item("", 'data-c="' + c + '"', '<span class="nk">Глава ' + (c + 1) + (ch.input === "piano" ? " · клавіатура" : " · гітара") + '</span><b class="nt">' + esc(ch.name) + '</b>' + bar(chapterPct(L, c)))).join("");
  } else if (view === "ex") {
    h = '<button class="nback" data-go="chapters">← ' + esc(LEVELS[L].name) + '</button><h3 class="th">Глава ' + (C + 1) + '. ' + esc(LEVELS[L].chapters[C].name) + '</h3>' +
      LEVELS[L].chapters[C].ex.map((x, e) => {
        const r = rec(L, C, e), op = isOpen(L, C, e);
        return item(op ? "" : "lock", op ? 'data-e="' + e + '"' : "disabled", '<span class="nk">Вправа ' + (e + 1) + (op ? "" : " · закрито") + '</span><span class="nd">' + esc(descOf(L, C, e)) + '</span>' +
          '<span class="nsc"><span class="nst" aria-label="' + r[1] + ' з 5 зірок">' + stars(r[1]) + '</span> Рахунок: ' + r[0] + '</span>');
      }).join("");
  }
  nav.innerHTML = h;
}
function openEx(e) {
  E = e; view = "play";
  $("nhead").innerHTML = '<button class="nback" id="nbackEx">← Глава ' + (C + 1) + '</button><div class="nk">' + esc(LEVELS[L].name) + ' · Глава ' + (C + 1) + ' · Вправа ' + (E + 1) + '</div><div class="nd">' + esc(descOf(L, C, E)) + '</div>';
  $("nbackEx").onclick = () => { stopEx(); view = "ex"; render(); };
  if (pract) practHead();
  render(); setSeq();
}
function stopEx() { if (non) { non = false; $("nstart").textContent = "Старт"; } done = true; $("nres").hidden = true; }

/** Кінець вправи: зберегти найкращий результат, показати підсумок. */
function endEx() {
  done = true; buildN(); drawStaff(); showHint();
  score = Math.max(0, score);
  const n = mode === "n", lp = n && pract, rk = n ? key(L, C, E) : "s." + SCALES[sel].name;
  const st = starsOf(score * EX_LEN / exSeq.length), avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;
  let r;
  // вправа з уроку йде в прогрес уроку (S.quiz), а не в рахунок рівнів і таблицю лідерів
  if (lp) { r = [0, S.quiz[pract.key] || 0]; S.quiz[pract.key] = Math.max(r[1], st); }
  else { r = (S.nex && S.nex[rk]) || [0, 0]; S.nex = S.nex || {}; S.nex[rk] = [Math.max(r[0], score), Math.max(r[1], st)]; }
  mark();
  const acc = Math.round(100 * exSeq.length / (exSeq.length + errs));
  msg(n ? "Вправу завершено!" : "Гаму зіграно!");
  const all = exList(L), i = all.findIndex(x => x[0] === C && x[1] === E), nx = all[i + 1], canNext = n && !lp && nx && isOpen(L, nx[0], nx[1]);
  const res = $("nres"); res.hidden = false;
  res.innerHTML = '<div class="nst big">' + stars(st) + '</div><p>Рахунок: <b>' + score + '</b>' + (score > r[0] && r[0] ? " — новий рекорд!" : "") +
    '<br>Точність ' + acc + '% · помилок ' + errs + ' · у середньому ' + avg.toFixed(1).replace(".", ",") + ' с на ноту</p>' +
    (n && st < UNLOCK_STARS ? '<p class="msg">' + (lp ? "Щоб зарахувати вправу в урок" : "Щоб відкрити наступну вправу") + ', потрібно ' + UNLOCK_STARS + ' зірки.</p>' : "") +
    '<p><button class="btn ghost" id="nagain">Ще раз</button>' + (canNext ? ' <button class="btn" id="nnext">Наступна вправа</button>' : "") +
    (pract ? ' <button class="btn" id="nlesson">До уроку</button>' : "") + '</p>';
  if (pract) $("nlesson").onclick = () => leavePractice(true);
  $("nagain").onclick = () => { res.hidden = true; setSeq(); };
  if (canNext) $("nnext").onclick = () => { res.hidden = true; C = nx[0]; openEx(nx[1]); };
  non = false; $("nstart").textContent = "Старт";
  if (!n) fillSelect();
}

function clearBad() { bad = 0; clearTimeout(badT); wm = -1; wh = 0; }

function setSeq() {
  clearBad(); last = -1;
  if (mode === "n") {
    makeEx(); buildN(); $("nres").hidden = true;
    if (piano()) { non = false; $("nstart").textContent = "Старт"; }
  } else if (mode === "s") { makeScale(); buildN(); $("nres").hidden = true; }
  else { seq = PENTATONICS[sel][1].map(fromData); idx = 0; $("nres").hidden = true; }
  hold = 0; done = false; refresh();
}

/** Нота з частоти (звучна MIDI) або -1, якщо звук між нотами. */
function midiOf(f) { const x = 69 + 12 * Math.log(f / 440) / Math.LN2, m = Math.round(x); return Math.abs(x - m) < 0.35 ? m : -1; }

/** Позначити неправильну ноту (червона на ~0,9 с), pc — яку зіграли (0…11). */
function wrong(pc, it) {
  const was = bad; bad = 1; clearTimeout(badT);
  badT = setTimeout(() => { bad = 0; if (!done) refresh(); }, 900);
  if (!was || piano()) { noteBad(nameOf(it)); if (running()) { errs++; score -= 30; } drawStaff(); showHint(); }
  msg("Не та нота: це " + PC_NAMES[pc] + ", а треба " + nameOf(it));
}
/** Мікрофон: неправильна нота — 3 кадри поспіль та сама чужа нота. */
function checkWrong(f, it) {
  const m = midiOf(f), target = sMidi(it);
  // не та сама нота (у «Нотах» — будь-яка октава; у гамах іншу октаву ігноруємо, бо це часто обертон)
  // і не попередня нота, яка ще може дзвеніти
  if (m < 0 || (m - target + 1200) % 12 === 0 || (last >= 0 && (m - last + 1200) % 12 === 0)) { wh = 0; wm = -1; return; }
  wh = m === wm ? wh + 1 : 1; wm = m;
  if (wh >= 3) wrong(m % 12, it);
}
/** Правильно зіграна поточна нота. */
function correct(it) {
  hold = 0; clearBad(); last = sMidi(it); S.notes = (S.notes || 0) + 1; mark();
  if (running()) {
    const now = performance.now(), t = (now - t0) / 1000; t0 = now; times.push(t); score += notePts(t); noteOk(nameOf(it), t);
    pos++; if (pos >= exSeq.length) endEx(); else { buildN(); refresh(); }
  }
  else { noteOk(nameOf(it)); idx++; if (idx >= seq.length) { done = true; drawStaff(); showHint(); msg("Готово! Усе зіграно ✓"); setTimeout(setSeq, 2000); } else refresh(); }
}

/** Викликається спільним мікрофоном кожні 90 мс. */
function handlePitch(f) {
  if (!non || done || !(f > 0) || piano() || (mode === "n" && view !== "play")) return;
  const it = seq[idx], cents = 1200 * Math.log(f / (440 * Math.pow(2, (sMidi(it) - 69) / 12))) / Math.LN2;
  // у «Нотах» підходить та сама нота в будь-якій октаві; у гамах — саме ця
  const ok = mode === "n" ? (((cents % 1200) + 1200) % 1200 < 35 || ((cents % 1200) + 1200) % 1200 > 1165) : Math.abs(cents) < 35;
  hold = ok ? hold + 1 : 0;
  if (!ok) { checkWrong(f, it); return; }
  if (hold >= 3) correct(it);
}

function styleModes() {
  [].forEach.call($("sub").children, (b, i) => { b.className = MODES[i][0] === mode ? "btn" : "btn ghost"; });
  render();
}

function fillSelect() {
  const L = mode === "s" ? SCALES : mode === "p" ? PENTATONICS : null, e = $("sel");
  e.style.display = L ? "block" : "none"; e.innerHTML = "";
  if (L) L.forEach((x, i) => {
    const o = document.createElement("option"), r = mode === "s" && S.nex && S.nex["s." + x.name];
    o.value = i; o.textContent = mode === "s" ? x.name + (r ? "  " + stars(r[1]) : "") : x[0]; e.appendChild(o);
  });
  e.value = sel;
}

/** Перемикач «Ноти» / «Ритм». Те, що сховали, зупиняємо (мікрофон нот, звук ритму). */
function showPart(r) {
  $("tNotes").hidden = r; $("tRhythm").hidden = !r;
  $("tswN").setAttribute("aria-selected", !r); $("tswR").setAttribute("aria-selected", r);
  if (r) { if (non) $("nstart").click(); stopMic(); } else rhythm.stop();
}

function init() {
  $("tswN").onclick = () => showPart(false);
  $("tswR").onclick = () => showPart(true);
  rhythm.init();
  const sub = $("sub");
  MODES.forEach(m => {
    const b = document.createElement("button");
    b.textContent = m[1]; b.style.cssText = "flex:1;padding:10px 4px";
    b.onclick = () => { if (pract) leavePractice(false); if (mode === "n" && view === "play") stopEx(); mode = m[0]; sel = 0; seq = []; if (mode === "n") view = view === "play" ? "ex" : view; fillSelect(); if (mode !== "n") setSeq(); styleModes(); };
    sub.appendChild(b);
  });
  $("sel").onchange = function () { sel = +this.value; setSeq(); };
  $("nstart").onclick = () => {
    if (!non) {
      if (done && running()) setSeq(); // після завершення «Старт» починає вправу знову
      non = true; t0 = performance.now(); $("nstart").textContent = "Стоп"; refresh();
      if (!isListening()) {
        startMic();
        setTimeout(() => { if (!isListening() && non) msg("Мікрофон недоступний — перевірте дозвіл у браузері"); }, 1500);
      }
    } else { non = false; $("nstart").textContent = "Старт"; refresh(); }
  };
  $("nskip").onclick = setSeq;
  $("piano").addEventListener("pointerdown", ev => { const r = ev.target.closest("[data-pc]"); if (r) { ev.preventDefault(); pianoKey(+r.dataset.pc); } });
  $("nnav").onclick = ev => {
    const b = ev.target.closest("button"); if (!b || b.disabled) return;
    if (b.dataset.go) view = b.dataset.go;
    else if (b.dataset.l) { L = +b.dataset.l; view = "chapters"; }
    else if (b.dataset.c) { C = +b.dataset.c; view = "ex"; }
    else if (b.dataset.e) { openEx(+b.dataset.e); return; }
    render(); window.scrollTo(0, 0);
  };
  onStateReplaced(() => { if (mode === "n" && view !== "play") render(); });
  $("nh").onclick = () => { hint = !hint; showHint(); };
  onPitch(handlePitch);
  fillSelect(); styleModes(); if (mode !== "n") setSeq();
}

/* ---------- Вправи з уроків «Теорії» ---------- */
function practHead() {
  $("nhead").innerHTML = '<button class="nback" id="nbackL">← До уроку</button><div class="nk">Вправа з уроку</div><div class="nd">' + esc(pract.title) + '</div>';
  $("nbackL").onclick = () => leavePractice(true);
}
/** Вийти з вправи уроку; back — повернутися до уроку в «Теорії». */
function leavePractice(back) {
  const p = pract; if (!p) return;
  if (non) { non = false; $("nstart").textContent = "Старт"; }
  stopEx(); pract = null;
  if (mode === "n") view = "levels"; else $("nhead").hidden = true;
  render();
  if (back && p.back) p.back();
}
/** Відкрити вправу з уроку: p = {title, notes: [ступені] | scale: "назва гами" | penta: "назва пентатоніки", key: ключ прогресу, back()}.
 *  Ноти — випадкові з цього набору (30 нот), гама — звичайна гама з «Гам». */
export function practice(p) {
  if (pract) leavePractice(false);
  showPart(false);
  if (non) { non = false; $("nstart").textContent = "Старт"; }
  pract = p; hint = false;
  if (p.penta) {
    mode = "p"; sel = Math.max(0, PENTATONICS.findIndex(x => x[0] === p.penta));
    fillSelect(); styleModes(); setSeq(); practHead(); $("nhead").hidden = false;
  } else if (p.scale) {
    mode = "s"; sel = Math.max(0, SCALES.findIndex(x => x.name === p.scale));
    fillSelect(); styleModes(); setSeq(); practHead(); $("nhead").hidden = false;
  } else {
    p.ex = {t: "rev", c: "g", pool: p.notes}; p.len = p.len || 30;
    mode = "n"; fillSelect(); styleModes(); openEx(0);
  }
}

export default {id: "notes", title: "Тренажер", html, init};
