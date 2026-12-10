// Розділ «Метроном». Незалежний: має власний AudioContext.
import {$} from "../core/dom.js";
import {mark} from "../core/state.js";

const html = `
<div class="card center">
<div class="big" id="bpmv">80</div>
<p class="msg" style="margin-top:0">ударів на хвилину</p>
<input type="range" id="bpm" min="40" max="200" value="80" aria-label="Темп">
<div class="dots" id="dots"></div>
<p><button class="btn ghost" id="bm">−</button> <button class="btn ghost" id="bp">+</button></p>
<p><button class="btn" id="mgo">Старт</button></p>
</div>
<p class="msg">Починайте повільно: 60–70 уд/хв. Прискорюйте темп, лише коли акорд звучить чисто.</p>`;

const BEATS = 4, MIN = 40, MAX = 200;
let bpm = 80, run = false, mac, beat = 0, nextT = 0, mt, dots;

function setBpm(v) { bpm = Math.max(MIN, Math.min(MAX, v)); $("bpm").value = bpm; $("bpmv").textContent = bpm; }

function click(t, accent) {
  const o = mac.createOscillator(), g = mac.createGain();
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  o.connect(g); g.connect(mac.destination); o.start(t); o.stop(t + 0.06);
}

function sched() {
  while (nextT < mac.currentTime + 0.15) {
    const b = beat % BEATS;
    click(nextT, b === 0);
    const d = nextT - mac.currentTime;
    setTimeout(() => { [].forEach.call(dots.children, (x, i) => x.classList.toggle("beat", i === b)); }, Math.max(0, d * 1000));
    nextT += 60 / bpm; beat++;
  }
}

function toggle() {
  if (run) {
    run = false; clearInterval(mt); mac.close(); $("mgo").textContent = "Старт";
    [].forEach.call(dots.children, x => x.classList.remove("beat"));
    return;
  }
  mac = new (window.AudioContext || window.webkitAudioContext)();
  run = true; beat = 0; nextT = mac.currentTime + 0.05; mt = setInterval(sched, 25);
  $("mgo").textContent = "Стоп"; mark();
}

function init() {
  dots = $("dots");
  for (let k = 0; k < BEATS; k++) dots.appendChild(document.createElement("b"));
  $("bpm").oninput = function () { setBpm(+this.value); };
  $("bm").onclick = () => setBpm(bpm - 1);
  $("bp").onclick = () => setBpm(bpm + 1);
  $("mgo").onclick = toggle;
}

export default {id: "metro", title: "Метроном", html, init};
