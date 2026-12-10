// Розділ «Тюнер». Слухає спільний мікрофон із core/pitch.js.
// Калібрування й чутливість змінюють поріг тиші в pitch.js, тож діють і на Тренажер нот.
// Кнопки вмикання немає: мікрофон вмикається, коли відкрито вкладку «Тюнер», і
// вимикається, коли з неї йдуть (якщо його вмикав саме тюнер).
import {$} from "../core/dom.js";
import {onPitch, onStatus, onLevel, startMic, stopMic, isListening, gate, getSens, setSens, getCal, calibrate} from "../core/pitch.js";

const STRINGS = [["E2",82.41],["A2",110],["D3",146.83],["G3",196],["B3",246.94],["E4",329.63]];

const html = `
<div class="card">
<div class="big" id="note">—</div>
<p class="center msg" id="hz">Вдарте по відкритій струні</p>
<div class="meter"><i></i><div class="needle" id="needle"></div></div>
<p class="center" id="hint" style="min-height:24px;margin:0"></p>
<div class="strings" id="strs"></div>
<p class="center" id="micRetry" hidden><button class="btn" id="micBtn">Спробувати ще раз</button></p>
</div>
<div class="card">
<h3 class="th">Чутливість мікрофона</h3>
<p class="msg" id="tcalmsg"></p>
<div class="tlevel" aria-hidden="true"><i id="tlvl"></i><b id="tgate"></b></div>
<label class="tsens">Чутливість <input type="range" id="tsens" min="-5" max="5" step="1" aria-label="Чутливість мікрофона"></label>
<p><button class="btn ghost" id="tcal">Калібрувати</button></p>
</div>
<p class="msg">Стандартний стрій, від товстої струни до тонкої: E A D G B E. Налаштовуйте в тихому місці.</p>`;

const STATUS_TEXT = {
  requesting: () => "Запитую доступ до мікрофона…",
  tap: () => "Торкніться екрана, щоб тюнер почав слухати",
  unsupported: () => "Цей екран не має доступу до мікрофона. Відкрийте сторінку напряму в браузері Chrome.",
  on: () => "Слухаю… вдарте по струні",
  error: name => "Мікрофон недоступний (" + name + "). Дозвольте його в налаштуваннях браузера або відкрийте сторінку напряму в Chrome.",
};

const CAL_SECS = 2;
let strs, calLevels = null, calTimer = 0, own = false, shown = false;

// Індикатор: від −70 до 0 дБ. Риска — поріг: тихіші звуки тюнер ігнорує.
function db(v) { return 20 * Math.log10(Math.max(v, 1e-4)); }
function pos(v) { return Math.max(0, Math.min(100, (db(v) + 70) / 70 * 100)); }
function drawGate() { $("tgate").style.left = pos(gate()) + "%"; }
function showCal() {
  const c = getCal();
  $("tcalmsg").textContent = c.gate
    ? "Відкалібровано: шум " + Math.round(db(c.noise)) + " дБ. Зелене — рівень звуку; тюнер реагує, лише коли він правіше червоної риски."
    : "Якщо тюнер ловить шум або не чує тиху струну, відкалібруйте: 2 секунди тиші. Зелене — рівень звуку; тюнер реагує, лише коли він правіше червоної риски.";
  drawGate();
}

function startCal() {
  if (calLevels) return;
  const go = () => {
    calLevels = []; $("tcal").disabled = true;
    $("tcalmsg").textContent = "Тиша " + CAL_SECS + " секунди… не торкайтеся струн.";
    calTimer = setTimeout(finishCal, CAL_SECS * 1000);
  };
  if (isListening()) { go(); return; }
  startMic();
  // Чекаємо, поки мікрофон увімкнеться (або повідомлення про помилку з’явиться в #hz).
  let n = 0; const w = setInterval(() => { if (isListening()) { clearInterval(w); go(); } else if (++n > 50) clearInterval(w); }, 100);
}

function finishCal() {
  const a = calLevels.slice().sort((x, y) => x - y); calLevels = null; $("tcal").disabled = false;
  if (a.length < 5) { $("tcalmsg").textContent = "Не вдалося послухати мікрофон. Спробуйте ще раз."; return; }
  calibrate(a[Math.floor(a.length * 0.9)]);
  $("tsens").value = 0; showCal();
}

function show(f) {
  if (f < 60 || f > 400 || !isFinite(f)) return;
  let best = 0, bc = 1e9;
  STRINGS.forEach((s, i) => { const c = 1200 * Math.log(f / s[1]) / Math.LN2; if (Math.abs(c) < Math.abs(bc)) { bc = c; best = i; } });
  const cents = Math.max(-50, Math.min(50, bc));
  $("note").textContent = STRINGS[best][0].replace(/\d/, "");
  $("hz").textContent = f.toFixed(1) + " Гц";
  const nd = $("needle"); nd.style.left = (50 + cents) + "%";
  const ok = Math.abs(bc) < 5; nd.style.background = ok ? "var(--ok)" : "var(--bad)";
  $("hint").textContent = ok ? "Чисто ✓" : (bc < 0 ? "Низько — підтягніть струну" : "Високо — послабте струну");
  [].forEach.call(strs.children, (e, i) => e.classList.toggle("hit", i === best));
}

function init() {
  strs = $("strs");
  STRINGS.forEach(s => { const e = document.createElement("span"); e.textContent = s[0].replace(/\d/, ""); strs.appendChild(e); });
  onPitch(show);
  onStatus((st, detail) => {
    $("micRetry").hidden = st !== "error" && st !== "unsupported";
    if (st === "off") {
      $("tlvl").style.width = "0"; $("note").textContent = "—"; $("hint").textContent = "";
      $("hz").textContent = "Вдарте по відкритій струні";
      if (calLevels) { clearTimeout(calTimer); calLevels = null; $("tcal").disabled = false; showCal(); }
      return;
    }
    $("hz").textContent = STATUS_TEXT[st](detail);
  });
  $("micBtn").onclick = () => { own = true; startMic(); };
  onLevel(v => { $("tlvl").style.width = pos(v) + "%"; if (calLevels) calLevels.push(v); });
  $("tsens").value = getSens();
  $("tsens").oninput = function () { setSens(+this.value); drawGate(); };
  $("tcal").onclick = startCal;
  showCal();
}

/** Вкладку відкрили: вмикаємо мікрофон (якщо його ще не вмикав тренажер). */
function onShow() { shown = true; if (!isListening()) { own = true; startMic(); } }
/** Вкладку закрили: вимикаємо мікрофон, якщо його вмикав тюнер. */
function onHide() { shown = false; if (own) { own = false; stopMic(); } }

export default {id: "tuner", title: "Тюнер", html, init, onShow, onHide};
