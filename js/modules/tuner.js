// Розділ «Тюнер». Слухає спільний мікрофон із core/pitch.js.
// Калібрування й чутливість змінюють поріг тиші в pitch.js, тож діють і на Тренажер нот.
// Тут же вмикається фільтр шуму (core/denoise.js) і видно, який фоновий шум він зараз чує.
// Кнопки вмикання немає: мікрофон вмикається, коли відкрито вкладку «Тюнер», і
// вимикається, коли з неї йдуть (якщо його вмикав саме тюнер).
// Дві версії тюнера: «Мій тюнер» (core/pitch.js, той самий, що чує Тренажер нот) і «Pitchfinder»
// (бібліотека js/vendor/pitchfinder.js через core/pfpitch.js, на вибір YIN / McLeod / AMDF / Dynamic Wavelet).
// Перемикач діє лише на цю вкладку: Тренажер нот завжди слухає свій тюнер.
import {$} from "../core/dom.js";
import {onPitch, onStatus, onLevel, startMic, stopMic, isListening, gate, getSens, setSens, getCal, startCalibration, cancelCalibration, calibrating, pitchGate, filterOn, setFilter, noiseLevel, onFrame} from "../core/pitch.js";
import {PF_ALGOS, makeDetector, detectGated} from "../core/pfpitch.js";
import {gearButton, settingsDialog, initSettings} from "../core/settings.js";

// Стрій шестиструнної гітари: MIDI-ноти від 6-ї (товстої) до 1-ї струни.
const TUNINGS = [
  ["Стандартний (E A D G B E)", [40, 45, 50, 55, 59, 64]],
  ["Drop D (D A D G B E)", [38, 45, 50, 55, 59, 64]],
  ["Півтону нижче (E♭ A♭ D♭ G♭ B♭ E♭)", [39, 44, 49, 54, 58, 63], 1],
  ["На тон нижче (D G C F A D)", [38, 43, 48, 53, 57, 62]],
  ["Drop C (C G C F A D)", [36, 43, 48, 53, 57, 62]],
  ["Open G (D G D G B D)", [38, 43, 50, 55, 59, 62]],
  ["Open D (D A D F♯ A D)", [38, 45, 50, 54, 57, 62]],
  ["Open E (E B E G♯ B E)", [40, 47, 52, 56, 59, 64]],
  ["DADGAD (D A D G A D)", [38, 45, 50, 55, 57, 62]],
];
const SHARP = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"], FLAT = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const hz = m => 440 * Math.pow(2, (m - 69) / 12);
// Вибір зберігається на цьому пристрої
const SAVE = "gt1-tune";
// eng: "mine" — свій тюнер, "pf" — Pitchfinder з алгоритмом algo
let tun = 0, chrom = false, eng = "mine", algo = "yin";
try {
  const s = JSON.parse(localStorage.getItem(SAVE) || "{}"); if (TUNINGS[s.t]) tun = s.t; chrom = !!s.c;
  if (s.e === "pf") eng = "pf";
  if (PF_ALGOS.some(a => a[0] === s.a)) algo = s.a;
} catch (e) { /* немає збереження */ }
function saveTune() { try { localStorage.setItem(SAVE, JSON.stringify({t: tun, c: chrom, e: eng, a: algo})); } catch (e) { /* приватний режим */ } }
function nm(m) { return (TUNINGS[tun][2] ? FLAT : SHARP)[((m % 12) + 12) % 12]; }

const html = `
<div class="card">
${gearButton("tset", "Чутливість мікрофона")}
<div class="teng" role="group" aria-label="Версія тюнера"><button type="button" data-e="mine">Мій тюнер</button><button type="button" data-e="pf">Pitchfinder</button></div>
<div id="tpf" hidden><select id="talgo" class="sel" aria-label="Алгоритм Pitchfinder"></select><p class="msg" id="talgomsg" style="margin:0 0 6px"></p></div>
<select id="ttune" class="sel" aria-label="Стрій гітари"></select>
<label class="tchk"><input type="checkbox" id="tchrom"> Хроматичний режим (усі 12 нот, не лише струни)</label>
<div class="big" id="note">—</div>
<p class="center msg" id="hz">Вдарте по відкритій струні</p>
<div class="meter"><i></i><div class="needle" id="needle"></div></div>
<p class="center" id="hint" style="min-height:24px;margin:0"></p>
<div class="strings" id="strs"></div>
<p class="center" id="micRetry" hidden><button class="btn" id="micBtn">Спробувати ще раз</button></p>
</div>
${settingsDialog("tdlg", "Чутливість мікрофона", `
<p class="msg" id="tcalmsg"></p>
<div class="tlevel" aria-hidden="true"><i id="tlvl"></i><b id="tgate"></b></div>
<label class="tchk"><input type="checkbox" id="tnf"> Фільтр шуму</label>
<p class="msg" id="tnoise" style="min-height:1.2em;margin:0 0 8px"></p>
<label class="tsens">Чутливість <input type="range" id="tsens" min="-5" max="5" step="1" aria-label="Чутливість мікрофона"></label>
<p style="margin-bottom:0"><button class="btn ghost" id="tcal">Калібрувати</button></p>`)}
<p class="msg">Оберіть стрій шестиструнної гітари: струни підписано від товстої (6-ї) до тонкої (1-ї). У хроматичному режимі тюнер показує найближчу з усіх 12 нот з октавою, тож ним можна строїти будь-який стрій чи перевіряти окремі ноти. Налаштовуйте в тихому місці. Чутливість мікрофона й калібрування — під шестернею ⚙ угорі картки.</p>`;

const STATUS_TEXT = {
  requesting: () => "Запитую доступ до мікрофона…",
  tap: () => "Торкніться екрана, щоб тюнер почав слухати",
  unsupported: () => "Цей екран не має доступу до мікрофона. Відкрийте сторінку напряму в браузері Chrome.",
  on: () => "Слухаю… вдарте по струні",
  error: name => "Мікрофон недоступний (" + name + "). Дозвольте його в налаштуваннях браузера або відкрийте сторінку напряму в Chrome.",
};

let strs, calWait = 0, own = false, shown = false;

// Індикатор: від −70 до 0 дБ. Риска — поріг: тихіші звуки тюнер ігнорує.
function db(v) { return 20 * Math.log10(Math.max(v, 1e-4)); }
function pos(v) { return Math.max(0, Math.min(100, (db(v) + 70) / 70 * 100)); }
function drawGate() { $("tgate").style.left = pos(pitchGate()) + "%"; }
/** Підпис під перемикачем фільтра: що він робить і який фоновий шум чує зараз. */
function showNoise() {
  const n = noiseLevel();
  $("tnoise").textContent = !filterOn()
    ? "Вимкнено: тюнер реагує на будь-який звук, гучніший за риску."
    : "Прибирає гул, стукіт і шипіння, не зважає на звуки без чіткої висоти і сам піднімає поріг, коли в кімнаті гучніше." +
      (isListening() && n > 0 ? " Фоновий шум зараз: " + Math.round(db(n)) + " дБ." : "");
}
function showCal() {
  const c = getCal();
  $("tcalmsg").textContent = c.gate
    ? "Відкалібровано: шум " + Math.round(db(filterOn() && c.fnoise ? c.fnoise : c.noise)) + " дБ. Зелене — рівень звуку; тюнер реагує, лише коли він правіше червоної риски."
    : "Якщо тюнер ловить шум або не чує струну, відкалібруйте: 2 секунди тиші, потім удар по струні. Зелене — рівень звуку; тюнер реагує, лише коли він правіше червоної риски.";
  drawGate();
}

const CAL_TEXT = {
  quiet: () => "Крок 1 з 2. Тиша 2 секунди… приглушіть струни долонею й не торкайтеся їх.",
  busy: () => "Чую, що струна ще дзвенить. Приглушіть усі струни долонею — міряю тишу ще раз…",
  string: () => "Крок 2 з 2. Тепер вдарте по будь-якій відкритій струні й дайте їй звучати.",
  done: d => "Готово ✓ Почув струну (" + noteName(d.f) + "). Шум " + Math.round(db(d.noise)) + " дБ, струна " + Math.round(db(d.sig)) + " дБ.",
  nostring: d => "Тишу виміряно, але струну як ноту не почув (найгучніше " + Math.round(db(d.peak)) + " дБ, шум " + Math.round(db(d.noise)) + " дБ). Піднесіть телефон ближче до гітари, вдарте сильніше й відкалібруйте ще раз.",
  fail: () => "Не вдалося виміряти тишу: весь час чути звук. Приглушіть струни й спробуйте ще раз.",
};
/** Назва найближчої ноти з октавою (для повідомлення калібрування). */
function noteName(f) { const m = Math.round(69 + 12 * Math.log(f / 440) / Math.LN2); return nm(m) + (Math.floor(m / 12) - 1); }

function calState(st, d) {
  const end = st === "done" || st === "nostring" || st === "fail";
  if (end) { $("tcal").disabled = false; $("tsens").value = 0; showCal(); }
  $("tcalmsg").textContent = CAL_TEXT[st](d);
  $("tcalmsg").classList.toggle("tcalbad", st === "nostring" || st === "fail");
  drawGate();
}

function startCal() {
  if (calibrating()) return;
  const go = () => { $("tcal").disabled = true; startCalibration(calState); };
  if (isListening()) { go(); return; }
  startMic();
  // Чекаємо, поки мікрофон увімкнеться (або повідомлення про помилку з’явиться в #hz).
  let n = 0; clearInterval(calWait);
  calWait = setInterval(() => { if (isListening()) { clearInterval(calWait); go(); } else if (++n > 50) clearInterval(calWait); }, 100);
}

// Згладжування показу. Висота з мікрофона кожні 90 мс трохи «тремтить» (±5 центів на 6-й струні), а поодинокі
// кадри на початку й наприкінці звуку бувають зовсім хибні — стрілка смикалася, а напис перемикався між
// «Чисто» й «Низько/Високо». Тому: медіана трьох останніх кадрів (відкидає поодинокий хибний кадр),
// далі плавне наближення (SM.k за кадр) у півтонах; нова нота (стрибок понад SM.jump півтону) або пауза
// довша за SM.gap мс — показуємо одразу без згладжування. «Чисто» вмикається в межах SM.ok центів,
// а вимикається лише за межами SM.okOut (щоб напис не блимав на межі).
const SM = {k: 0.3, jump: 0.4, gap: 350, ok: 5, okOut: 8};
const sm = {h: [], x: null, t: 0, ok: false};
function smooth(f) {
  const now = performance.now(), x = 69 + 12 * Math.log(f / 440) / Math.LN2;
  if (now - sm.t > SM.gap) { sm.h = []; sm.x = null; }
  sm.t = now; sm.h.push(x); if (sm.h.length > 3) sm.h.shift();
  const m = sm.h.slice().sort((a, b) => a - b)[sm.h.length >> 1];
  if (sm.x === null || Math.abs(m - sm.x) > SM.jump) sm.x = m; else sm.x += SM.k * (m - sm.x);
  return sm.x;
}

// Pitchfinder: детектор створюємо під частоту дискретизації мікрофона й вибраний алгоритм.
let pfDet = null, pfKey = "";
function pfFrame(b, sr) {
  if (eng !== "pf" || !shown) return;
  const key = algo + sr + "/" + b.length;
  if (key !== pfKey) { pfDet = makeDetector(algo, sr, b.length); pfKey = key; }
  show(detectGated(pfDet, b, pitchGate()));
}
function resetShow() { sm.h = []; sm.x = null; sm.ok = false; $("note").textContent = "—"; $("hint").textContent = ""; }
/** Показати вибрану версію тюнера. */
function drawEngine() {
  document.querySelectorAll(".teng button").forEach(b => b.setAttribute("aria-pressed", b.dataset.e === eng));
  $("tpf").hidden = eng !== "pf";
  const a = PF_ALGOS.find(x => x[0] === algo);
  $("talgomsg").textContent = "Бібліотека Pitchfinder, алгоритм " + a[1] + ": " + a[2] + ". Тренажер нот і далі слухає «Мій тюнер».";
}

function show(f) {
  if (!isFinite(f) || f < (chrom ? 50 : 55) || f > (chrom ? 1200 : 450)) return;
  let best = -1, bc = 1e9, label;
  const x = smooth(f); f = 440 * Math.pow(2, (x - 69) / 12);
  if (chrom) { // найближча нота з 12, з октавою
    const m = Math.round(x); bc = (x - m) * 100; label = nm(m) + (Math.floor(m / 12) - 1);
    TUNINGS[tun][1].forEach((s, i) => { if (s === m) best = i; });
  } else {
    TUNINGS[tun][1].forEach((s, i) => { const c = (x - s) * 100; if (Math.abs(c) < Math.abs(bc)) { bc = c; best = i; } });
    label = nm(TUNINGS[tun][1][best]);
  }
  const cents = Math.max(-50, Math.min(50, bc));
  $("note").textContent = label;
  $("hz").textContent = f.toFixed(1) + " Гц";
  const nd = $("needle"); nd.style.left = (50 + cents) + "%";
  const ok = sm.ok = Math.abs(bc) < (sm.ok ? SM.okOut : SM.ok); nd.style.background = ok ? "var(--ok)" : "var(--bad)";
  $("hint").textContent = ok ? "Чисто ✓" : (bc < 0 ? "Низько — підтягніть струну" : "Високо — послабте струну") + (chrom ? " (" + (bc > 0 ? "+" : "") + Math.round(bc) + " центів)" : "");
  [].forEach.call(strs.children, (e, i) => e.classList.toggle("hit", i === best));
}

/** Кнопки струн для вибраного строю: назва й частота. */
function drawStrings() {
  strs.innerHTML = "";
  TUNINGS[tun][1].forEach((m, i) => { const e = document.createElement("span"); e.innerHTML = nm(m) + "<small>" + (6 - i) + "</small>"; e.title = (6 - i) + "-та струна, " + hz(m).toFixed(1) + " Гц"; strs.appendChild(e); });
}

function init() {
  strs = $("strs");
  const sel = $("ttune");
  TUNINGS.forEach((t, i) => { const o = document.createElement("option"); o.value = i; o.textContent = t[0]; sel.appendChild(o); });
  sel.value = tun; $("tchrom").checked = chrom;
  sel.onchange = function () { tun = +this.value; saveTune(); drawStrings(); };
  $("tchrom").onchange = function () { chrom = this.checked; saveTune(); $("note").textContent = "—"; $("hint").textContent = ""; };
  drawStrings();
  onPitch(f => { if (eng === "mine") show(f); });
  onFrame(pfFrame);
  const as = $("talgo");
  PF_ALGOS.forEach(a => { const o = document.createElement("option"); o.value = a[0]; o.textContent = a[1]; as.appendChild(o); });
  as.value = algo;
  as.onchange = function () { algo = this.value; saveTune(); resetShow(); drawEngine(); };
  document.querySelectorAll(".teng button").forEach(b => b.onclick = () => { eng = b.dataset.e; saveTune(); resetShow(); drawEngine(); });
  drawEngine();
  onStatus((st, detail) => {
    $("micRetry").hidden = st !== "error" && st !== "unsupported";
    if (st === "off") {
      $("tlvl").style.width = "0"; $("note").textContent = "—"; $("hint").textContent = "";
      $("hz").textContent = "Вдарте по відкритій струні";
      if ($("tcal").disabled) { clearInterval(calWait); cancelCalibration(); $("tcal").disabled = false; showCal(); }
      return;
    }
    $("hz").textContent = STATUS_TEXT[st](detail);
  });
  $("micBtn").onclick = () => { own = true; startMic(); };
  let nl = 0;
  onLevel((v, raw) => {
    $("tlvl").style.width = pos(v) + "%";
    if (filterOn()) { drawGate(); if (++nl % 11 === 0) showNoise(); } // поріг рухається разом із шумом
  });
  $("tnf").checked = filterOn();
  $("tnf").onchange = function () { setFilter(this.checked); showCal(); showNoise(); };
  $("tsens").value = getSens();
  $("tsens").oninput = function () { setSens(+this.value); drawGate(); };
  $("tcal").onclick = startCal;
  initSettings("tset", "tdlg", {onOpen: () => { showCal(); showNoise(); }});
  showCal(); showNoise();
}

/** Вкладку відкрили: вмикаємо мікрофон (якщо його ще не вмикав тренажер). */
function onShow() { shown = true; if (!isListening()) { own = true; startMic(); } }
/** Вкладку закрили: вимикаємо мікрофон, якщо його вмикав тюнер. */
function onHide() { shown = false; if (own) { own = false; stopMic(); } }

export default {id: "tuner", title: "Тюнер", html, init, onShow, onHide};
