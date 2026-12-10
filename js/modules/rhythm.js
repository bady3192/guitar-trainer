// Підрозділ «Ритм» у вкладці «Тренажер»: клацання метронома + натискання пальцем
// на дві панелі (ліву й праву). Показує, наскільки рано чи пізно був кожен удар,
// і загальну точність. Мікрофон не потрібен.
// Не окрема вкладка: його розмітку й init() підключає js/modules/trainer.js.
// Дані й числа — у data/rhythm.js.
//
// Час натискання переводимо в час AudioContext через getOutputTimestamp(): він каже,
// який момент звуку саме зараз лунає з динаміка, тож затримку виводу звуку браузер
// враховує сам. Решту (затримку сенсора й навушників) знімає калібрування або повзунок.
// Калібрування й ручна затримка зберігаються на пристрої (localStorage "gt1-rcal",
// "gt1-tlat") окремо від прогресу й не синхронізуються: у кожного пристрою вони свої.
import {$} from "../core/dom.js";
import {mark} from "../core/state.js";
import {rhythmHit} from "../core/stats.js";
import {BPM, BEATS, GRADES, MISS_TEXT, WINDOW, HISTORY, CAL} from "../data/rhythm.js";

const html = `
<div class="card center">
<div class="big rbig" id="roff">—</div>
<p class="msg" id="rmsg" style="margin-top:0">Натисніть «Старт» і торкайтеся панелей у такт клацанню</p>
<div class="rbar" id="rbar" aria-hidden="true"><i></i><span>рано</span><span>пізно</span></div>
<div class="rdots" id="rdots"></div>
<div class="rpads">
<button type="button" class="rpad" id="rpadL" aria-label="Ліва панель">Л</button>
<button type="button" class="rpad" id="rpadR" aria-label="Права панель">П</button>
</div>
<div class="rstats">
<div><b id="racc">—</b>точність</div>
<div class="perfect"><b id="rnp">0</b>точно</div>
<div class="good"><b id="rng">0</b>добре</div>
<div class="miss"><b id="rnm">0</b>мимо</div>
</div>
<div class="rtempo"><button class="btn ghost" id="rbm" aria-label="Повільніше">−</button><div><b id="rbpmv">70</b> уд/хв</div><button class="btn ghost" id="rbp" aria-label="Швидше">+</button></div>
<input type="range" id="rbpm" aria-label="Темп">
<p><button class="btn" id="rgo">Старт</button></p>
</div>
<div class="card">
<h3 class="rh">Калібрування</h3>
<p class="msg" id="rcalmsg"></p>
<label class="rsens">Затримка: <b id="rlatv">—</b> <input type="range" id="rlat" min="-500" max="500" step="1" value="0" aria-label="Затримка, мс"></label>
<div class="rscale" aria-hidden="true"><span>−500</span><span>0</span><span>+500</span></div>
<p class="msg" style="margin:0">Якщо удари точно в такт показує як «пізно» — збільште затримку, якщо «рано» — зменште.</p>
<p><button class="btn ghost" id="rcal">Калібрувати</button> <button class="btn ghost" id="rlatreset">Скинути затримку</button></p>
</div>
<p class="msg">Перший такт — відлік, його не рахуємо. Торкайтеся будь-якої панелі; можна чергувати руки. На комп'ютері — клавіші ← і → (або F і J).</p>`;

const CAL_KEY = "gt1-rcal", CAL_V = 5;   // v5 — натискання; старі (мікрофонні) калібрування не підходять
let cal = null;            // {lat: мс, diag, t, v} або null
try { cal = JSON.parse(localStorage.getItem(CAL_KEY)); } catch (e) {}
if (cal && cal.v !== CAL_V) cal = null;
function saveCal() { try { localStorage.setItem(CAL_KEY, JSON.stringify(cal)); } catch (e) {} }

// Ручна затримка, мс (повзунок −500…+500). null — беремо виміряну калібруванням.
// Новий ключ: значення з мікрофонної версії ("gt1-rlat") мали інший зміст.
const LAT_KEY = "gt1-tlat", LAT_MAX = 500;
let latManual = null;
try { const v = JSON.parse(localStorage.getItem(LAT_KEY)); if (typeof v === "number") latManual = v; } catch (e) {}
try { localStorage.removeItem("gt1-rlat"); } catch (e) {}
function saveLat() { try { if (latManual === null) localStorage.removeItem(LAT_KEY); else localStorage.setItem(LAT_KEY, JSON.stringify(latManual)); } catch (e) {} }
/** Затримка, мс, яку віднімаємо від часу натискання: ручна, інакше виміряна, інакше null. */
function latMs() { return latManual !== null ? latManual : cal ? cal.lat : null; }
function showLat() {
  const v = latMs(), r = $("rlat");
  r.value = v === null ? 0 : Math.max(-LAT_MAX, Math.min(LAT_MAX, v));
  $("rlatv").textContent = v === null ? "0 мс (не виміряна)" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v) + " мс" + (latManual !== null && cal && latManual !== cal.lat ? " (вручну, виміряно " + cal.lat + ")" : latManual !== null ? " (вручну)" : " (виміряно)");
  $("rlatreset").disabled = latManual === null;
}

let bpm = BPM.start;
// mode: "" — нічого, "run" — вправа, "cal" — калібрування
let mode = "", ac = null, startT = 0, timer = 0, nextT = 0, beat = 0, beats = [], hist = [], n = {p: 0, g: 0, m: 0}, lat = 0;
let calData = null, calTimers = [];
const ms = s => Math.round(s * 1000);

// ---------- звук і час ----------
/** AudioContext створюємо з натискання кнопки (вимога браузерів до звуку). */
function audio() {
  if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; ac = new AC({latencyHint: "interactive"}); }
  if (ac.state !== "running") ac.resume().catch(() => {});
  return ac;
}

/** Час AudioContext, який лунав з динаміка в момент натискання (timeStamp події). */
function tapTime(stamp) {
  const now = performance.now(), ts = ac.getOutputTimestamp ? ac.getOutputTimestamp() : null;
  if (ts && ts.contextTime > 0 && ts.performanceTime > 0) return ts.contextTime + (stamp - ts.performanceTime) / 1000;
  // Запасний шлях: поточний час мінус затримка виводу, про яку знає браузер.
  return ac.currentTime - (now - stamp) / 1000 - (ac.outputLatency || ac.baseLatency || 0);
}

function click(t, accent) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.06);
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
    if (beat === BEATS) setTimeout(() => { if (mode === "run") msg("Торкайтеся в такт!"); }, Math.max(0, (nextT - ac.currentTime) * 1000 - 300));
    nextT += 60 / bpm; beat++;
  }
  // Долі, на які натискання так і не було, — пропущені.
  const late = ac.currentTime - (ac.outputLatency || 0) - lat - WINDOW / 1000 - 0.05;
  while (beats.length && beats[0].t < late) {
    const b = beats.shift();
    if (b.n >= BEATS && !b.hit) { n.m++; rhythmHit(null, false); show(null, "Пропущено"); }
  }
}

function win() { return Math.min(WINDOW / 1000, 0.45 * 60 / bpm); }

function grade(off) {
  const a = Math.abs(off);
  for (const g of GRADES) if (a <= g.ms) return g;
  return null;
}

function hit(t, side) {
  const tt = t - lat, w = win(), who = side === "L" ? "Ліва · " : "Права · ";
  let best = null;
  beats.forEach(b => { if (Math.abs(tt - b.t) <= w && (!best || Math.abs(tt - b.t) < Math.abs(tt - best.t))) best = b; });
  if (best && best.n < BEATS) return null; // під час відліку не рахуємо
  if (!best) { if (beats.length && beats[beats.length - 1].n >= BEATS && tt > startT) { n.m++; rhythmHit(null, false); show(null, who + "поза долею"); return "miss"; } return null; }
  if (best.hit) { n.m++; rhythmHit(null, false); show(null, who + "зайвий удар"); return "miss"; }
  best.hit = true;
  const off = ms(tt - best.t), g = grade(off);
  if (!g) n.m++; else if (g === GRADES[0]) n.p++; else n.g++;
  rhythmHit(off, !!g);
  show(off, who + (g ? g.text : MISS_TEXT));
  return g ? g.cls : "miss";
}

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

function startRun() {
  audio();
  mode = "run"; $("rgo").textContent = "Стоп"; $("rcal").disabled = true;
  n = {p: 0, g: 0, m: 0}; hist = []; beats = []; beat = 0; drawBar(); show(null, ""); $("roff").textContent = "—"; $("roff").className = "big rbig";
  msg("Слухайте відлік…");
  const lm = latMs(); lat = lm !== null ? lm / 1000 : 0;
  nextT = ac.currentTime + 0.3; startT = nextT + (BEATS - 0.5) * 60 / bpm; timer = setInterval(sched, 25); mark();
}

function stopRun() {
  clearInterval(timer); timer = 0; mode = "";
  $("rgo").textContent = "Старт"; $("rcal").disabled = false;
  [].forEach.call($("rdots").children, x => x.classList.remove("beat", "red"));
}

function go() {
  if (mode === "run") { stopRun(); return; }
  if (mode === "cal") return;
  startRun();
}

// ---------- панелі ----------
function pad(side, stamp) {
  const el = $(side === "L" ? "rpadL" : "rpadR");
  let cls = "";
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
function calMsg(t) { $("rcalmsg").textContent = t; }
function showCal() {
  if (!cal) calMsg("Ще не відкалібровано. Займе ~14 секунд: відлік із 4 клацань, потім 4 такти — клацає лише перша доля, а червоний вогник блимає на кожну. Торкайтеся панелі на кожен вогник.");
  else calMsg("Виміряна затримка: " + cal.lat + " мс. " + (cal.diag || ""));
}

function startCal() {
  if (mode === "run") stopRun();
  if (mode === "cal") { stopCal("Калібрування скасовано."); return; }
  audio();
  mode = "cal"; $("rcal").textContent = "Скасувати"; $("rgo").disabled = true;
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
  cal = {lat: ms(offs.reduce((a, b) => a + b, 0) / offs.length), diag, t: Date.now(), v: CAL_V};
  saveCal();
  latManual = null; saveLat(); // нове калібрування — нова виміряна затримка
  stopCal("");
}

function stopCal(text) {
  calTimers.forEach(clearTimeout); calTimers = []; calData = null; mode = "";
  $("rcal").textContent = "Калібрувати"; $("rgo").disabled = false;
  [].forEach.call($("rdots").children, x => x.classList.remove("beat", "red"));
  showCal(); showLat(); if (text) calMsg(text);
}

// ---------- зв'язок ----------
function setBpm(v) { bpm = Math.max(BPM.min, Math.min(BPM.max, v)); $("rbpm").value = bpm; $("rbpmv").textContent = bpm; }

/** Зупинити все й вимкнути звук (коли йдемо з підрозділу «Ритм»). */
function stop() {
  if (mode === "run") stopRun();
  if (mode === "cal") stopCal("Калібрування скасовано.");
  if (ac) { ac.close(); ac = null; }
}

function init() {
  for (let k = 0; k < BEATS; k++) $("rdots").appendChild(document.createElement("b"));
  const r = $("rbpm"); r.min = BPM.min; r.max = BPM.max; setBpm(bpm);
  r.oninput = function () { setBpm(+this.value); };
  $("rbm").onclick = () => setBpm(bpm - 1);
  $("rbp").onclick = () => setBpm(bpm + 1);
  $("rgo").onclick = go;
  $("rcal").onclick = startCal;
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
    if (side && mode) { e.preventDefault(); pad(side, e.timeStamp); }
  });
  // Затримка діє одразу, навіть посеред вправи.
  $("rlat").oninput = function () { latManual = +this.value; saveLat(); showLat(); if (mode === "run") lat = latManual / 1000; };
  $("rlatreset").onclick = () => { latManual = null; saveLat(); showLat(); const v = latMs(); if (mode === "run") lat = (v || 0) / 1000; };
  showLat(); showCal();
}

export default {html, init, stop};
