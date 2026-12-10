// Розділ «Метроном». Незалежний: має власний AudioContext.
import {$} from "../core/dom.js";
import {mark} from "../core/state.js";

const html = `
<div class="card center">
<svg class="pend" id="pend" viewBox="0 0 120 150" aria-hidden="true">
<path class="pend-body" d="M38 140 L50 12 H70 L82 140 Z"/>
<g id="parm"><line class="pend-arm" x1="60" y1="128" x2="60" y2="18"/><rect class="pend-bob" id="pbob" x="51" y="50" width="18" height="14" rx="3"/></g>
<circle class="pend-pivot" cx="60" cy="128" r="4"/>
</svg>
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
  const now = mac.currentTime;
  while (beats.length > 1 && beats[1].t <= now) beats.shift();
  const a = beats[0];
  if (!a || now < a.t) return;
  const nextT = beats[1] ? beats[1].t : a.t + 60 / bpm;
  const f = Math.min(1, (now - a.t) / (nextT - a.t));
  const ang = reduce.matches ? 0 : SWING * Math.cos(Math.PI * (a.k + f));
  arm.style.transform = "rotate(" + ang.toFixed(2) + "deg)";
}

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
    beats.push({t: nextT, k: beat});
    const d = nextT - mac.currentTime;
    setTimeout(() => { [].forEach.call(dots.children, (x, i) => x.classList.toggle("beat", i === b)); }, Math.max(0, d * 1000));
    nextT += 60 / bpm; beat++;
  }
}

function toggle() {
  if (run) {
    run = false; clearInterval(mt); mac.close(); $("mgo").textContent = "Старт";
    [].forEach.call(dots.children, x => x.classList.remove("beat"));
    cancelAnimationFrame(raf); beats = [];
    arm.classList.add("rest"); arm.style.transform = "";
    return;
  }
  mac = new (window.AudioContext || window.webkitAudioContext)();
  run = true; beat = 0; nextT = mac.currentTime + 0.05; mt = setInterval(sched, 25);
  arm.classList.remove("rest"); arm.style.transform = reduce.matches ? "" : "rotate(" + SWING + "deg)";
  raf = requestAnimationFrame(swing);
  $("mgo").textContent = "Стоп"; mark();
}

function init() {
  dots = $("dots"); arm = $("parm"); bob = $("pbob"); placeBob();
  for (let k = 0; k < BEATS; k++) dots.appendChild(document.createElement("b"));
  $("bpm").oninput = function () { setBpm(+this.value); };
  $("bm").onclick = () => setBpm(bpm - 1);
  $("bp").onclick = () => setBpm(bpm + 1);
  $("mgo").onclick = toggle;
}

export default {id: "metro", title: "Метроном", html, init};
