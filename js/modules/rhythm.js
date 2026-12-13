// Підрозділ «Ритм» у вкладці «Тренажер»: клацання метронома + удари в такт.
// Показує, наскільки рано чи пізно був кожен удар, і загальну точність.
// Не окрема вкладка: його розмітку й init() підключає js/modules/trainer.js.
// Дані й числа — у data/rhythm.js.
//
// Два способи вводу (вибір зберігається на пристрої, localStorage "gt1-rin"):
//  * «Дотик» — дві панелі (ліва й права) або клавіші ← → (F J). Час натискання переводимо в час
//    AudioContext через getOutputTimestamp(): він каже, який момент звуку саме зараз лунає з
//    динаміка, тож затримку виводу браузер враховує сам. Решту знімає калібрування або повзунок.
//  * «Мікрофон» — оплески або удари по струні; удари шукає core/onset.js (AudioWorklet, точний
//    час удару) у своєму AudioContext, і клацання звучать у ньому ж — один годинник. Затримка тут
//    інша (вивід + вхід звуку), тож калібрування й ручна затримка в мікрофона свої.
// Калібрування й ручна затримка зберігаються на пристрої окремо від прогресу й не синхронізуються:
//   дотик — "gt1-rcal", "gt1-tlat"; мікрофон — "gt1-rcalm", "gt1-mlat", чутливість "gt1-msens".
import {$} from "../core/dom.js";
import {mark} from "../core/state.js";
import {rhythmHit} from "../core/stats.js";
import {startOnsets, stopOnsets, onOnset, onLevel, onStatus, setThreshold, setMask, noteClick, resumeAudio, ctx} from "../core/onset.js";
import {gearButton, settingsDialog, initSettings} from "../core/settings.js";
import {BPM, BEATS, GRADES, MISS_TEXT, WINDOW, HISTORY, CAL, MIC_CAL, MIC_DEFAULT} from "../data/rhythm.js";

const html = `
<div class="tsw rin" role="radiogroup" aria-label="Як відбивати ритм"><button type="button" role="radio" id="rinT" aria-checked="true">👆 Дотик</button><button type="button" role="radio" id="rinM" aria-checked="false">🎤 Мікрофон</button></div>
<div class="card center">
${gearButton("rset", "Калібрування й затримка")}
<div class="big rbig" id="roff">—</div>
<p class="msg" id="rmsg" style="margin-top:0"></p>
<div class="rbar" id="rbar" aria-hidden="true"><i></i><span>рано</span><span>пізно</span></div>
<div class="rdots" id="rdots"></div>
<div class="rpads" id="rpads">
<button type="button" class="rpad" id="rpadL" aria-label="Ліва панель">Л</button>
<button type="button" class="rpad" id="rpadR" aria-label="Права панель">П</button>
</div>
<div class="rstats">
<div><b id="racc">—</b>точність</div>
<div class="perfect"><b id="rnp">0</b>точно</div>
<div class="good"><b id="rng">0</b>добре</div>
<div class="miss"><b id="rnm">0</b>мимо</div>
</div>
<div class="rstreak"><div><b id="rstreak">0</b>серія точних</div><div><b id="rbest">0</b>найкраща в сесії</div></div>
<div class="rtempo"><button class="btn ghost" id="rbm" aria-label="Повільніше">−</button><div><b id="rbpmv">70</b> уд/хв</div><button class="btn ghost" id="rbp" aria-label="Швидше">+</button></div>
<input type="range" id="rbpm" aria-label="Темп">
<p><button class="btn" id="rgo">Старт</button></p>
</div>
${settingsDialog("rdlg", "Калібрування й затримка", `
<p class="msg" id="rcalmsg"></p>
<div id="rmic" hidden>
<div class="rsens">Сила удару (риска — поріг)</div>
<div class="rlevel" aria-hidden="true"><i id="rlvl"></i><b id="rthr"></b></div>
<label class="rsens">Чутливість <input type="range" id="rsens" min="-5" max="5" step="1" value="0"></label>
</div>
<label class="rsens">Затримка: <b id="rlatv">—</b> <input type="range" id="rlat" min="-500" max="500" step="1" value="0" aria-label="Затримка, мс"></label>
<div class="rscale" aria-hidden="true"><span>−500</span><span>0</span><span>+500</span></div>
<p class="msg" style="margin:0">Якщо удари точно в такт показує як «пізно» — збільште затримку, якщо «рано» — зменште.</p>
<p><button class="btn ghost" id="rcal">Калібрувати</button> <button class="btn ghost" id="rlatreset">Скинути затримку</button></p>`)}
<p class="msg" id="rhelp"></p>`;

const TEXT = {
  touch: {
    idle: "Натисніть «Старт» і торкайтеся панелей у такт клацанню",
    go: "Торкайтеся в такт!",
    help: "Перший такт — відлік, його не рахуємо. Торкайтеся будь-якої панелі; можна чергувати руки. На комп'ютері — клавіші ← і → (або F і J).",
  },
  mic: {
    idle: "Натисніть «Старт» і плескайте або вдаряйте по струні в такт клацанню",
    go: "Грайте в такт!",
    help: "Перший такт — відлік, його не рахуємо. Плескайте або вдаряйте по струні (можна по приглушеній) — різко й коротко. У навушниках найточніше; якщо клацання грає з динаміка, спершу відкалібруйте. Калібрування й затримка для мікрофона окремі від дотику.",
  },
};

const STATUS_TEXT = {
  requesting: () => "Запитую доступ до мікрофона…",
  unsupported: () => "Цей екран не має доступу до мікрофона. Відкрийте сторінку напряму в браузері Chrome або оберіть «Дотик».",
  silent: () => "Мікрофон увімкнено, але звук не надходить. Торкніться екрана; якщо не допоможе — закрийте інші застосунки з мікрофоном і перезавантажте сторінку.",
  error: name => "Мікрофон недоступний (" + name + "). Дозвольте його в налаштуваннях браузера або оберіть «Дотик».",
};

// Спосіб вводу: "touch" або "mic".
const IN_KEY = "gt1-rin";
let input = "touch";
try { if (localStorage.getItem(IN_KEY) === "mic") input = "mic"; } catch (e) {}

// Калібрування й ручна затримка — окремі для дотику й мікрофона.
// v: дотик 5 (натискання; старі мікрофонні калібрування v4 не підходять), мікрофон 6 (новий детектор).
const STORE = {touch: {cal: "gt1-rcal", lat: "gt1-tlat", v: 5}, mic: {cal: "gt1-rcalm", lat: "gt1-mlat", v: 6}};
const LAT_MAX = 500;
function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
function store(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
const cals = {}, lats = {};
for (const m in STORE) {
  const c = load(STORE[m].cal), l = load(STORE[m].lat);
  cals[m] = c && c.v === STORE[m].v ? c : null;   // {lat: мс, diag, t, v, …} або null
  lats[m] = typeof l === "number" ? l : null;     // ручна затримка, мс (−500…+500); null — беремо виміряну
}
try { localStorage.removeItem("gt1-rlat"); } catch (e) {} // ключ старої мікрофонної версії (PR #9)
const cal = () => cals[input];
function saveCal() { store(STORE[input].cal, cals[input]); }
function saveLat() { store(STORE[input].lat, lats[input]); }
/** Затримка, мс, яку віднімаємо від часу удару: ручна, інакше виміряна, інакше null. */
function latMs() { const c = cal(), l = lats[input]; return l !== null ? l : c ? c.lat : null; }
function showLat() {
  const v = latMs(), r = $("rlat"), c = cal(), l = lats[input];
  r.value = v === null ? 0 : Math.max(-LAT_MAX, Math.min(LAT_MAX, v));
  $("rlatv").textContent = v === null ? (input === "mic" ? "не виміряна" : "0 мс (не виміряна)") : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v) + " мс" + (l !== null && c && l !== c.lat ? " (вручну, виміряно " + c.lat + ")" : l !== null ? " (вручну)" : " (виміряно)");
  $("rlatreset").disabled = l === null;
}

// Мікрофон: чутливість −5…+5 (повзунок) зсуває поріг сили удару.
let sens = 0;
try { sens = +localStorage.getItem("gt1-msens") || 0; } catch (e) {}
function micThr() { return (cals.mic ? cals.mic.thr : MIC_DEFAULT.thr) * Math.pow(2, -sens / 2.5); }
function micGate() { return cals.mic ? cals.mic.gate : MIC_DEFAULT.gate; }
let liveThr = null;       // поріг, що зараз діє в детекторі (під час калібрування — тимчасовий)
function applyThr(v, gate) { liveThr = v; setThreshold(v, gate); drawThr(); }
// Шкала індикатора: сила удару 0…30 (дБ потоку)
function pos(f) { return Math.max(0, Math.min(100, f / 30 * 100)); }
function drawThr() { $("rthr").style.left = pos(liveThr === null ? micThr() : liveThr) + "%"; }

let bpm = BPM.start;
// mode: "" — нічого, "run" — вправа, "cal" — калібрування
let mode = "", ac = null, micAc = false, startT = 0, timer = 0, nextT = 0, beat = 0, beats = [], hist = [], n = {p: 0, g: 0, m: 0}, streak = 0, bestStreak = 0, lat = 0;
let dlg = null, calHidDlg = false; // віконце налаштувань; true — сховали його на час калібрування
let calData = null, calTimers = [], want = ""; // want: яка кнопка вмикала мікрофон
const ms = s => Math.round(s * 1000);

// ---------- звук і час ----------
/** AudioContext створюємо з натискання кнопки (вимога браузерів до звуку). Для мікрофона —
 *  той, що створив core/onset.js (спершу мікрофон, потім контекст — інакше iPhone дає тишу).
 *  Повертає Promise; відхиляється, якщо мікрофон недоступний (пояснення показує onStatus). */
function audio() {
  if (input === "mic") {
    if (ac && !micAc) { ac.close(); ac = null; }
    return startOnsets().then(() => { ac = ctx(); micAc = true; resumeAudio(); return ac; });
  }
  if (ac && micAc) closeAudio();
  if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; ac = new AC({latencyHint: "interactive"}); micAc = false; }
  if (ac.state !== "running") ac.resume().catch(() => {});
  return Promise.resolve(ac);
}
function closeAudio() {
  if (micAc) { stopOnsets(); $("rlvl").style.width = "0"; } else if (ac) ac.close();
  ac = null; micAc = false;
}

/** Час AudioContext, який лунав з динаміка в момент натискання (timeStamp події). */
function tapTime(stamp) {
  const now = performance.now(), ts = ac.getOutputTimestamp ? ac.getOutputTimestamp() : null;
  if (ts && ts.contextTime > 0 && ts.performanceTime > 0) return ts.contextTime + (stamp - ts.performanceTime) / 1000;
  // Запасний шлях: поточний час мінус затримка виводу, про яку знає браузер.
  return ac.currentTime - (now - stamp) / 1000 - (ac.outputLatency || ac.baseLatency || 0);
}

// Клацання: 1000 Гц, на першу долю 1500 Гц (детектор мікрофона ці частоти не слухає — див.
// CLICK_F в core/onset-worklet.js). Для мікрофона воно починається не стрибком, а за 4 мс:
// різкий початок «розмазується» по всіх частотах і в мікрофоні схожий на удар.
function click(t, accent) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = accent ? 1500 : 1000;
  if (micAc) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.054); noteClick(t); }
  else { g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); }
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.065);
}
// Кружечок долі загоряється, коли клацання чути (з урахуванням затримки виводу).
function flash(t, k, red) {
  const d = t - ac.currentTime + (ac.outputLatency || 0), dots = $("rdots");
  setTimeout(() => {
    if (mode) [].forEach.call(dots.children, (x, i) => { x.classList.toggle("beat", i === k); x.classList.toggle("red", i === k && !!red); });
  }, Math.max(0, d * 1000));
}

// ---------- вправа ----------
function sched() {
  while (nextT < ac.currentTime + 0.15) {
    const k = beat % BEATS;
    click(nextT, k === 0); flash(nextT, k);
    beats.push({t: nextT, n: beat, hit: false});
    if (beat === BEATS) setTimeout(() => { if (mode === "run") msg(TEXT[input].go); }, Math.max(0, (nextT - ac.currentTime) * 1000 - 300));
    nextT += 60 / bpm; beat++;
  }
  // Долі, на які удару так і не було, — пропущені. Час дотику — це час звуку, що лунав
  // (тож віднімаємо затримку виводу), а час удару з мікрофона — час AudioContext.
  const late = ac.currentTime - (micAc ? 0 : ac.outputLatency || 0) - lat - WINDOW / 1000 - 0.05;
  while (beats.length && beats[0].t < late) {
    const b = beats.shift();
    if (b.n >= BEATS && !b.hit) { n.m++; streak = 0; rhythmHit(null, false); show(null, "Пропущено"); }
  }
}

function win() { return Math.min(WINDOW / 1000, 0.45 * 60 / bpm); }

function grade(off) {
  const a = Math.abs(off);
  for (const g of GRADES) if (a <= g.ms) return g;
  return null;
}

function hit(t, side) {
  const tt = t - lat, w = win(), who = side === "L" ? "Ліва · " : side === "R" ? "Права · " : "";
  let best = null;
  beats.forEach(b => { if (Math.abs(tt - b.t) <= w && (!best || Math.abs(tt - b.t) < Math.abs(tt - best.t))) best = b; });
  if (best && best.n < BEATS) return null; // під час відліку не рахуємо
  if (!best) { if (beats.length && beats[beats.length - 1].n >= BEATS && tt > startT) { n.m++; streak = 0; rhythmHit(null, false); show(null, cap(who + "поза долею")); return "miss"; } return null; }
  if (best.hit) { n.m++; streak = 0; rhythmHit(null, false); show(null, cap(who + "зайвий удар")); return "miss"; }
  best.hit = true;
  const off = ms(tt - best.t), g = grade(off);
  if (!g) { n.m++; streak = 0; } else if (g === GRADES[0]) { n.p++; streak++; if (streak > bestStreak) bestStreak = streak; } else { n.g++; streak = 0; }
  rhythmHit(off, !!g);
  show(off, who + (g ? g.text : MISS_TEXT));
  return g ? g.cls : "miss";
}

const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

function show(off, text) {
  const big = $("roff");
  if (off === null) { big.textContent = "✕"; big.className = "big rbig miss"; msg(text); }
  else {
    const g = grade(off);
    big.textContent = (off > 0 ? "+" : off < 0 ? "−" : "") + Math.abs(off) + " мс";
    big.className = "big rbig " + (g ? g.cls : "miss");
    msg(text + (Math.abs(off) <= 5 ? "" : off < 0 ? " · рано" : " · пізно"));
    hist.push(off); if (hist.length > HISTORY) hist.shift();
    drawBar();
  }
  const total = n.p + n.g + n.m;
  $("racc").textContent = total ? Math.round(100 * (n.p + n.g) / total) + "%" : "—";
  $("rnp").textContent = n.p; $("rng").textContent = n.g; $("rnm").textContent = n.m;
  $("rstreak").textContent = streak; $("rbest").textContent = bestStreak;
}

function drawBar() {
  const bar = $("rbar");
  [].slice.call(bar.querySelectorAll("b")).forEach(x => x.remove());
  hist.forEach((off, i) => {
    const d = document.createElement("b"), g = grade(off);
    d.className = g ? g.cls : "miss";
    d.style.left = (50 + Math.max(-1, Math.min(1, off / WINDOW)) * 48) + "%";
    d.style.opacity = (0.25 + 0.75 * (i + 1) / hist.length).toFixed(2);
    bar.appendChild(d);
  });
}

function msg(t) { $("rmsg").textContent = t; }

function resetView() { n = {p: 0, g: 0, m: 0}; streak = 0; bestStreak = 0; hist = []; drawBar(); show(null, ""); $("roff").textContent = "—"; $("roff").className = "big rbig"; }

function startRun() {
  mode = "run"; $("rgo").textContent = "Стоп"; $("rcal").disabled = true;
  resetView(); beats = []; beat = 0;
  msg("Слухайте відлік…");
  // Мікрофон без калібрування: беремо затримку, про яку знає браузер (часто неповну).
  const lm = latMs(); lat = lm !== null ? lm / 1000 : micAc ? (ac.outputLatency || 0) + (ac.baseLatency || 0) + 0.01 : 0;
  if (micAc) { const c = cals.mic; setMask(c ? c.loop || 0 : 0, c ? c.bleed || 0 : 0); liveThr = null; setThreshold(micThr(), micGate()); drawThr(); }
  nextT = ac.currentTime + 0.3; startT = nextT + (BEATS - 0.5) * 60 / bpm; timer = setInterval(sched, 25); mark();
}

function stopRun() {
  clearInterval(timer); timer = 0; mode = "";
  $("rgo").textContent = "Старт"; $("rcal").disabled = false;
  [].forEach.call($("rdots").children, x => x.classList.remove("beat", "red"));
}

function go() {
  if (mode === "run") { stopRun(); return; }
  if (mode === "cal") { stopCal("Калібрування скасовано."); return; }
  want = "run";
  audio().then(() => { if (!mode) startRun(); }).catch(() => {});
}

// ---------- панелі ----------
function pad(side, stamp) {
  const el = $(side === "L" ? "rpadL" : "rpadR");
  let cls = "";
  if (ac && micAc) return; // у режимі мікрофона панелей немає
  if (ac && mode === "run") cls = hit(tapTime(stamp), side) || "";
  else if (ac && mode === "cal" && calData) {
    calData.taps.push(tapTime(stamp));
    calMsg("Торкайтеся на кожен червоний вогник… натискань: " + calData.taps.length);
  }
  // Коротке підсвічування панелі: колір — оцінка удару.
  el.className = "rpad on " + cls;
  clearTimeout(el._t); el._t = setTimeout(() => { el.className = "rpad"; }, 120);
}

// ---------- калібрування ----------
// Відлік із CAL.countIn клацань, потім CAL.bars тактів: клацає лише перша доля,
// а червоний вогник блимає на кожну. Затримку рахуємо з натискань на тихі долі 2–4:
// там людина тримає темп сама, а не реагує на звук.
function later(fn, s) { calTimers.push(setTimeout(fn, s * 1000)); }
function median(a) { const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
// Під час калібрування віконце налаштувань закрите (треба бачити вогники й панелі),
// тож кроки калібрування дублюємо в рядок під великим числом.
function calMsg(t) { $("rcalmsg").textContent = t; if (mode === "cal" || calHidDlg) msg(t); }
function db(v) { return Math.round(20 * Math.log10(Math.max(v, 1e-4))) + " дБ"; }
function showCal() {
  const cal = cals[input];
  if (input === "mic") {
    if (!cal) calMsg("Ще не відкалібровано. Займе ~16 секунд: тиша (приглушіть струни), відлік із 4 клацань — просто слухайте, потім 4 такти з метрономом на кожну долю — плескайте або вдаряйте по струні разом із кожним клацанням.");
    else calMsg("Затримка мікрофона: " + cal.lat + " мс. Шум: " + db(cal.noise) + ", сила удару: " + Math.round(cal.hit) + " (поріг " + Math.round(cal.thr * 10) / 10 + "). " + (cal.diag || "") + (cal.warn ? " " + cal.warn : ""));
    drawThr(); return;
  }
  if (!cal) calMsg("Ще не відкалібровано. Займе ~14 секунд: відлік із 4 клацань, потім 4 такти — клацає лише перша доля, а червоний вогник блимає на кожну. Торкайтеся панелі на кожен вогник.");
  else calMsg("Виміряна затримка: " + cal.lat + " мс. " + (cal.diag || ""));
}

function startCal() {
  if (mode === "run") stopRun();
  if (mode === "cal") { stopCal("Калібрування скасовано."); return; }
  want = "cal";
  // Ховаємо віконце, щоб було видно вогники долей і панелі; після калібрування відкриємо знову.
  if (dlg && dlg.isOpen()) { calHidDlg = true; dlg.close(); }
  audio().then(() => { if (mode) return; if (micAc) micCal(); else touchCal(); })
    .catch(() => { if (calHidDlg) { calHidDlg = false; dlg.open(); } });
}

function touchCal() {
  mode = "cal"; $("rcal").textContent = "Скасувати"; $("rgo").textContent = "Скасувати калібрування";
  const dt = 60 / CAL.bpm, t0 = ac.currentTime + 0.4;
  calData = {taps: [], beats: []};
  calMsg("Відлік — слухайте " + CAL.countIn + " клацання, потім торкайтеся на кожен червоний вогник…");
  for (let i = 0; i < CAL.countIn; i++) { const t = t0 + i * dt; click(t, i === 0); flash(t, i % BEATS); }
  const t1 = t0 + CAL.countIn * dt;
  for (let i = 0; i < CAL.bars * BEATS; i++) {
    const t = t1 + i * dt, k = i % BEATS;
    if (k === 0) click(t, true);
    calData.beats.push({t, k}); flash(t, k, true);
  }
  later(calFinish, t1 + CAL.bars * BEATS * dt + 0.5 - ac.currentTime);
}

function calFinish() {
  const d = calData, dt = 60 / CAL.bpm, raw = [];
  let first = 0, outside = 0;
  d.taps.forEach(t => {
    // Натискання належить найближчій долі.
    let b = null;
    d.beats.forEach(x => { if (!b || Math.abs(t - x.t) < Math.abs(t - b.t)) b = x; });
    if (!b || Math.abs(t - b.t) > dt * 0.45) { outside++; return; }
    if (b.k === 0) { first++; return; } // на першій долі людина чує клацання — не рахуємо
    raw.push(t - b.t);
  });
  const m = raw.length ? median(raw) : 0, offs = raw.filter(o => Math.abs(o - m) <= CAL.outlier);
  const diag = "Натискань: " + d.taps.length + "; прийнято " + offs.length +
    (first ? ", на першу долю (не рахуються) " + first : "") + (outside ? ", не в такт " + outside : "") +
    (raw.length > offs.length ? ", викидів " + (raw.length - offs.length) : "") + ".";
  if (offs.length < CAL.minTaps) { stopCal("Замало натискань у такт. " + diag); return; }
  cals.touch = {lat: ms(offs.reduce((a, b) => a + b, 0) / offs.length), diag, t: Date.now(), v: STORE.touch.v};
  saveCal();
  lats.touch = null; saveLat(); // нове калібрування — нова виміряна затримка
  stopCal("");
}

// ---------- калібрування мікрофона ----------
// Крок 1: тиша — рівень шуму й «сила удару» самого шуму. Крок 2: відлік із клацань, удари не
// потрібні: усе, що почує детектор, — клацання з динаміка (як голосно й через скільки воно
// доходить у мікрофон). Крок 3: такти, де метроном клацає на кожну долю, як у самій вправі.
// Удар разом із клацанням доходить у мікрофон майже тоді ж, що й відлуння клацання, тому:
// відлуння слабше за bleed·1.15 відкидає вже маска детектора (setMask), а в калібруванні біля
// відлуння приймаємо лише удари, помітно сильніші за саме клацання (MIC_CAL.echoK).
function pct(a, p) { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; }

function micCal() {
  mode = "cal"; $("rcal").textContent = "Скасувати"; $("rgo").textContent = "Скасувати калібрування";
  calData = {step: 1, levels: [], fluxes: [], noise: 0, nflux: 0, bleed: 0, loop: 0, echo: [], echoClicks: [], hits: [], beats: [], clicks: [], t1: 0};
  setMask(0, 0); applyThr(1000, 1); // під час тиші удари не потрібні
  calMsg("Крок 1 з 3: тиша. Приглушіть струни й не рухайтеся " + MIC_CAL.silence + " секунди…");
  later(micCal2, MIC_CAL.silence);
}

function micLo(d) { return Math.max(d.nflux * 2, 2); } // поріг сили удару — щонайменше вдвічі над шумом

function micCal2() {
  const d = calData, dt = 60 / MIC_CAL.bpm;
  d.noise = Math.max(pct(d.levels, 0.9), 1e-4); d.nflux = pct(d.fluxes, 0.9); d.step = 2;
  calMsg("Крок 2 з 3: відлік — не грайте, просто слухайте " + MIC_CAL.countIn + " клацання…");
  applyThr(micLo(d), Math.max(d.noise * 2, 0.002));
  const t0 = ac.currentTime + 0.3;
  for (let i = 0; i < MIC_CAL.countIn; i++) { const t = t0 + i * dt; click(t, i === 0); flash(t, i % BEATS); d.echoClicks.push(t); }
  d.t1 = t0 + MIC_CAL.countIn * dt; // перша доля першого такту — одразу після відліку
  later(micCal3, Math.max(0, d.t1 - ac.currentTime - Math.min(0.25, dt * 0.4)));
}

function micCal3() {
  const d = calData, dt = 60 / MIC_CAL.bpm, loops = [], fl = [];
  d.echo.forEach(e => {
    const c = d.echoClicks.filter(t => t <= e.t && e.t - t < 0.4).pop();
    if (c !== undefined) { loops.push(e.t - c); fl.push(e.flux); }
  });
  d.bleed = fl.length ? Math.max.apply(null, fl) : 0;
  d.loop = loops.length ? median(loops) : 0; d.step = 3;
  setMask(d.loop, d.bleed);
  calMsg("Крок 3 з 3: плескайте або вдаряйте по струні разом із кожним клацанням — " + MIC_CAL.bars + " такти…");
  for (let i = 0; i < MIC_CAL.bars * BEATS; i++) {
    const t = d.t1 + i * dt, k = i % BEATS;
    click(t, k === 0); d.clicks.push(t);
    d.beats.push({t, k}); flash(t, k, true);
  }
  later(micCalFinish, d.t1 + MIC_CAL.bars * BEATS * dt + 0.5 - ac.currentTime);
}

function micCalFinish() {
  const d = calData, dt = 60 / MIC_CAL.bpm, raw = [];
  let echo = 0, outside = 0;
  d.hits.forEach(c => {
    // Біля відлуння власного клацання телефона — лише удари, помітно сильніші за клацання:
    // слабший може бути самим відлунням.
    if (d.bleed && c.flux < d.bleed * MIC_CAL.echoK &&
        d.clicks.some(t => Math.abs(c.t - (t + d.loop)) < MIC_CAL.ignore)) { echo++; return; }
    // Удар належить останній долі перед ним (з запасом 0.2 с на поспіх).
    let b = null;
    d.beats.forEach(x => { if (x.t <= c.t + 0.2) b = x; });
    if (!b) return; // ще під час відліку
    c.off = c.t - b.t;
    if (c.off > -0.2 && c.off < Math.min(0.5, dt * 0.75)) raw.push(c); else outside++;
  });
  const m = raw.length ? median(raw.map(c => c.off)) : 0, ok = raw.filter(c => Math.abs(c.off - m) <= MIC_CAL.outlier);
  const diag = "Почуто ударів: " + d.hits.length + "; прийнято " + ok.length +
    (echo ? ", схожих на відлуння клацання " + echo : "") +
    (outside ? ", не в такт " + outside : "") + (raw.length > ok.length ? ", викидів " + (raw.length - ok.length) : "") + "." +
    (d.bleed ? " Клацання в мікрофоні: сила " + Math.round(d.bleed) + "." : "");
  if (ok.length < MIC_CAL.minHits) {
    // Удари разом із клацанням тонуть у його відлунні, якщо динамік надто гучний (у вправі буде так само).
    const loud = d.bleed && (echo || !d.hits.length) ? "Клацання з динаміка заглушують удари: зменште гучність, грайте сильніше або візьміть навушники. " : "";
    stopCal((d.hits.length ? "Замало ударів у такт. " : loud ? "" : "Не почув жодного удару. Грайте голосніше, ближче до телефона. ") + loud + diag); return;
  }
  const hit = median(ok.map(c => c.flux)), peak = median(ok.map(c => c.peak)), lo = micLo(d), hi = hit * 0.6;
  cals.mic = {
    lat: ms(ok.reduce((a, c) => a + c.off, 0) / ok.length),
    noise: d.noise, nflux: d.nflux, bleed: d.bleed, loop: d.loop, hit, diag,
    thr: hi > lo ? Math.sqrt(lo * hi) : lo,                       // посередині між шумом і ударом
    gate: Math.min(Math.max(d.noise * 2, 0.002), peak * 0.3),     // тихіше за це — шум, навіть якщо різко
    t: Date.now(), v: STORE.mic.v,
    warn: hi <= lo ? "Удари ледь сильніші за шум — краще в тихішому місці."
      : d.bleed && hit < d.bleed * 1.5 ? "Клацання з динаміка майже такі ж сильні, як удари: зменште гучність або візьміть навушники." : "",
  };
  sens = 0; $("rsens").value = 0; try { localStorage.removeItem("gt1-msens"); } catch (e) {}
  saveCal();
  lats.mic = null; saveLat();
  stopCal("");
}

function stopCal(text) {
  calTimers.forEach(clearTimeout); calTimers = []; calData = null; mode = "";
  if (micAc) { liveThr = null; setThreshold(micThr(), micGate()); const c = cals.mic; setMask(c ? c.loop || 0 : 0, c ? c.bleed || 0 : 0); }
  $("rcal").textContent = "Калібрувати"; $("rgo").textContent = "Старт";
  [].forEach.call($("rdots").children, x => x.classList.remove("beat", "red"));
  showCal(); showLat(); if (text) calMsg(text);
  if (calHidDlg) { calHidDlg = false; msg(TEXT[input].idle); dlg.open(); } // показати результат
}

// ---------- зв'язок ----------
function setBpm(v) { bpm = Math.max(BPM.min, Math.min(BPM.max, v)); $("rbpm").value = bpm; $("rbpmv").textContent = bpm; }

/** Зупинити все й вимкнути звук і мікрофон (коли йдемо з підрозділу «Ритм»). */
function stop() {
  if (mode === "run") stopRun();
  if (mode === "cal") stopCal("Калібрування скасовано.");
  closeAudio();
}

/** Вибрати спосіб вводу: "touch" або "mic". */
function setInput(v) {
  if (v !== input) { stop(); input = v; resetView(); try { localStorage.setItem(IN_KEY, v); } catch (e) {} }
  const mic = input === "mic";
  $("rinT").setAttribute("aria-checked", !mic); $("rinM").setAttribute("aria-checked", mic);
  $("rpads").hidden = mic; $("rmic").hidden = !mic;
  $("rhelp").textContent = TEXT[input].help;
  if (!mode) msg(TEXT[input].idle);
  showCal(); showLat();
}

function init() {
  for (let k = 0; k < BEATS; k++) $("rdots").appendChild(document.createElement("b"));
  const r = $("rbpm"); r.min = BPM.min; r.max = BPM.max; setBpm(bpm);
  r.oninput = function () { setBpm(+this.value); };
  $("rbm").onclick = () => setBpm(bpm - 1);
  $("rbp").onclick = () => setBpm(bpm + 1);
  $("rgo").onclick = go;
  $("rcal").onclick = startCal;
  dlg = initSettings("rset", "rdlg", {onOpen: () => { if (mode !== "cal") calHidDlg = false; }});
  // pointerdown спрацьовує одразу при дотику (click чекав би, поки палець підніметься).
  ["L", "R"].forEach(side => {
    const el = $(side === "L" ? "rpadL" : "rpadR");
    el.addEventListener("pointerdown", e => { e.preventDefault(); pad(side, e.timeStamp); });
    el.addEventListener("contextmenu", e => e.preventDefault());
  });
  // Клавіатура: ← / F — ліва, → / J — права (лише коли відкритий цей підрозділ).
  document.addEventListener("keydown", e => {
    if (e.repeat || $("tRhythm").hidden || !$("tRhythm").offsetParent) return;
    const side = e.key === "ArrowLeft" || e.key === "f" || e.key === "F" ? "L" : e.key === "ArrowRight" || e.key === "j" || e.key === "J" ? "R" : "";
    if (side && mode && input === "touch") { e.preventDefault(); pad(side, e.timeStamp); }
  });
  // Затримка діє одразу, навіть посеред вправи.
  $("rlat").oninput = function () { lats[input] = +this.value; saveLat(); showLat(); if (mode === "run") lat = lats[input] / 1000; };
  $("rlatreset").onclick = () => { lats[input] = null; saveLat(); showLat(); const v = latMs(); if (mode === "run" && v !== null) lat = v / 1000; };
  // Вибір вводу
  $("rinT").onclick = () => setInput("touch");
  $("rinM").onclick = () => setInput("mic");
  // Мікрофон
  $("rsens").value = sens;
  $("rsens").oninput = function () { sens = +this.value; try { localStorage.setItem("gt1-msens", sens); } catch (e) {} if (mode !== "cal") { liveThr = null; setThreshold(micThr()); drawThr(); } };
  onOnset((t, peak, flux) => {
    if (input !== "mic") return;
    if (mode === "run") hit(t, "M");
    else if (mode === "cal" && calData && calData.step === 2) calData.echo.push({t, peak, flux});
    else if (mode === "cal" && calData && calData.step === 3) {
      calData.hits.push({t, peak, flux});
      calMsg("Крок 3 з 3: грайте разом із кожним клацанням… почуто ударів: " + calData.hits.length);
    }
  });
  onLevel((peak, flux) => {
    $("rlvl").style.width = pos(flux) + "%";
    if (mode === "cal" && calData && calData.step === 1) { calData.levels.push(peak); calData.fluxes.push(flux); }
  });
  onStatus((st, detail) => {
    if (st === "off" || st === "on") return;
    const t = STATUS_TEXT[st](detail);
    if (st === "silent" && mode === "cal") { stopCal(t); return; } // калібрувати тишу немає сенсу
    if (want === "cal") calMsg(t); else msg(t);
  });
  // Дотик будь-де в підрозділі розбуджує призупинений звук.
  $("tRhythm").addEventListener("pointerdown", resumeAudio, {passive: true});
  setInput(input);
}

export default {html, init, stop};
