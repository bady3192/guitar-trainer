// Підрозділ «Ритм» у вкладці «Тренажер»: клацання метронома + оплески в мікрофон.
// Показує, наскільки рано чи пізно був кожен удар, і загальну точність.
// Не окрема вкладка: його розмітку й init() підключає js/modules/trainer.js.
// Залежності: core/onset.js (мікрофон і визначення ударів), data/rhythm.js (числа).
// Калібрування зберігається в localStorage "gt1-rcal" окремо від прогресу:
// затримка звуку своя в кожного пристрою, тож у хмару її не синхронізуємо.
import {$} from "../core/dom.js";
import {mark} from "../core/state.js";
import {startOnsets, stopOnsets, onOnset, onLevel, onStatus, setThreshold, resumeAudio, ctx} from "../core/onset.js";
import {BPM, BEATS, GRADES, MISS_TEXT, WINDOW, HISTORY, CAL, DEFAULT_CAL} from "../data/rhythm.js";

const html = `
<div class="card center">
<div class="big rbig" id="roff">—</div>
<p class="msg" id="rmsg" style="margin-top:0">Натисніть «Старт» і плескайте в такт клацанню</p>
<div class="rbar" id="rbar" aria-hidden="true"><i></i><span>рано</span><span>пізно</span></div>
<div class="rdots" id="rdots"></div>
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
<div class="rlevel" aria-hidden="true"><i id="rlvl"></i><b id="rthr"></b></div>
<label class="rsens">Чутливість <input type="range" id="rsens" min="-5" max="5" step="1" value="0"></label>
<p><button class="btn ghost" id="rcal">Калібрувати</button></p>
</div>
<p class="msg">Перший такт — відлік, його не рахуємо. Плескайте або вдаряйте по струнах різко й коротко. У навушниках найточніше; якщо грає динамік, спершу відкалібруйте.</p>`;

const STATUS_TEXT = {
  requesting: () => "Запитую доступ до мікрофона…",
  unsupported: () => "Цей екран не має доступу до мікрофона. Відкрийте сторінку напряму в браузері Chrome.",
  silent: () => "Мікрофон увімкнено, але звук не надходить. Торкніться екрана; якщо не допоможе — закрийте інші застосунки з мікрофоном і перезавантажте сторінку.",
  error: name => "Мікрофон недоступний (" + name + "). Дозвольте його в налаштуваннях браузера або відкрийте сторінку напряму в Chrome.",
};

const CAL_KEY = "gt1-rcal";
let cal = null;            // збережене калібрування або null
const CAL_V = 2;           // версія калібрування; старі (з іншим режимом мікрофона) не підходять
try { cal = JSON.parse(localStorage.getItem(CAL_KEY)); } catch (e) {}
if (cal && cal.v !== CAL_V) cal = null;

let bpm = BPM.start, sens = cal && cal.sens || 0;
// mode: "" — нічого, "run" — вправа, "cal" — калібрування
let mode = "", startT = 0, timer = 0, nextT = 0, beat = 0, beats = [], hist = [], n = {p: 0, g: 0, m: 0}, lat = 0;
let calData = null, calTimers = [], want = ""; // want: яка кнопка вмикала мікрофон

const ms = s => Math.round(s * 1000);
function thr() { return (cal ? cal.thr : DEFAULT_CAL.thr) * Math.pow(2, -sens / 2.5); }
function saveCal() { try { localStorage.setItem(CAL_KEY, JSON.stringify(cal)); } catch (e) {} }

// ---------- звук ----------
function click(t, accent) {
  const ac = ctx(), o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.06);
}
function flash(t, k) {
  const d = t - ctx().currentTime, dots = $("rdots");
  setTimeout(() => { if (mode) [].forEach.call(dots.children, (x, i) => x.classList.toggle("beat", i === k)); }, Math.max(0, d * 1000));
}

// ---------- вправа ----------
function sched() {
  const ac = ctx(); if (!ac) return;
  while (nextT < ac.currentTime + 0.15) {
    const k = beat % BEATS;
    click(nextT, k === 0); flash(nextT, k);
    beats.push({t: nextT, n: beat, hit: false});
    if (beat === BEATS) setTimeout(() => { if (mode === "run") msg("Плескайте в такт!"); }, Math.max(0, (nextT - ac.currentTime) * 1000 - 300));
    nextT += 60 / bpm; beat++;
  }
  // Долі, на які удару так і не було, — пропущені.
  const late = ac.currentTime - lat - WINDOW / 1000 - 0.05;
  while (beats.length && beats[0].t < late) {
    const b = beats.shift();
    if (b.n >= BEATS && !b.hit) { n.m++; show(null, "Пропущено"); }
  }
}

function win() { return Math.min(WINDOW / 1000, 0.45 * 60 / bpm); }

function grade(off) {
  const a = Math.abs(off);
  for (const g of GRADES) if (a <= g.ms) return g;
  return null;
}

function hit(t) {
  const tt = t - lat, w = win();
  let best = null;
  beats.forEach(b => { if (Math.abs(tt - b.t) <= w && (!best || Math.abs(tt - b.t) < Math.abs(tt - best.t))) best = b; });
  if (best && best.n < BEATS) return; // оплески під час відліку не рахуємо
  if (!best) { if (beats.length && beats[beats.length - 1].n >= BEATS && tt > startT) { n.m++; show(null, "Поза долею"); } return; }
  if (best.hit) { n.m++; show(null, "Зайвий удар"); return; }
  best.hit = true;
  const off = ms(tt - best.t), g = grade(off);
  if (!g) n.m++; else if (g === GRADES[0]) n.p++; else n.g++;
  show(off, g ? g.text : MISS_TEXT);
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
  mode = "run"; $("rgo").textContent = "Стоп"; $("rcal").disabled = true;
  n = {p: 0, g: 0, m: 0}; hist = []; beats = []; beat = 0; drawBar(); show(null, ""); $("roff").textContent = "—"; $("roff").className = "big rbig";
  msg("Слухайте відлік…");
  const ac = ctx();
  // Без калібрування беремо затримку, яку повідомляє браузер (часто неповну).
  lat = cal ? cal.lat / 1000 : (ac.outputLatency || 0) + (ac.baseLatency || 0) + 0.01;
  setThreshold(thr());
  nextT = ac.currentTime + 0.3; startT = nextT + (BEATS - 0.5) * 60 / bpm; timer = setInterval(sched, 25); mark();
}

function stopRun() {
  clearInterval(timer); timer = 0; mode = "";
  $("rgo").textContent = "Старт"; $("rcal").disabled = false;
  [].forEach.call($("rdots").children, x => x.classList.remove("beat"));
}

function go() {
  if (mode === "run") { stopRun(); return; }
  if (mode === "cal") return;
  want = "run";
  startOnsets().then(startRun).catch(() => {});
}

// ---------- калібрування ----------
function later(fn, s) { calTimers.push(setTimeout(fn, s * 1000)); }
function median(a) { const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function pct(a, p) { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; }

function calMsg(t) { $("rcalmsg").textContent = t; }
function showCal() {
  if (!cal) calMsg("Ще не відкалібровано. Займе ~15 секунд: тиша, кілька клацань, потім оплески разом із клацанням.");
  else calMsg("Затримка пристрою: " + cal.lat + " мс. Шум: " + db(cal.noise) + ", оплеск: " + db(cal.clap) + "." + (cal.warn ? " " + cal.warn : ""));
  drawThr();
}
function db(v) { return Math.round(20 * Math.log10(Math.max(v, 1e-4))) + " дБ"; }
// Шкала індикатора: від −60 до 0 дБ
function pos(v) { return Math.max(0, Math.min(100, (20 * Math.log10(Math.max(v, 1e-4)) + 60) / 60 * 100)); }
function drawThr() { $("rthr").style.left = pos(thr()) + "%"; }

function startCal() {
  if (mode === "run") stopRun();
  if (mode === "cal") { stopCal("Калібрування скасовано."); return; }
  want = "cal";
  startOnsets().then(() => {
    mode = "cal"; $("rcal").textContent = "Скасувати"; $("rgo").disabled = true;
    calData = {step: 1, levels: [], noise: 0, bleed: 0, claps: [], clicks: []};
    setThreshold(10); // під час тиші удари не потрібні
    calMsg("Крок 1 з 3: тиша. Не рухайтеся " + CAL.silence + " секунди…");
    later(calStep2, CAL.silence);
  }).catch(() => {});
}

function calStep2() {
  const d = calData;
  d.noise = Math.max(pct(d.levels, 0.9), 1e-4); d.levels = []; d.step = 2;
  calMsg("Крок 2 з 3: не плескайте, просто послухайте клацання…");
  const ac = ctx(), t0 = ac.currentTime + 0.3;
  for (let i = 0; i < CAL.bleedClicks; i++) click(t0 + i * 0.5, false);
  later(calStep3, 0.3 + CAL.bleedClicks * 0.5 + 0.3);
}

function calStep3() {
  const d = calData;
  // Найгучніше, що мікрофон чув від клацань (з динаміка, якщо не в навушниках).
  d.bleed = d.levels.length ? Math.max.apply(null, d.levels) : 0; d.step = 3;
  setThreshold(Math.max(d.noise * 3, d.bleed * 1.2, 0.01));
  const ac = ctx(), dt = 60 / CAL.clapBpm, t0 = ac.currentTime + 1;
  calMsg("Крок 3 з 3: плескайте разом із клацанням, " + CAL.clapClicks + " разів…");
  for (let i = 0; i < CAL.clapClicks; i++) { const t = t0 + i * dt; click(t, i === 0); d.clicks.push(t); flash(t, i % BEATS); }
  later(calFinish, 1 + CAL.clapClicks * dt + 0.5);
}

function calFinish() {
  const d = calData, dt = 60 / CAL.clapBpm, offs = [], peaks = [];
  d.claps.forEach(c => {
    let k = -1, best = 1e9;
    d.clicks.forEach((t, i) => { if (Math.abs(c.t - t) < best) { best = Math.abs(c.t - t); k = i; } });
    // Затримка може бути більшою за пів інтервалу, тому дозволяємо удар від −0.2 до +0.5 с.
    const off = c.t - d.clicks[k];
    if (k >= CAL.skip && off > -0.2 && off < Math.min(0.5, dt * 0.75)) { offs.push(off); peaks.push(c.peak); }
  });
  if (offs.length < CAL.minClaps) {
    stopCal("Почув лише " + offs.length + " оплесків. Плескайте голосніше, ближче до телефона, і спробуйте ще раз."); return;
  }
  const clap = median(peaks), lo = Math.max(d.noise * 3, d.bleed * 1.3, 0.01), hi = clap * 0.5;
  cal = {
    noise: d.noise, bleed: d.bleed, clap,
    // Поріг — посередині (у децибелах) між шумом і оплеском.
    thr: hi > lo ? Math.sqrt(lo * hi) : lo,
    lat: ms(median(offs)), sens: 0, t: Date.now(), v: CAL_V,
    warn: hi > lo ? "" : "Оплески ледь гучніші за шум або клацання з динаміка — краще в навушниках або в тихішому місці.",
  };
  sens = 0; $("rsens").value = 0; saveCal();
  stopCal("");
}

function stopCal(text) {
  calTimers.forEach(clearTimeout); calTimers = []; calData = null; mode = "";
  $("rcal").textContent = "Калібрувати"; $("rgo").disabled = false;
  [].forEach.call($("rdots").children, x => x.classList.remove("beat"));
  setThreshold(thr());
  showCal(); if (text) calMsg(text);
}

// ---------- зв'язок ----------
function setBpm(v) { bpm = Math.max(BPM.min, Math.min(BPM.max, v)); $("rbpm").value = bpm; $("rbpmv").textContent = bpm; }

/** Зупинити все й вимкнути мікрофон (коли йдемо з підрозділу «Ритм»). */
function stop() {
  if (mode === "run") stopRun();
  if (mode === "cal") stopCal("Калібрування скасовано.");
  stopOnsets(); $("rlvl").style.width = "0";
}

function init() {
  for (let k = 0; k < BEATS; k++) $("rdots").appendChild(document.createElement("b"));
  const r = $("rbpm"); r.min = BPM.min; r.max = BPM.max; setBpm(bpm);
  r.oninput = function () { setBpm(+this.value); };
  $("rbm").onclick = () => setBpm(bpm - 1);
  $("rbp").onclick = () => setBpm(bpm + 1);
  $("rgo").onclick = go;
  $("rcal").onclick = startCal;
  $("rsens").value = sens;
  $("rsens").oninput = function () { sens = +this.value; if (cal) { cal.sens = sens; saveCal(); } setThreshold(thr()); drawThr(); };
  onOnset((t, peak) => {
    if (mode === "run") hit(t);
    else if (mode === "cal" && calData && calData.step === 3) calData.claps.push({t, peak});
  });
  onLevel(p => {
    $("rlvl").style.width = pos(p) + "%";
    if (mode === "cal" && calData) calData.levels.push(p);
  });
  onStatus((st, detail) => {
    if (st === "off" || st === "on") return;
    const t = STATUS_TEXT[st](detail);
    if (st === "silent" && mode === "cal") { stopCal(t); return; } // калібрувати тишу немає сенсу
    if (want === "cal") calMsg(t); else msg(t);
  });
  // Дотик будь-де в підрозділі розбуджує призупинений звук.
  $("tRhythm").addEventListener("pointerdown", resumeAudio, {passive: true});
  showCal();
}

export default {html, init, stop};
