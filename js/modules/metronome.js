// Розділ «Метроном». Незалежний: має власний AudioContext.
// Кількість долей у такті й вигляд кожної долі (натискання на кружечок: звичайна → акцент →
// вимкнена) зберігаються на пристрої в localStorage "gt1-metro".
// Затримка звуку (Bluetooth-навушники) — localStorage "gt1-metlag", мс, лише цей пристрій:
// маятник і кружечки показуються на стільки пізніше, щоб збігатися зі звуком у навушниках.
import {$} from "../core/dom.js";
import {mark} from "../core/state.js";
import {gearButton, settingsDialog, initSettings} from "../core/settings.js";

const html = `
<div class="card center">
${gearButton("mset", "Затримка звуку")}
<svg class="pend" id="pend" viewBox="0 0 120 150" aria-hidden="true">
<path class="pend-body" d="M38 140 L50 12 H70 L82 140 Z"/>
<g id="parm"><line class="pend-arm" x1="60" y1="128" x2="60" y2="18"/><rect class="pend-bob" id="pbob" x="51" y="50" width="18" height="14" rx="3"/></g>
<circle class="pend-pivot" cx="60" cy="128" r="4"/>
</svg>
<div class="big" id="bpmv">80</div>
<p class="msg" style="margin-top:0">ударів на хвилину</p>
<input type="range" id="bpm" min="40" max="200" value="80" aria-label="Темп">
<p><button class="btn ghost" id="bm" aria-label="Повільніше">−</button> <button class="btn ghost" id="bp" aria-label="Швидше">+</button></p>
<div class="mbeats"><button class="btn ghost" id="mbm" aria-label="Менше долей">−</button><div><b id="mbv">4</b> <span id="mbt">долі</span> у такті</div><button class="btn ghost" id="mbp" aria-label="Більше долей">+</button></div>
<div class="dots" id="dots"></div>
<p class="msg" style="margin:0">Натисніть на кружечок, щоб змінити долю: звичайна → акцент → вимкнена</p>
<p><button class="btn" id="mgo">Старт</button></p>
</div>
${settingsDialog("mdlg", "Затримка звуку", `
<p class="msg" style="margin-top:0">Для Bluetooth-навушників: звук у них запізнюється. Посуньте повзунок, доки маятник і кружечки не збігатимуться з клацанням.</p>
<label class="mlag">Затримка: <b id="mlagv">0 мс</b> <input type="range" id="mlag" min="0" max="500" step="5" value="0" aria-label="Затримка звуку, мс"></label>
<p style="margin-bottom:0"><button class="btn ghost" id="mlm" aria-label="Менше затримки">−</button> <button class="btn ghost" id="mlp" aria-label="Більше затримки">+</button> <button class="btn ghost" id="mlr">Скинути</button></p>`)}
<p class="msg">Починайте повільно: 60–70 уд/хв. Прискорюйте темп, лише коли акорд звучить чисто.</p>`;

const MIN = 40, MAX = 200, BMIN = 1, BMAX = 12;
// Доля: 2 — акцент, 1 — звичайна, 0 — вимкнена (не звучить, але кружечок блимає)
const KEY = "gt1-metro", NAMES = ["вимкнена", "звичайна", "акцент"];
let bpm = 80, run = false, mac, beat = 0, pos = 0, nextT = 0, mt, dots;
let pattern = [2, 1, 1, 1];
try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && Array.isArray(v.p) && v.p.length >= BMIN && v.p.length <= BMAX) pattern = v.p.map(x => [0, 1, 2].includes(x) ? x : 1); } catch (e) {}
const LAGKEY = "gt1-metlag", LAGMAX = 500;
let lag = 0; // затримка картинки відносно аудіо, секунди
try { const v = +localStorage.getItem(LAGKEY); if (v > 0 && v <= LAGMAX) lag = v / 1000; } catch (e) {}
function savePattern() { try { localStorage.setItem(KEY, JSON.stringify({p: pattern})); } catch (e) {} }

// Маятник: кут рахується від часу аудіо, тож рух збігається з клацанням.
// Удар звучить, коли стрілка в крайній точці (як у механічного метронома).
const SWING = 24; // максимальний кут, градусів
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
let arm, bob, raf = 0, beats = []; // beats: заплановані удари {t, k}

// Важок вище = повільніше, як у справжнього метронома
function placeBob() { bob.setAttribute("y", 30 + (bpm - MIN) / (MAX - MIN) * 62); }

function setBpm(v) { bpm = Math.max(MIN, Math.min(MAX, v)); $("bpm").value = bpm; $("bpmv").textContent = bpm; placeBob(); }

function swing() {
  raf = requestAnimationFrame(swing);
  const now = mac.currentTime - lag; // картинка відстає від аудіо на lag
  while (beats.length > 1 && beats[1].t <= now) beats.shift();
  const a = beats[0];
  if (!a || now < a.t) return;
  const nextT = beats[1] ? beats[1].t : a.t + 60 / bpm;
  const f = Math.min(1, (now - a.t) / (nextT - a.t));
  const ang = reduce.matches ? 0 : SWING * Math.cos(Math.PI * (a.k + f));
  arm.style.transform = "rotate(" + ang.toFixed(2) + "deg)";
}

// Клацання — готові звукові фрагменти (AudioBuffer), що створюються один раз на AudioContext.
// Звичайна доля: короткий сухий «тік» ~1,7 кГц. Акцент: вищий і дзвінкіший «дзинь» ~2,6 кГц,
// удвічі довший і гучніший, тож перша доля чітко відрізняється. Частоти 1,5–3 кГц добре чути
// навіть з маленького динаміка телефона. Голосніше без хрипіння: м'яке обмеження tanh підіймає
// середню гучність, а пік лишається нижче 1 (кліпінгу немає).
const CLICKS = {
  // f — основний тон, h — обертони [множник, гучність], len — тривалість, tau — згасання (с),
  // peak — пікова гучність після нормалізації, drive — сила м'якого обмеження
  1: {f: 1700, h: [[2, 0.35], [3.1, 0.15]], len: 0.045, tau: 0.011, peak: 0.8, drive: 2.5, noise: 0.5},
  2: {f: 2600, h: [[1.5, 0.45], [2.76, 0.25]], len: 0.11, tau: 0.03, peak: 0.98, drive: 3, noise: 0.6},
};
let bufs = null;

function makeClick(c) {
  const sr = mac.sampleRate, n = Math.round(c.len * sr), b = mac.createBuffer(1, n, sr), d = b.getChannelData(0);
  let max = 0, seed = 1;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    // атака 1 мс, далі експоненційне згасання; наприкінці плавно в нуль, щоб не було клацу обрізання
    const env = Math.min(1, t / 0.001) * Math.exp(-t / c.tau) * Math.min(1, (n - i) / (0.005 * sr));
    let v = Math.sin(2 * Math.PI * c.f * t);
    for (const [k, a] of c.h) v += a * Math.sin(2 * Math.PI * c.f * k * t);
    // перші 3 мс — короткий шумовий «удар» для чіткої атаки
    seed = (seed * 16807) % 2147483647;
    if (t < 0.003) v += c.noise * (seed / 1073741823.5 - 1) * (1 - t / 0.003);
    d[i] = Math.tanh(c.drive * v * env);
    max = Math.max(max, Math.abs(d[i]));
  }
  for (let i = 0; i < n; i++) d[i] *= c.peak / max;
  return b;
}

function click(t, accent) {
  if (!bufs) bufs = {1: makeClick(CLICKS[1]), 2: makeClick(CLICKS[2])};
  const s = mac.createBufferSource();
  s.buffer = bufs[accent ? 2 : 1]; s.connect(mac.destination); s.start(t);
}

function sched() {
  while (nextT < mac.currentTime + 0.15) {
    const b = pos % pattern.length, st = pattern[b];
    if (st) click(nextT, st === 2);
    beats.push({t: nextT, k: beat});
    const d = nextT - mac.currentTime;
    setTimeout(() => { [].forEach.call(dots.children, (x, i) => x.classList.toggle("beat", i === b)); }, Math.max(0, (d + lag) * 1000));
    nextT += 60 / bpm; beat++; pos = (b + 1) % pattern.length;
  }
}

function toggle() {
  if (run) {
    run = false; clearInterval(mt); mac.close(); bufs = null; $("mgo").textContent = "Старт";
    [].forEach.call(dots.children, x => x.classList.remove("beat"));
    cancelAnimationFrame(raf); beats = [];
    arm.classList.add("rest"); arm.style.transform = "";
    return;
  }
  mac = new (window.AudioContext || window.webkitAudioContext)();
  run = true; beat = 0; pos = 0; nextT = mac.currentTime + 0.05; mt = setInterval(sched, 25);
  arm.classList.remove("rest"); arm.style.transform = reduce.matches ? "" : "rotate(" + SWING + "deg)";
  raf = requestAnimationFrame(swing);
  $("mgo").textContent = "Стоп"; mark();
}

function word(n) { return n % 10 === 1 && n % 100 !== 11 ? "доля" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "долі" : "долей"; }

/** Перемалювати кружечки за pattern. */
function drawDots() {
  dots.innerHTML = "";
  pattern.forEach((st, i) => {
    const b = document.createElement("button");
    b.className = "st" + st; b.type = "button";
    b.setAttribute("aria-label", "Доля " + (i + 1) + ": " + NAMES[st]);
    b.onclick = () => { pattern[i] = st === 1 ? 2 : st === 2 ? 0 : 1; savePattern(); drawDots(); };
    dots.appendChild(b);
  });
  $("mbv").textContent = pattern.length; $("mbt").textContent = word(pattern.length);
  $("mbm").disabled = pattern.length <= BMIN; $("mbp").disabled = pattern.length >= BMAX;
}

function setBeats(n) {
  n = Math.max(BMIN, Math.min(BMAX, n));
  if (n === pattern.length) return;
  pattern = n > pattern.length ? pattern.concat(Array(n - pattern.length).fill(1)) : pattern.slice(0, n);
  if (pos >= n) pos = 0; // під час гри продовжуємо з нового такту
  savePattern(); drawDots();
}

function setLag(ms) {
  ms = Math.max(0, Math.min(LAGMAX, Math.round(ms)));
  lag = ms / 1000; $("mlag").value = ms; $("mlagv").textContent = ms + " мс";
  $("mlr").disabled = ms === 0;
  try { if (ms) localStorage.setItem(LAGKEY, ms); else localStorage.removeItem(LAGKEY); } catch (e) {}
}

function init() {
  dots = $("dots"); arm = $("parm"); bob = $("pbob"); placeBob();
  drawDots();
  $("mbm").onclick = () => setBeats(pattern.length - 1);
  $("mbp").onclick = () => setBeats(pattern.length + 1);
  $("bpm").oninput = function () { setBpm(+this.value); };
  $("bm").onclick = () => setBpm(bpm - 1);
  $("bp").onclick = () => setBpm(bpm + 1);
  $("mgo").onclick = toggle;
  setLag(lag * 1000);
  $("mlag").oninput = function () { setLag(+this.value); };
  $("mlm").onclick = () => setLag(lag * 1000 - 5);
  $("mlp").onclick = () => setLag(lag * 1000 + 5);
  $("mlr").onclick = () => setLag(0);
  initSettings("mset", "mdlg");
}

export default {id: "metro", title: "Метроном", html, init};
