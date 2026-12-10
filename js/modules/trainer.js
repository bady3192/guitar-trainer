// Розділ «Тренажер» із двома підрозділами: «Ноти» (ноти, гами, пентатоніка; дані —
// у js/data/trainer.js) і «Ритм» (окремий файл js/modules/rhythm.js).
// Залежність: бере висоту звуку зі спільного мікрофона core/pitch.js
// (того самого, що й Тюнер), і за потреби сам його вмикає.
import {$} from "../core/dom.js";
import {S, mark, onStateReplaced} from "../core/state.js";
import {onPitch, startMic, stopMic, isListening} from "../core/pitch.js";
import rhythm from "./rhythm.js";
import {NOTES, SCALES, PENTATONICS, NOTE_NAMES, STRING_NAMES, PC_NAMES, LEVELS, EX_LEN, NEW_SHARE, UNLOCK_STARS} from "../data/trainer.js";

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
<div id="nres" class="nres" hidden></div>
<p><button class="btn" id="nstart">Старт</button> <button class="btn ghost" id="nskip">Спочатку</button> <button class="btn ghost" id="nh">Підказка</button></p>
</div>
</div>
<p class="msg">Гітарні ноти записують на октаву вище, ніж вони звучать. Зелені ноти вже зіграні, жовта — та, яку грати зараз, сірі — наступні. Якщо зіграти не ту ноту, вона стане червоною. У вправі 100 нот. Рахунок залежить від швидкості (до 100 балів за ноту, найбільше — якщо зіграти за 1,5 с) і помилок (−30 за кожну). Наступна вправа відкривається, коли маєте 3 зірки. У гамах і пентатоніці грайте ноти по порядку, зліва направо.</p>
</div>
<div id="tRhythm" hidden>${rhythm.html}</div>`;

const MODES = [["n", "Ноти"], ["s", "Гами"], ["p", "Пентатоніка"]];
// mode: "n" ноти, "s" гами, "p" пентатоніка; seq — поточні ноти; idx — яку грати; non — чи слухаємо
let mode = "n", sel = 0, seq = [], idx = 0, hint = false, hold = 0, done = false, non = false;
// Режим «Ноти»: Рівень → Глава → Вправа. view — що показано: "levels" | "chapters" | "ex" | "play";
// L, C, E — вибрані рівень, глава, вправа; exSeq — 100 нот вправи, pos — яку грати,
// errs — помилки, score — рахунок, t0 — коли поточна нота стала поточною (для швидкості).
// На нотоносці до 3 зіграних, поточна і 3 наступні.
const PREV = 3, AHEAD = 3;
let view = "levels", L = 0, C = 0, E = 0, exSeq = [], pos = 0, errs = 0, score = 0, t0 = 0, times = [];
// Неправильна нота: wm — яку чуємо, wh — скільки кадрів поспіль, bad — до якого часу червоне
let wm = -1, wh = 0, bad = 0, badT = 0, last = -1;

/** Позиція ноти на нотоносці (0 = нижня лінія Мі). */
function dn(m) { const i = {0:0,2:1,4:2,5:3,7:4,9:5,11:6}[m % 12]; return (Math.floor(m / 12) - 5) * 7 + i - 2; }
function geo() {
  // у «Нотах» поточна нота завжди на тому самому місці (4-та з 7)
  if (mode === "n") return {x0: 95 + (PREV - idx) * 28, dx: 28};
  const n = seq.length; return n > 1 ? {x0: 95, dx: Math.min(28, 190 / (n - 1))} : {x0: 170, dx: 0}; }
function col(k) {
  if (k === idx && bad && !done) return "var(--bad)";
  return seq.length > 1 ? (k < idx ? "var(--ok)" : k === idx ? "var(--acc)" : "var(--mute)") : (done ? "var(--ok)" : "currentColor");
}
function led(x, y) { return '<line x1="' + (x - 12) + '" x2="' + (x + 12) + '" y1="' + y + '" y2="' + y + '" stroke="currentColor" opacity=".7"/>'; }

function drawStaff() {
  const g = geo(); let s = '', i;
  for (i = 0; i < 5; i++) s += '<line x1="10" x2="290" y1="' + (40 + i * 10) + '" y2="' + (40 + i * 10) + '" stroke="currentColor" opacity=".7"/>';
  s += '<text x="14" y="82" font-size="62" fill="currentColor" font-family="Noto Music,Segoe UI Symbol,serif">𝄞</text>';
  seq.forEach((it, k) => {
    const d = dn(it[0]), y = 80 - d * 5, x = g.x0 + k * g.dx, c = col(k), st = 'style="fill:' + c + ';stroke:' + c + '"';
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
  if (!hint || !seq.length) { h.innerHTML = ""; return; }
  const g = geo(), cu = seq[Math.min(idx, seq.length - 1)];
  let s = '<svg viewBox="0 0 300 90" role="img" aria-label="Табулатура" style="width:100%;max-width:360px">', i;
  for (i = 0; i < 6; i++) s += '<line x1="40" x2="290" y1="' + (10 + i * 14) + '" y2="' + (10 + i * 14) + '" stroke="currentColor" opacity=".7"/>';
  s += '<g font-size="15" font-weight="700" fill="currentColor"><text x="12" y="34">T</text><text x="12" y="52">A</text><text x="12" y="70">B</text></g>';
  seq.forEach((it, k) => {
    const y = 10 + (it[1] - 1) * 14, x = g.x0 + k * g.dx, c = seq.length > 1 ? col(k) : (done ? "var(--ok)" : "var(--acc)");
    s += '<rect x="' + (x - 8) + '" y="' + (y - 8) + '" width="16" height="16" style="fill:var(--panel)"/><text x="' + x + '" y="' + (y + 6) + '" text-anchor="middle" font-size="15" font-weight="700" style="fill:' + c + '">' + it[2] + '</text>';
  });
  h.innerHTML = s + '</svg><div class="msg">' + NOTE_NAMES[cu[0] % 12] + " — " + STRING_NAMES[cu[1]] + " струна, " + (cu[2] ? cu[2] + "-й лад" : "відкрита") + '</div>';
}

function msg(t) { $("nmsg").textContent = t; }
function refresh() {
  drawStaff(); showHint();
  msg(!non ? "Натисніть «Старт»" : mode === "n" ? "Нота " + (pos + 1) + " з " + EX_LEN + " · помилок " + errs + " · рахунок " + Math.max(0, score) : seq.length > 1 ? "Грайте ноти по порядку: " + Math.min(idx + 1, seq.length) + " з " + seq.length : "Зіграйте цю ноту");
}

/* ---------- Вправи: дані, прогрес, відкриття ---------- */
const ORD_F = ["першій", "другій", "третій", "четвертій", "п'ятій"], ORD_M = ["першому", "другому", "третьому", "четвертому"];
/** Де нота на нотоносці, словами. */
function where(m) {
  const d = dn(m);
  if (d >= 0 && d <= 8) return d % 2 ? "на " + ORD_M[(d - 1) / 2] + " проміжку" : "на " + ORD_F[d / 2] + " лінії";
  if (d === -1) return "під першою лінією";
  if (d === 9) return "над п'ятою лінією";
  const below = d < 0, k = below ? Math.floor((-d) / 2) : Math.floor((d - 8) / 2), side = below ? " під нотоносцем" : " над нотоносцем";
  return ((below ? -d : d) % 2 === 0 ? "на " + ORD_F[k - 1] + " додатковій лінії" : (below ? "під " : "над ") + ["першою", "другою"][k - 1] + " додатковою лінією") + side;
}
function nm(m) { return NOTE_NAMES[m % 12] + " " + where(m); }
function exList(l) { const a = []; LEVELS[l].chapters.forEach((c, ci) => c.ex.forEach((x, ei) => a.push([ci, ei]))); return a; }
function key(l, c, e) { return (l + 1) + "." + (c + 1) + "." + (e + 1); }
function rec(l, c, e) { return (S.nex && S.nex[key(l, c, e)]) || [0, 0]; }
/** Ноти вправи: усі нові ноти рівня до цієї вправи включно. */
function poolOf(l, c, e) {
  const a = []; LEVELS[l].chapters.some((ch, ci) => ch.ex.some((x, ei) => { a.push(...x); return ci === c && ei === e; }) || ci === c);
  return a;
}
function descOf(l, c, e) {
  const x = LEVELS[l].chapters[c].ex[e];
  if (!x.length) return "Усі попередні ноти.";
  return (x.length > 1 ? "Ноти: " + x.map(nm).join(" та ") : "Нова нота: " + nm(x[0])) + ".";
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

/** 100 нот вправи: нова нота — приблизно NEW_SHARE, без двох однакових поспіль. */
function makeEx() {
  const all = poolOf(L, C, E), nw = LEVELS[L].chapters[C].ex[E];
  const pick = a => { const m = a[Math.floor(Math.random() * a.length)]; return NOTES.find(n => n[0] === m); };
  exSeq = [];
  for (let i = 0; i < EX_LEN; i++) {
    let it, k = 0;
    do { it = pick(nw.length && all.length > nw.length && Math.random() < NEW_SHARE ? nw : all); } while (it === exSeq[i - 1] && ++k < 20);
    exSeq.push(it);
  }
  pos = 0; errs = 0; score = 0; times = []; t0 = performance.now();
}
/** Вікно на нотоносці: до 3 зіграних, поточна, 3 наступні. */
function buildN() { const a = Math.max(0, pos - PREV); seq = exSeq.slice(a, pos + AHEAD + 1); idx = pos - a; }

/* ---------- Списки: рівні, глави, вправи ---------- */
function item(cls, attrs, inner) { return '<button class="nitem ' + cls + '" ' + attrs + '>' + inner + '</button>'; }
function render() {
  const nav = $("nnav"), playing = mode === "n" && view === "play";
  nav.hidden = mode !== "n" || playing; $("nplay").hidden = mode === "n" && !playing;
  $("nhead").hidden = !playing;
  if (mode !== "n") return;
  let h = "";
  if (view === "levels") {
    h = '<h3 class="th">Рівні</h3>' + LEVELS.map((lv, l) => item("", lv.chapters.length ? 'data-l="' + l + '"' : "disabled",
      '<b class="nt">' + esc(lv.name) + '</b><span class="nd">' + esc(lv.desc) + '</span>' + (lv.chapters.length ? bar(levelPct(l)) : ""))).join("");
  } else if (view === "chapters") {
    h = '<button class="nback" data-go="levels">← Рівні</button><h3 class="th">' + esc(LEVELS[L].name) + '</h3>' +
      LEVELS[L].chapters.map((ch, c) => item("", 'data-c="' + c + '"', '<span class="nk">Глава ' + (c + 1) + '</span><b class="nt">' + esc(ch.name) + '</b>' + bar(chapterPct(L, c)))).join("");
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
  render(); setSeq();
}
function stopEx() { if (non) { non = false; $("nstart").textContent = "Старт"; } done = true; $("nres").hidden = true; }

/** Кінець вправи: зберегти найкращий результат, показати підсумок. */
function endEx() {
  done = true; buildN(); drawStaff(); showHint();
  score = Math.max(0, score);
  const st = starsOf(score), r = rec(L, C, E), avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;
  S.nex = S.nex || {}; S.nex[key(L, C, E)] = [Math.max(r[0], score), Math.max(r[1], st)]; mark();
  const acc = Math.round(100 * EX_LEN / (EX_LEN + errs));
  msg("Вправу завершено!");
  const all = exList(L), i = all.findIndex(x => x[0] === C && x[1] === E), nx = all[i + 1], canNext = nx && isOpen(L, nx[0], nx[1]);
  const res = $("nres"); res.hidden = false;
  res.innerHTML = '<div class="nst big">' + stars(st) + '</div><p>Рахунок: <b>' + score + '</b>' + (score > r[0] && r[0] ? " — новий рекорд!" : "") +
    '<br>Точність ' + acc + '% · помилок ' + errs + ' · у середньому ' + avg.toFixed(1).replace(".", ",") + ' с на ноту</p>' +
    (st < UNLOCK_STARS ? '<p class="msg">Щоб відкрити наступну вправу, потрібно ' + UNLOCK_STARS + ' зірки.</p>' : "") +
    '<p><button class="btn ghost" id="nagain">Ще раз</button>' + (canNext ? ' <button class="btn" id="nnext">Наступна вправа</button>' : "") + '</p>';
  $("nagain").onclick = () => { res.hidden = true; setSeq(); };
  if (canNext) $("nnext").onclick = () => { res.hidden = true; C = nx[0]; openEx(nx[1]); };
  non = false; $("nstart").textContent = "Старт";
}

function clearBad() { bad = 0; clearTimeout(badT); wm = -1; wh = 0; }

function setSeq() {
  clearBad(); last = -1;
  if (mode === "n") {
    makeEx(); buildN(); $("nres").hidden = true;
  } else { seq = (mode === "s" ? SCALES : PENTATONICS)[sel][1]; idx = 0; }
  hold = 0; done = false; refresh();
}

/** Нота з частоти (звучна MIDI) або -1, якщо звук між нотами. */
function midiOf(f) { const x = 69 + 12 * Math.log(f / 440) / Math.LN2, m = Math.round(x); return Math.abs(x - m) < 0.35 ? m : -1; }

/** Чи це неправильна нота (3 кадри поспіль та сама чужа нота). */
function checkWrong(f, target) {
  const m = midiOf(f);
  // не та сама нота (у «Нотах» — будь-яка октава; у гамах іншу октаву ігноруємо, бо це часто обертон)
  // і не попередня нота, яка ще може дзвеніти
  if (m < 0 || (m - target + 1200) % 12 === 0 || (last >= 0 && (m - last + 1200) % 12 === 0)) { wh = 0; wm = -1; return; }
  wh = m === wm ? wh + 1 : 1; wm = m;
  if (wh < 3) return;
  const was = bad; bad = 1; clearTimeout(badT);
  badT = setTimeout(() => { bad = 0; if (!done) refresh(); }, 900);
  if (!was) { if (mode === "n") { errs++; score -= 30; } drawStaff(); showHint(); }
  msg("Не та нота: це " + PC_NAMES[m % 12] + ", а треба " + NOTE_NAMES[target % 12]);
}

/** Викликається спільним мікрофоном кожні 90 мс. */
function handlePitch(f) {
  if (!non || done || !(f > 0)) return;
  const it = seq[idx], t = 440 * Math.pow(2, (it[0] - 81) / 12), cands = mode === "n" ? [t, t * 2, t / 2] : [t];
  let ok = false;
  cands.forEach(x => { if (Math.abs(1200 * Math.log(f / x) / Math.LN2) < 35) ok = true; });
  hold = ok ? hold + 1 : 0;
  if (!ok) { checkWrong(f, it[0] - 12); return; }
  if (hold < 3) return;
  hold = 0; clearBad(); last = it[0] - 12; S.notes = (S.notes || 0) + 1; mark();
  if (mode === "n") {
    const now = performance.now(), t = (now - t0) / 1000; t0 = now; times.push(t); score += notePts(t);
    pos++; if (pos >= EX_LEN) endEx(); else { buildN(); refresh(); }
  }
  else { idx++; if (idx >= seq.length) { done = true; drawStaff(); showHint(); msg("Готово! Усе зіграно ✓"); setTimeout(setSeq, 2000); } else refresh(); }
}

function styleModes() {
  [].forEach.call($("sub").children, (b, i) => { b.className = MODES[i][0] === mode ? "btn" : "btn ghost"; });
  render();
}

function fillSelect() {
  const L = mode === "s" ? SCALES : mode === "p" ? PENTATONICS : null, e = $("sel");
  e.style.display = L ? "block" : "none"; e.innerHTML = "";
  if (L) L.forEach((x, i) => { const o = document.createElement("option"); o.value = i; o.textContent = x[0]; e.appendChild(o); });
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
    b.onclick = () => { if (mode === "n" && view === "play") stopEx(); mode = m[0]; sel = 0; seq = []; if (mode === "n") view = view === "play" ? "ex" : view; fillSelect(); if (mode !== "n") setSeq(); styleModes(); };
    sub.appendChild(b);
  });
  $("sel").onchange = function () { sel = +this.value; setSeq(); };
  $("nstart").onclick = () => {
    if (!non) {
      if (done && mode === "n") setSeq(); // після завершення «Старт» починає вправу знову
      non = true; t0 = performance.now(); $("nstart").textContent = "Стоп"; refresh();
      if (!isListening()) {
        startMic();
        setTimeout(() => { if (!isListening() && non) msg("Мікрофон недоступний — перевірте дозвіл у браузері"); }, 1500);
      }
    } else { non = false; $("nstart").textContent = "Старт"; refresh(); }
  };
  $("nskip").onclick = setSeq;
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

export default {id: "notes", title: "Тренажер", html, init};
