// Розділ «Аналізатор»: поки ви граєте, показує, який акорд звучить, і поточний темп (удари за хвилину).
// Мікрофон спільний із тюнером (core/pitch.js), другий не відкриваємо: на iPhone другий запит мікрофона
// може «заглушити» перший. Вмикається, коли відкрито вкладку, і вимикається, коли з неї йдуть
// (якщо його вмикав саме аналізатор).
//   * Акорд — зі спектра pitch.js onSpectrum (кожні 90 мс), розпізнавання в core/analyze.js.
//   * Темп — з ударів по струнах. Точний час ударів дає детектор core/onset-worklet.js (той самий, що
//     в тренажері ритму), під'єднаний до того ж мікрофона (pitch.js micSource()). Якщо браузер не
//     вміє AudioWorklet — удари шукаємо грубіше, за тим самим спектром (core/attack.js).
// Налаштування (чутливість до ударів, прості/усі акорди) — у віконці за кнопкою-шестірнею;
// зберігаються на цьому пристрої в localStorage "gt1-anl".
import {$} from "../core/dom.js";
import {onSpectrum, onStatus, startMic, stopMic, isListening, gate, micSource} from "../core/pitch.js";
import {chordFromSpectrum, chordSmoother, tempoTracker, classifyBoy, BOYS, ROOTS, TYPES} from "../core/analyze.js";
import {onsetDetector} from "../core/attack.js";
import {PC_NAMES} from "../data/trainer.js";

const SAVE = "gt1-anl";
// thr — поріг сили удару (дБ потоку, як у тренажері ритму; менше — чутливіше), all — усі типи акордів
const set = {thr: 2.5, all: true, pat: "auto"}; // pat — зафіксований бій: "auto" | "4" | "6" | "8"
try { Object.assign(set, JSON.parse(localStorage.getItem(SAVE) || "{}")); } catch (e) { /* немає збереження */ }
function save() { try { localStorage.setItem(SAVE, JSON.stringify(set)); } catch (e) { /* приватний режим */ } }
const HIST = 8; // скільки останніх акордів показувати

const GEAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

const html = `
<div class="card">
<div class="anhead"><span class="msg" id="anstat">Мікрофон вимкнено</span><button type="button" class="iconbtn" id="anset" aria-label="Налаштування аналізатора" title="Налаштування">${GEAR}</button></div>
<div class="anchord" id="anch" aria-live="polite">—</div>
<p class="center msg" id="antype">Зіграйте акорд</p>
<div class="anchroma" id="anchroma" aria-hidden="true"></div>
<p class="anlbl">Останні акорди</p>
<div class="anhist" id="anhist"><span class="msg">ще нічого</span></div>
</div>
<div class="card">
<div class="antempo"><div><b id="anbpm">—</b><span>уд/хв</span></div><i class="anbeat" id="anbeat" aria-hidden="true"></i></div>
<p class="center msg" id="antmsg">Грайте рівно — темп з'явиться за 4–5 ударів</p>
<div class="anboy"><span class="anlbl">Бій</span><b id="anboy">—</b></div>
<p class="center msg" id="anbmsg">Бій визначається автоматично</p>
<div class="anpat" id="anpat" role="group" aria-label="Зафіксувати бій">${[["auto", "Авто"], ...BOYS.map(b => [b.id, b.name])].map(([id, n]) => `<button type="button" class="btn ghost" data-pat="${id}" aria-pressed="false">${n}</button>`).join("")}</div>
<div class="anrow">
<button type="button" class="btn ghost" id="anhalf" title="Якщо темп показано вдвічі швидшим">÷2</button>
<button type="button" class="btn ghost" id="andbl" title="Якщо темп показано вдвічі повільнішим">×2</button>
<button type="button" class="btn ghost" id="anreset">Скинути</button>
</div>
</div>
<p class="msg">Аналізатор слухає мікрофон і вгадує акорд за звучанням. Найкраще він чує одну гітару в тихій кімнаті,
з телефоном за пів метра — метр від гітари. Інструменти, голос чи музика поруч його плутають. Акорди з однаковими нотами
(наприклад, Asus2 і Esus4) розрізнити можна лише за басом, а мікрофон телефона бас чує погано. Темп рахується за
ударами по струнах: якщо граєте восьмими (вниз-вгору), він може показати вдвічі швидший темп — тоді натисніть «÷2».
Бій: четвірка — 4 рівні удари в такті, шістка — 6 ударів (↓ ↓ ↑ ↑ ↓ ↑), вісімка — 8 рівних ударів (↓↑ ↓↑ ↓↑ ↓↑).
Рівні повільні удари прилад відрізняє від швидких лише за швидкістю, тому якщо він помиляється, натисніть назву бою, щоб зафіксувати його.</p>
<dialog id="andlg" class="dlg" aria-labelledby="andlgh">
<h3 id="andlgh" class="th">Налаштування аналізатора</h3>
<label class="tsens">Чутливість до ударів <input type="range" id="anthr" min="1.2" max="5" step="0.1" aria-label="Чутливість до ударів"></label>
<p class="msg" style="margin:0 0 8px">Праворуч — чутливіше (чує тихі удари, але й зайві звуки). Ліворуч — лише сильні удари.</p>
<label class="tchk"><input type="checkbox" id="anall"> Септакорди, sus і квінтакорди (інакше — лише мажор і мінор)</label>
<p style="text-align:right;margin:12px 0 0"><button type="button" class="btn" id="anok">Готово</button></p>
</dialog>
`;

let shown = false, own = false, node = null, nodeAc = null, factor = 1;
const smooth = chordSmoother(), tempo = tempoTracker(), fallback = onsetDetector();
const hist = [];

/** Акорд у вибраному режимі: без «усіх акордів» септакорд стає тризвуком, sus і квінтакорд не показуємо. */
function simplify(ch) {
  if (!ch || set.all) return ch;
  if (ch.type === "7" || ch.type === "maj7" || ch.type === "m7") {
    const ty = ch.type === "m7" ? "m" : "", t = TYPES.find(x => x[0] === ty);
    return {...ch, name: ROOTS[ch.root] + ty, type: ty, typeName: t[1], pcs: t[2].map(d => (ch.root + d) % 12)};
  }
  return ch.type === "" || ch.type === "m" ? ch : null;
}

function drawChroma(c, pcs) {
  const box = $("anchroma"), mx = c ? Math.max(...c) : 0;
  // підписуємо лише ноти без дієзів: на вузькому екрані «Соль♯» не вміщається
  if (!box.children.length) box.innerHTML = PC_NAMES.map(n => `<span><i></i><b>${n.includes("♯") ? "♯" : n}</b></span>`).join("");
  [].forEach.call(box.children, (s, k) => {
    s.firstChild.style.height = (mx ? Math.round(100 * c[k] / mx) : 0) + "%";
    s.classList.toggle("in", !!pcs && pcs.includes(k));
  });
}

function showChord(ch) {
  $("anch").textContent = ch ? ch.name : "—";
  $("antype").textContent = ch ? ch.typeName + " · " + ch.pcs.map(k => PC_NAMES[k]).join(" ") : "Зіграйте акорд";
}
function pushHist(ch) {
  if (hist.length && hist[hist.length - 1] === ch.name) return; // той самий акорд ще раз — не дублюємо
  hist.push(ch.name); if (hist.length > HIST) hist.shift();
  $("anhist").innerHTML = hist.map((n, i) => `<b${i === hist.length - 1 ? ' class="last"' : ""}>${n}</b>`).join("");
}

function handleSpec(db, sr, fft, level) {
  if (!shown) return;
  const loud = level > gate();
  const {chord, c} = chordFromSpectrum(db, sr, fft);
  const ch = simplify(chord);
  const r = smooth.step(ch, loud, c);
  if (r.changed) { showChord(r.cur); if (r.cur) pushHist(r.cur); }
  drawChroma(loud ? c : null, r.cur && r.cur.pcs);
  // без AudioWorklet — удари за спектром (час — з точністю до кадру, ~90 мс)
  if (!node && fallback.step(db, sr, fft, level, gate())) beat(performance.now() / 1000, 1);
}

function beat(t, w) {
  tempo.add(t, w);
  const b = $("anbeat"); b.classList.remove("on"); void b.offsetWidth; b.classList.add("on");
}

function showTempo() {
  if (!shown) return;
  const now = nodeAc ? nodeAc.currentTime : performance.now() / 1000, r = tempo.get(now);
  const el = $("anbpm");
  if (!r) { el.textContent = "—"; el.classList.remove("dim"); $("antmsg").textContent = tempo.count() ? "Слухаю удари…" : "Грайте рівно — темп з'явиться за 4–5 ударів"; return; }
  el.textContent = Math.round(r.bpm * factor);
  el.classList.toggle("dim", r.paused);
  $("antmsg").textContent = r.paused ? "Пауза — показано останній темп"
    : (r.conf < 0.35 ? "Темп ще не певний · " : "") + "відхилення ударів ±" + Math.round(r.jitter) + " мс";
}

// бій: автоматично показуємо, лише коли той самий результат тримається 3 оновлення поспіль
let boyCand = null, boyN = 0, boyAuto = null;
function showBoy() {
  if (!shown) return;
  const found = classifyBoy(tempo.times());
  if (found === boyCand) boyN++; else { boyCand = found; boyN = 1; }
  if (boyN >= 3 || !found) boyAuto = found;
  const name = id => BOYS.find(b => b.id === id).name;
  const el = $("anboy"), msg = $("anbmsg");
  if (set.pat !== "auto") {
    el.textContent = name(set.pat) + " 🔒";
    msg.textContent = !boyAuto ? "Бій зафіксовано вручну"
      : boyAuto === set.pat ? "Зафіксовано · гра збігається з боєм" : "Зафіксовано · на слух зараз схоже на «" + name(boyAuto) + "»";
  } else {
    el.textContent = boyAuto ? name(boyAuto) : "—";
    msg.textContent = boyAuto ? BOYS.find(b => b.id === boyAuto).hint : tempo.count() < 8 ? "Бій визначається автоматично — потрібно 8 ударів" : "Бій не розпізнано — зіграйте рівніше або зафіксуйте його";
  }
  [].forEach.call($("anpat").children, b => { const on = b.dataset.pat === set.pat; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
}

/** Під'єднати детектор ударів до мікрофона pitch.js (новий AudioContext — новий вузол). */
function attach() {
  const m = micSource();
  if (!m || m.ac === nodeAc || !window.AudioWorkletNode || !m.ac.audioWorklet) return;
  const ac = m.ac; nodeAc = ac; node = null;
  ac.audioWorklet.addModule(new URL("../core/onset-worklet.js", import.meta.url)).then(() => {
    if (nodeAc !== ac || ac.state === "closed") return;
    const n = new AudioWorkletNode(ac, "onset-processor");
    n.port.onmessage = e => { const d = e.data; if (d.type === "onset" && shown) beat(d.t, d.flux); };
    // gap — після удару 80 мс нічого не приймаємо (удар медіатором по 6 струнах триває 20–60 мс)
    n.port.postMessage({thr: set.thr, gate: Math.max(0.003, 1.5 * gate()), gap: 0.08});
    const mute = ac.createGain(); mute.gain.value = 0; // вузол має бути під'єднаний до виходу, але звук не потрібен
    m.src.connect(n); n.connect(mute); mute.connect(ac.destination);
    node = n;
  }).catch(e => { console.warn("Детектор ударів недоступний:", e); });
}

const STATUS = {requesting: "Чекаю дозволу на мікрофон…", tap: "Торкніться екрана, щоб увімкнути звук", on: "Слухаю",
  off: "Мікрофон вимкнено", unsupported: "Браузер не дає доступу до мікрофона", error: "Мікрофон недоступний — перевірте дозвіл у браузері"};

function init() {
  onSpectrum(handleSpec);
  onStatus(st => {
    if (st === "on") attach();
    if (st === "off") { node = null; nodeAc = null; smooth.reset(); tempo.reset(); boyAuto = null; boyCand = null; showChord(null); drawChroma(null); }
    $("anstat").textContent = STATUS[st] || "";
  });
  tempo.setFast(set.pat === "4");
  setInterval(() => { showTempo(); showBoy(); }, 250);
  $("anpat").onclick = e => { const b = e.target.closest("[data-pat]"); if (!b) return; set.pat = b.dataset.pat; save(); tempo.setFast(set.pat === "4"); showBoy(); };
  drawChroma(null);
  $("anhalf").onclick = () => { factor = factor > 0.5 ? factor / 2 : factor; showTempo(); };
  $("andbl").onclick = () => { factor = factor < 2 ? factor * 2 : factor; showTempo(); };
  $("anreset").onclick = () => { tempo.reset(); boyAuto = null; boyCand = null; factor = 1; hist.length = 0; $("anhist").innerHTML = '<span class="msg">ще нічого</span>'; showTempo(); showBoy(); };
  const dlg = $("andlg"), thr = $("anthr"), all = $("anall");
  // повзунок: праворуч — чутливіше, тобто менший поріг
  thr.value = (6.2 - set.thr).toFixed(1); all.checked = set.all;
  thr.oninput = () => { set.thr = Math.round((6.2 - +thr.value) * 10) / 10; save(); if (node) node.port.postMessage({thr: set.thr}); };
  all.onchange = () => { set.all = all.checked; save(); smooth.reset(); };
  $("anset").onclick = () => { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); };
  $("anok").onclick = () => { if (dlg.close) dlg.close(); else dlg.removeAttribute("open"); };
  dlg.addEventListener("click", e => { if (e.target === dlg && dlg.close) dlg.close(); }); // дотик поза віконцем
}

function onShow() {
  shown = true;
  if (!isListening()) { own = true; startMic(); } else attach();
}
function onHide() { shown = false; if (own) { own = false; stopMic(); } }

export default {id: "analyzer", title: "Аналізатор", html, init, onShow, onHide};
