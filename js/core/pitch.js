// Мікрофон і визначення висоти звуку. Спільне джерело для Тюнера й Тренажера.
//   onPitch(fn)  — fn(f) кожні 90 мс; f у Гц, або -1, якщо тихо
//   onStatus(fn) — fn(status, detail): "requesting" | "on" | "off" | "unsupported" | "error"
//   startMic() / stopMic() / toggleMic() / isListening()
import {mark} from "./state.js";

const pitchListeners = [], statusListeners = [];
let ac, an, buf, timer, stream = null;

export function onPitch(fn) { pitchListeners.push(fn); }
export function onStatus(fn) { statusListeners.push(fn); }
export function isListening() { return !!stream; }
function status(s, detail) { statusListeners.forEach(fn => fn(s, detail)); }

/** Автокореляційний алгоритм: повертає частоту в Гц або -1 для тиші. */
export function detect(b, sr) {
  let n = b.length, rms = 0, i, j;
  for (i = 0; i < n; i++) rms += b[i] * b[i];
  if (Math.sqrt(rms / n) < 0.012) return -1;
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
  const f = detect(buf, ac.sampleRate);
  pitchListeners.forEach(fn => fn(f));
}

export function stopMic() {
  if (!stream) return;
  clearInterval(timer); stream.getTracks().forEach(t => t.stop()); stream = null; ac.close();
  status("off");
}

export function startMic() {
  status("requesting");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { status("unsupported"); return; }
  navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}}).then(s => {
    stream = s; ac = new (window.AudioContext || window.webkitAudioContext)(); an = ac.createAnalyser(); an.fftSize = 2048; buf = new Float32Array(an.fftSize);
    ac.resume(); ac.createMediaStreamSource(s).connect(an); timer = setInterval(tick, 90);
    status("on"); mark();
  }).catch(e => status("error", (e && e.name) || "помилка"));
}

export function toggleMic() { if (stream) stopMic(); else startMic(); }
