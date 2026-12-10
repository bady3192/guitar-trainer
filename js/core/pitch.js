// Мікрофон і визначення висоти звуку. Спільне джерело для Тюнера й Тренажера.
//   onPitch(fn)  — fn(f) кожні 90 мс; f у Гц, або -1, якщо тихо
//   onStatus(fn) — fn(status, detail): "requesting" | "tap" | "on" | "off" | "unsupported" | "error"
//                  "tap" — браузер не дав запустити звук без дотику: слухання почнеться
//                  після першого дотику до екрана (або натискання клавіші)
//   onLevel(fn)  — fn(rms) кожні 90 мс: гучність сигналу 0…1 (для індикатора й калібрування)
//   startMic() / stopMic() / toggleMic() / isListening()
//   Чутливість: тихіше за поріг gate() вважається тишею. Поріг береться з калібрування
//   шуму (calibrate) і повзунка чутливості (setSens); зберігається в localStorage
//   "gt1-tcal" окремо від прогресу, бо мікрофон і шум у кожного пристрою свої.
import {mark} from "./state.js";

const pitchListeners = [], statusListeners = [], levelListeners = [];
const GATE = 0.012, CAL_KEY = "gt1-tcal";
let ac, an, buf, timer, stream = null, starting = false;

let tcal = {};    // {gate: поріг із калібрування, noise, sens: −5…5}
try { tcal = JSON.parse(localStorage.getItem(CAL_KEY)) || {}; } catch (e) {}
function saveCal() { try { localStorage.setItem(CAL_KEY, JSON.stringify(tcal)); } catch (e) {} }

/** Поточний поріг тиші з урахуванням чутливості (вища чутливість — нижчий поріг). */
export function gate() { return (tcal.gate || GATE) * Math.pow(2, -(tcal.sens || 0) / 2.5); }
export function getSens() { return tcal.sens || 0; }
export function getCal() { return tcal; }
export function setSens(v) { tcal.sens = v; saveCal(); }
/** Калібрування: noise — типова гучність тиші (RMS). Поріг ставимо втричі вище, але в розумних межах. */
export function calibrate(noise) {
  tcal.noise = noise; tcal.gate = Math.max(0.003, Math.min(0.08, noise * 3)); tcal.sens = 0; tcal.t = Date.now(); saveCal();
}

export function onPitch(fn) { pitchListeners.push(fn); }
export function onLevel(fn) { levelListeners.push(fn); }
export function onStatus(fn) { statusListeners.push(fn); }
export function isListening() { return !!stream; }
function status(s, detail) { statusListeners.forEach(fn => fn(s, detail)); }

export function rms(b) { let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * b[i]; return Math.sqrt(s / b.length); }

/** Автокореляційний алгоритм: повертає частоту в Гц або -1 для тиші (тихіше за поріг g). */
export function detect(b, sr, g = GATE) {
  let n = b.length, i, j;
  if (rms(b) < g) return -1;
  let r1 = 0, r2 = n - 1; const th = 0.2;
  for (i = 0; i < n / 2; i++) if (Math.abs(b[i]) < th) { r1 = i; break; }
  for (i = 1; i < n / 2; i++) if (Math.abs(b[n - i]) < th) { r2 = n - i; break; }
  b = b.slice(r1, r2); n = b.length;
  const c = new Array(n).fill(0);
  for (i = 0; i < n; i++) for (j = 0; j < n - i; j++) c[i] += b[j] * b[j + i];
  let d = 0; while (c[d] > c[d + 1]) d++;
  let mv = -1, mp = -1;
  for (i = d; i < n; i++) if (c[i] > mv) { mv = c[i]; mp = i; }
  let T = mp; const x1 = c[T - 1], x2 = c[T], x3 = c[T + 1], a = (x1 + x3 - 2 * x2) / 2, bb = (x3 - x1) / 2;
  if (a) T = T - bb / (2 * a);
  return sr / T;
}

function tick() {
  an.getFloatTimeDomainData(buf);
  const lv = rms(buf);
  levelListeners.forEach(fn => fn(lv));
  const f = lv < gate() ? -1 : detect(buf, ac.sampleRate, 0);
  pitchListeners.forEach(fn => fn(f));
}

export function stopMic() {
  starting = false; // якщо дозвіл ще не дали, мікрофон закриється одразу після нього
  if (!stream) return;
  clearInterval(timer); stream.getTracks().forEach(t => t.stop()); stream = null; ac.close();
  status("off");
}

/** Якщо браузер не дав запустити звук без дотику — чекаємо першого дотику. */
function needTap() {
  if (!ac || ac.state === "running") return;
  status("tap");
  const go = () => {
    ["pointerdown", "keydown"].forEach(e => document.removeEventListener(e, go, true));
    if (ac && stream && ac.state !== "closed") ac.resume().then(() => { if (stream) status("on"); });
  };
  ["pointerdown", "keydown"].forEach(e => document.addEventListener(e, go, true));
}

export function startMic() {
  if (stream || starting) return;
  starting = true;
  status("requesting");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { starting = false; status("unsupported"); return; }
  navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}}).then(s => {
    if (!starting) { s.getTracks().forEach(t => t.stop()); return; } // встигли вимкнути
    starting = false; stream = s; ac = new (window.AudioContext || window.webkitAudioContext)(); an = ac.createAnalyser(); an.fftSize = 2048; buf = new Float32Array(an.fftSize);
    ac.resume(); ac.createMediaStreamSource(s).connect(an); timer = setInterval(tick, 90);
    status("on"); mark();
    setTimeout(needTap, 300);
  }).catch(e => { starting = false; status("error", (e && e.name) || "помилка"); });
}

export function toggleMic() { if (stream) stopMic(); else startMic(); }
