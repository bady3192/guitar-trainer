// Розділ «Тренажер» із двома підрозділами: «Ноти» (ноти, гами, пентатоніка; дані —
// у js/data/trainer.js) і «Ритм» (окремий файл js/modules/rhythm.js).
// Залежність: бере висоту звуку зі спільного мікрофона core/pitch.js
// (того самого, що й Тюнер), і за потреби сам його вмикає.
import {$} from "../core/dom.js";
import {S, mark, onStateReplaced} from "../core/state.js";
import {onPitch, startMic, stopMic, isListening} from "../core/pitch.js";
import rhythm from "./rhythm.js";
import {NOTES, SCALES, PENTATONICS, NOTE_NAMES, STRING_NAMES, PC_NAMES, SECTIONS, LEVEL_LEN, PASS_ERRORS} from "../data/trainer.js";

const html = `
<div class="tsw" role="tablist" aria-label="Підрозділ тренажера"><button role="tab" id="tswN" aria-selected="true">Тренажер нот</button><button role="tab" id="tswR" aria-selected="false">Тренажер ритму</button></div>
<div id="tNotes">
<div id="sub" style="display:flex;gap:6px;margin-bottom:10px"></div>
<select id="sel" class="sel" aria-label="Вибір гами" style="display:none"></select>
<div id="nlvbox"><select id="nsec" class="sel" aria-label="Розділ"></select>
<div id="nlev" class="nlev" role="group" aria-label="Рівень"></div>
<p id="nlvinfo" class="msg" style="margin:4px 0 10px"></p></div>
<div class="card center">
<svg id="staff" viewBox="0 0 300 130" role="img" aria-label="Нотний стан" style="width:100%;max-width:360px"></svg>
<p id="nmsg" class="msg">Натисніть «Старт» і зіграйте ноту на гітарі</p>
<div id="nhint" style="min-height:24px;margin:0"></div>
<p><button class="btn" id="nstart">Старт</button> <button class="btn ghost" id="nskip">Спочатку</button> <button class="btn ghost" id="nh">Підказка</button></p>
</div>
<p class="msg">Гітарні ноти записують на октаву вище, ніж вони звучать. Зелені ноти вже зіграні, жовта — та, яку грати зараз, сірі — наступні. Якщо зіграти не ту ноту, вона стане червоною. Рівень — це 10 нот; його пройдено, якщо помилок не більше двох, і тоді відкривається наступний. У гамах і пентатоніці грайте ноти по порядку, зліва направо.</p>
</div>
<div id="tRhythm" hidden>${rhythm.html}</div>`;

const MODES = [["n", "Ноти"], ["s", "Гами"], ["p", "Пентатоніка"]];
// mode: "n" ноти, "s" гами, "p" пентатоніка; seq — поточні ноти; idx — яку грати; non — чи слухаємо
let mode = "n", sel = 0, seq = [], idx = 0, hint = false, hold = 0, done = false, non = false;
// Режим «Ноти» (рівні): sec/lev — розділ і рівень, lvSeq — 10 нот рівня, pos — яку грати,
// errs — помилки. На екрані до 3 зіграних, поточна і 3 наступні.
const PREV = 3, AHEAD = 3;
let sec = 0, lev = 0, lvSeq = [], pos = 0, errs = 0;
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
  msg(!non ? "Натисніть «Старт»" : mode === "n" ? "Рівень " + (lev + 1) + " · нота " + (pos + 1) + " з " + LEVEL_LEN + " · помилок " + errs : seq.length > 1 ? "Грайте ноти по порядку: " + Math.min(idx + 1, seq.length) + " з " + seq.length : "Зіграйте цю ноту");
}

/** Скільки рівнів розділу пройдено (S.nlev = {"1": 3, ...}). */
function passed(i) { return (S.nlev && S.nlev[i + 1]) || 0; }
/** Рівні, які можна вибрати: пройдені й наступний. */
function openN(i) { return Math.min(passed(i) + 1, SECTIONS[i][1].length); }

/** 10 випадкових нот рівня, без двох однакових поспіль. */
function makeLevel() {
  const set = SECTIONS[sec][1][lev], pool = NOTES.filter(n => set.indexOf(n[0]) >= 0);
  lvSeq = [];
  for (let i = 0; i < LEVEL_LEN; i++) { let it; do { it = pool[Math.floor(Math.random() * pool.length)]; } while (it === lvSeq[i - 1]); lvSeq.push(it); }
  pos = 0; errs = 0;
}
/** Вікно на нотоносці: до 3 зіграних, поточна, 3 наступні. */
function buildN() { const a = Math.max(0, pos - PREV); seq = lvSeq.slice(a, pos + AHEAD + 1); idx = pos - a; }

/** Розділи й кнопки рівнів. */
function drawLevels() {
  const e = $("nsec"); e.innerHTML = "";
  SECTIONS.forEach((x, i) => {
    const o = document.createElement("option"); o.value = i; o.disabled = !x[1].length;
    o.textContent = x[0] + (x[1].length ? " (" + passed(i) + "/" + x[1].length + ")" : " — скоро"); e.appendChild(o);
  });
  e.value = sec;
  const b = $("nlev"), L = SECTIONS[sec][1], op = openN(sec); b.innerHTML = "";
  L.forEach((set, i) => {
    const x = document.createElement("button");
    x.textContent = i < passed(sec) ? (i + 1) + "✓" : i + 1;
    x.className = (i === lev ? "on " : "") + (i < passed(sec) ? "ok" : "");
    x.disabled = i >= op; x.setAttribute("aria-pressed", i === lev);
    x.setAttribute("aria-label", "Рівень " + (i + 1) + (i < passed(sec) ? ", пройдено" : i >= op ? ", закрито" : ""));
    x.onclick = () => { lev = i; setSeq(); };
    b.appendChild(x);
  });
  const set = L[lev] || [];
  $("nlvinfo").textContent = "Ноти рівня: " + set.map(m => NOTE_NAMES[m % 12]).filter((x, i, a) => a.indexOf(x) === i).join(", ");
}

/** Кінець рівня: зберегти результат і перейти далі (або повторити). */
function endLevel() {
  done = true; buildN(); drawStaff(); showHint();
  if (errs <= PASS_ERRORS) {
    S.nlev = S.nlev || {}; S.nlev[sec + 1] = Math.max(passed(sec), lev + 1); mark(); drawLevels();
    const fin = lev + 1 >= SECTIONS[sec][1].length;
    msg("Рівень " + (lev + 1) + " пройдено! ✓ Помилок: " + errs + (fin ? ". Розділ завершено!" : ""));
    setTimeout(() => { if (!fin) lev++; setSeq(); }, 2200);
  } else {
    msg("Помилок " + errs + " — треба не більше " + PASS_ERRORS + ". Спробуйте ще раз");
    setTimeout(setSeq, 2500);
  }
}

function clearBad() { bad = 0; clearTimeout(badT); wm = -1; wh = 0; }

function setSeq() {
  clearBad(); last = -1;
  if (mode === "n") {
    lev = Math.min(lev, openN(sec) - 1); makeLevel(); buildN(); drawLevels();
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
  if (!was) { if (mode === "n") errs++; drawStaff(); showHint(); }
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
  if (mode === "n") { pos++; if (pos >= LEVEL_LEN) endLevel(); else { buildN(); refresh(); } }
  else { idx++; if (idx >= seq.length) { done = true; drawStaff(); showHint(); msg("Готово! Усе зіграно ✓"); setTimeout(setSeq, 2000); } else refresh(); }
}

function styleModes() {
  [].forEach.call($("sub").children, (b, i) => { b.className = MODES[i][0] === mode ? "btn" : "btn ghost"; });
  $("nlvbox").style.display = mode === "n" ? "" : "none";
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
    b.onclick = () => { mode = m[0]; sel = 0; seq = []; fillSelect(); setSeq(); styleModes(); };
    sub.appendChild(b);
  });
  $("sel").onchange = function () { sel = +this.value; setSeq(); };
  $("nstart").onclick = () => {
    if (!non) {
      non = true; $("nstart").textContent = "Стоп"; refresh();
      if (!isListening()) {
        startMic();
        setTimeout(() => { if (!isListening() && non) msg("Мікрофон недоступний — перевірте дозвіл у браузері"); }, 1500);
      }
    } else { non = false; $("nstart").textContent = "Старт"; refresh(); }
  };
  $("nskip").onclick = setSeq;
  $("nsec").onchange = function () { sec = +this.value; lev = openN(sec) - 1; setSeq(); };
  onStateReplaced(() => { if (mode === "n" && !non) setSeq(); });
  $("nh").onclick = () => { hint = !hint; showHint(); };
  onPitch(handlePitch);
  fillSelect(); styleModes(); setSeq();
}

export default {id: "notes", title: "Тренажер", html, init};
