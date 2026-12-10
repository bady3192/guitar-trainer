// Розділ «Тюнер». Слухає спільний мікрофон із core/pitch.js.
import {$} from "../core/dom.js";
import {onPitch, onStatus, toggleMic} from "../core/pitch.js";

const STRINGS = [["E2",82.41],["A2",110],["D3",146.83],["G3",196],["B3",246.94],["E4",329.63]];

const html = `
<div class="card">
<div class="big" id="note">—</div>
<p class="center msg" id="hz">Натисніть «Увімкнути» та вдарте по відкритій струні</p>
<div class="meter"><i></i><div class="needle" id="needle"></div></div>
<p class="center" id="hint" style="min-height:24px;margin:0"></p>
<div class="strings" id="strs"></div>
<p class="center"><button class="btn" id="micBtn">Увімкнути мікрофон</button></p>
</div>
<p class="msg">Стандартний стрій, від товстої струни до тонкої: E A D G B E. Налаштовуйте в тихому місці.</p>`;

const STATUS_TEXT = {
  requesting: () => "Запитую доступ до мікрофона…",
  unsupported: () => "Цей екран не має доступу до мікрофона. Відкрийте сторінку напряму в браузері Chrome.",
  on: () => "Слухаю… вдарте по струні",
  error: name => "Мікрофон недоступний (" + name + "). Дозвольте його в налаштуваннях браузера або відкрийте сторінку напряму в Chrome.",
};

let strs;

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
    if (st === "on") $("micBtn").textContent = "Вимкнути";
    if (st === "off") { $("micBtn").textContent = "Увімкнути мікрофон"; return; }
    $("hz").textContent = STATUS_TEXT[st](detail);
  });
  $("micBtn").onclick = toggleMic;
}

export default {id: "tuner", title: "Тюнер", html, init};
