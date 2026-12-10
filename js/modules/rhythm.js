// Підрозділ «Ритм» у вкладці «Тренажер»: клацання метронома + оплески в мікрофон.
// Показує, наскільки рано чи пізно був кожен удар, і загальну точність.
// Не окрема вкладка: його розмітку й init() підключає js/modules/trainer.js.
// Залежності: core/onset.js (мікрофон і визначення ударів), data/rhythm.js (числа).
// Калібрування зберігається в localStorage "gt1-rcal" окремо від прогресу:
// затримка звуку своя в кожного пристрою, тож у хмару її не синхронізуємо.
import {$} from "../core/dom.js";
import {mark} from "../core/state.js";
import {startOnsets, stopOnsets, onOnset, onLevel, onStatus, setThreshold, setMask, noteClick, resumeAudio, ctx} from "../core/onset.js";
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
<label class="rsens">Затримка: <b id="rlatv">—</b> <input type="range" id="rlat" min="-500" max="500" step="1" value="0" aria-label="Затримка, мс"></label>
<div class="rscale" aria-hidden="true"><span>−500</span><span>0</span><span>+500</span></div>
<p class="msg" style="margin:0">Якщо удари точно в такт показує як «пізно» — збільште затримку, якщо «рано» — зменште.</p>
<p><button class="btn ghost" id="rcal">Калібрувати</button> <button class="btn ghost" id="rlatreset">Скинути затримку</button></p>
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
const CAL_V = 4;           // версія калібрування; старі (з іншим режимом мікрофона чи без фільтра) не підходять
try { cal = JSON.parse(localStorage.getItem(CAL_KEY)); } catch (e) {}
if (cal && cal.v !== CAL_V) cal = null;

let bpm = BPM.start, sens = cal && cal.sens || 0;
// mode: "" — нічого, "run" — вправа, "cal" — калібрування
let mode = "", startT = 0, timer = 0, nextT = 0, beat = 0, beats = [], hist = [], n = {p: 0, g: 0, m: 0}, lat = 0;
let calData = null, calTimers = [], want = ""; // want: яка кнопка вмикала мікрофон

// Ручна затримка, мс (повзунок). null — беремо виміряну калібруванням.
// Зберігається на пристрої поруч із калібруванням (не синхронізується).
const LAT_KEY = "gt1-rlat", LAT_MAX = 500; // повзунок від −LAT_MAX до +LAT_MAX, нуль посередині
let latManual = null;
try { const v = JSON.parse(localStorage.getItem(LAT_KEY)); if (typeof v === "number") latManual = v; } catch (e) {}
function saveLat() { try { if (latManual === null) localStorage.removeItem(LAT_KEY); else localStorage.setItem(LAT_KEY, JSON.stringify(latManual)); } catch (e) {} }
/** Затримка, мс, яку зараз віднімаємо від часу удару: ручна, інакше виміряна, інакше null. */
function latMs() { return latManual !== null ? latManual : cal ? cal.lat : null; }
function showLat() {
  const v = latMs(), r = $("rlat");
  r.value = v === null ? 0 : Math.max(-LAT_MAX, Math.min(LAT_MAX, v));
  $("rlatv").textContent = v === null ? "не виміряна" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v) + " мс" + (latManual !== null && cal && latManual !== cal.lat ? " (вручну, виміряно " + cal.lat + ")" : latManual !== null ? " (вручну)" : " (виміряно)");
  $("rlatreset").disabled = latManual === null;
}

const ms = s => Math.round(s * 1000);
function thr() { return (cal ? cal.thr : DEFAULT_CAL.thr) * Math.pow(2, -sens / 2.5); }
function saveCal() { try { localStorage.setItem(CAL_KEY, JSON.stringify(cal)); } catch (e) {} }

// ---------- звук ----------
function click(t, accent) {
  const ac = ctx(), o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.06);
  noteClick(t); // детектор не прийме саме клацання з динаміка за оплеск
}
function flash(t, k, red) {
  const d = t - ctx().currentTime, dots = $("rdots");
  setTimeout(() => {
    if (mode) [].forEach.call(dots.children, (x, i) => { x.classList.toggle("beat", i === k); x.classList.toggle("red", i === k && !!red); });
  }, Math.max(0, d * 1000));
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
  const lm = latMs();
  lat = lm !== null ? lm / 1000 : (ac.outputLatency || 0) + (ac.baseLatency || 0) + 0.01;
  setMask(cal ? cal.loop || 0 : 0, cal ? cal.bleed || 0 : 0); applyThr(thr());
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
  want = "run";
  startOnsets().then(startRun).catch(() => {});
}

// ---------- калібрування ----------
function later(fn, s) { calTimers.push(setTimeout(fn, s * 1000)); }
function median(a) { const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function pct(a, p) { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; }

function calMsg(t) { $("rcalmsg").textContent = t; }
function showCal() {
  if (!cal) calMsg("Ще не відкалібровано. Займе ~15 секунд: тиша, відлік із 4 клацань (просто слухайте), потім 4 такти: клацає лише перша доля, червоний вогник блимає на кожну — плескайте на кожен вогник.");
  else calMsg("Затримка пристрою: " + cal.lat + " мс. Шум: " + db(cal.noise) + ", оплеск: " + db(cal.clap) + ". " + (cal.diag || "") + (cal.warn ? " " + cal.warn : ""));
  drawThr();
}
function db(v) { return Math.round(20 * Math.log10(Math.max(v, 1e-4))) + " дБ"; }
// Шкала індикатора: від −60 до 0 дБ
function pos(v) { return Math.max(0, Math.min(100, (20 * Math.log10(Math.max(v, 1e-4)) + 60) / 60 * 100)); }
let liveThr = null;       // поріг, який зараз діє в детекторі (під час калібрування — тимчасовий)
function applyThr(v) { liveThr = v; setThreshold(v); drawThr(); }
function drawThr() { $("rthr").style.left = pos(liveThr === null ? thr() : liveThr) + "%"; }

function startCal() {
  if (mode === "run") stopRun();
  if (mode === "cal") { stopCal("Калібрування скасовано."); return; }
  want = "cal";
  startOnsets().then(() => {
    mode = "cal"; $("rcal").textContent = "Скасувати"; $("rgo").disabled = true;
    calData = {step: 1, levels: [], noise: 0, bleed: 0, loop: 0, echo: [], echoClicks: [], claps: [], beats: [], clicks: [], t1: 0};
    setMask(0, 0); applyThr(10); // під час тиші удари не потрібні
    calMsg("Крок 1 з 3: тиша. Не рухайтеся " + CAL.silence + " секунди…");
    later(calStep2, CAL.silence);
  }).catch(() => {});
}

// Крок 2: відлік із CAL.countIn клацань. Оплески тут не рахуються: усе, що почує
// детектор, вважаємо клацанням із динаміка й міряємо його гучність і затримку.
function calStep2() {
  const d = calData, dt = 60 / CAL.bpm;
  d.noise = Math.max(pct(d.levels, 0.9), 1e-4); d.levels = []; d.step = 2;
  calMsg("Крок 2 з 3: відлік — не плескайте, просто слухайте " + CAL.countIn + " клацання…");
  applyThr(Math.max(d.noise * 3, 0.01));
  const ac = ctx(), t0 = ac.currentTime + 0.3;
  for (let i = 0; i < CAL.countIn; i++) { const t = t0 + i * dt; click(t, i === 0); flash(t, i % BEATS); d.echoClicks.push(t); }
  d.t1 = t0 + CAL.countIn * dt; // перша доля першого такту — одразу після відліку, без паузи
  // Переходимо до тактів, коли відлуння останнього клацання вже прийшло, але до першої долі.
  later(calStep3, Math.max(0, d.t1 - ac.currentTime - Math.min(0.25, dt * 0.4)));
}

// Крок 3: CAL.bars тактів. Звучить лише перша доля, а червоний вогник блимає на кожну.
function calStep3() {
  const d = calData;
  // Клацання, які мікрофон почув із динаміка (у навушниках їх не буде).
  const loops = [], peaks = [];
  d.echo.forEach(e => {
    const c = d.echoClicks.filter(t => t <= e.t && e.t - t < 0.4).pop();
    if (c !== undefined) { loops.push(e.t - c); peaks.push(e.peak); }
  });
  d.bleed = peaks.length ? Math.max.apply(null, peaks) : 0;
  d.loop = loops.length ? median(loops) : 0; d.step = 3;
  // Поріг — лише над шумом; клацання першої долі відсіює маска (setMask), а не високий поріг.
  setMask(d.loop, d.bleed); applyThr(Math.max(d.noise * 3, 0.01));
  const dt = 60 / CAL.bpm;
  calMsg("Крок 3 з 3: плескайте на кожен червоний вогник — " + CAL.bars + " такти…");
  for (let i = 0; i < CAL.bars * BEATS; i++) {
    const t = d.t1 + i * dt, k = i % BEATS;
    if (k === 0) { click(t, true); d.clicks.push(t); }
    d.beats.push({t, k}); flash(t, k, true);
  }
  later(calFinish, d.t1 + CAL.bars * BEATS * dt + 0.5 - ctx().currentTime);
}

function calFinish() {
  const d = calData, dt = 60 / CAL.bpm, raw = [], peaks = [];
  let first = 0, echo = 0, outside = 0;
  d.claps.forEach(c => {
    // Удар біля відлуння власного клацання телефона — не оплеск (або не відрізнити).
    if (d.clicks.some(t => Math.abs(c.t - (t + d.loop)) < CAL.ignore)) { echo++; return; }
    // Оплеск належить останній долі перед ним (з запасом 0.2 с на поспіх).
    let b = null;
    d.beats.forEach(x => { if (x.t <= c.t + 0.2) b = x; });
    if (!b) return; // ще під час відліку
    // Першу долю (там звучить клацання) не враховуємо — лише тихі 2, 3, 4.
    if (b.k === 0) { first++; return; }
    const off = c.t - b.t;
    if (off > -0.2 && off < Math.min(0.5, dt * 0.75)) { raw.push(off); peaks.push(c.peak); }
    else outside++;
  });
  // Середнє без явних викидів: беремо оплески поблизу медіани.
  const m = raw.length ? median(raw) : 0, offs = raw.filter(o => Math.abs(o - m) <= CAL.outlier);
  const diag = "Почуто ударів: " + d.claps.length + "; прийнято " + offs.length +
    (first ? ", на першу долю (не рахуються) " + first : "") + (echo ? ", відлуння клацання " + echo : "") +
    (outside ? ", не в такт " + outside : "") + (raw.length > offs.length ? ", викидів " + (raw.length - offs.length) : "") + "." +
    (d.bleed ? " Клацання в мікрофоні: " + db(d.bleed) + "." : "");
  if (offs.length < CAL.minClaps) {
    stopCal((d.claps.length ? "Замало оплесків у такт. " : "Не почув жодного оплеску. Плескайте голосніше, ближче до телефона. ") + diag); return;
  }
  const lat = offs.reduce((a, b) => a + b, 0) / offs.length;
  const clap = median(peaks), lo = Math.max(d.noise * 3, 0.01), hi = clap * 0.5;
  cal = {
    noise: d.noise, bleed: d.bleed, loop: d.loop, clap, diag,
    // Поріг — посередині (у децибелах) між шумом і оплеском.
    thr: hi > lo ? Math.sqrt(lo * hi) : lo,
    lat: ms(lat), sens: 0, t: Date.now(), v: CAL_V,
    warn: hi <= lo ? "Оплески ледь гучніші за шум — краще в тихішому місці."
      : d.bleed && clap < d.bleed * 1.5 ? "Клацання з динаміка майже такі ж гучні, як оплески: зменште гучність, плескайте сильніше або візьміть навушники." : "",
  };
  sens = 0; $("rsens").value = 0; saveCal();
  latManual = null; saveLat(); // нове калібрування — нова виміряна затримка
  stopCal("");
}

function stopCal(text) {
  calTimers.forEach(clearTimeout); calTimers = []; calData = null; mode = "";
  $("rcal").textContent = "Калібрувати"; $("rgo").disabled = false;
  [].forEach.call($("rdots").children, x => x.classList.remove("beat", "red"));
  liveThr = null; setThreshold(thr());
  if (cal) setMask(cal.loop || 0, cal.bleed || 0);
  showCal(); showLat(); if (text) calMsg(text);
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
  // Затримка діє одразу, навіть посеред вправи.
  $("rlat").oninput = function () { latManual = +this.value; saveLat(); showLat(); if (mode === "run") lat = latManual / 1000; };
  $("rlatreset").onclick = () => { latManual = null; saveLat(); showLat(); const v = latMs(); if (mode === "run" && v !== null) lat = v / 1000; };
  showLat();
  $("rsens").value = sens;
  $("rsens").oninput = function () { sens = +this.value; if (cal) { cal.sens = sens; saveCal(); } if (mode !== "cal") { liveThr = null; setThreshold(thr()); drawThr(); } };
  onOnset((t, peak) => {
    if (mode === "run") hit(t);
    else if (mode === "cal" && calData && calData.step === 2) calData.echo.push({t, peak});
    else if (mode === "cal" && calData && calData.step === 3) {
      calData.claps.push({t, peak});
      calMsg("Крок 3 з 3: плескайте на кожен червоний вогник… почуто ударів: " + calData.claps.length);
    }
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
