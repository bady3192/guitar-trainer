// Мікрофон і визначення висоти звуку. Спільне джерело для Тюнера й Тренажера.
//   onPitch(fn)  — fn(f) кожні 90 мс; f у Гц, або -1, якщо тихо
//   onStatus(fn) — fn(status, detail): "requesting" | "tap" | "on" | "off" | "unsupported" | "error"
//                  "tap" — браузер не дав запустити звук без дотику: слухання почнеться
//                  після першого дотику до екрана (або натискання клавіші)
//   onLevel(fn)  — fn(rms, raw) кожні 90 мс: гучність сигналу 0…1 після фільтра шуму і без нього
//                  (для індикатора й калібрування)
//   onSpectrum(fn) — fn(db, sampleRate, fftSize, rms) кожні 90 мс: спектр у дБ (16384 точки, для
//                  перевірки акорду в core/chroma.js); рахується, лише коли є підписники
//   startMic() / stopMic() / toggleMic() / isListening()
//   Чутливість: тихіше за поріг gate() вважається тишею. Поріг береться з калібрування
//   шуму (calibrate) і повзунка чутливості (setSens); зберігається в localStorage
//   "gt1-tcal" окремо від прогресу, бо мікрофон і шум у кожного пристрою свої.
//   Фільтр шуму (core/denoise.js): смуга гітари 60 Гц…5 кГц без гулу 50 Гц, перевірка «чистоти» тону
//   й адаптивний поріг фонового шуму. Вмикається/вимикається setFilter (tcal.nf === false — вимкнено).
//   Спектр і рівень для акордів (onSpectrum) — без фільтра, як і поріг gate(): перевірку акордів фільтр не змінює.
//   Для визначення висоти — свій поріг pitchGate(): калібрування після фільтра + адаптивний шум.
import {mark} from "./state.js";
import {connectFilter, noiseFloor, adaptiveGate, needClarity} from "./denoise.js";

const pitchListeners = [], statusListeners = [], levelListeners = [], specListeners = [];
export const SPEC_FFT = 16384;
const GATE = 0.012, CAL_KEY = "gt1-tcal";
let ac, an, anR, an2, spec, buf, bufR, timer, stream = null, starting = false, src = null, fout = null;
const floor = noiseFloor();

// {gate: поріг із калібрування, noise, fgate/fnoise — те саме після фільтра шуму, sens: −5…5,
//  nf: false — фільтр шуму вимкнено}
let tcal = {};
try { tcal = JSON.parse(localStorage.getItem(CAL_KEY)) || {}; } catch (e) {}
function saveCal() { try { localStorage.setItem(CAL_KEY, JSON.stringify(tcal)); } catch (e) {} }

/** Поточний поріг тиші з урахуванням чутливості (вища чутливість — нижчий поріг). */
export function gate() { return (tcal.gate || GATE) * Math.pow(2, -(tcal.sens || 0) / 2.5); }
export function getSens() { return tcal.sens || 0; }
export function getCal() { return tcal; }
export function setSens(v) { tcal.sens = v; saveCal(); }
export function filterOn() { return tcal.nf !== false; }
/** Увімкнути/вимкнути фільтр шуму (діє одразу, якщо мікрофон уже слухає). */
export function setFilter(on) { tcal.nf = !!on; saveCal(); floor.reset(); if (stream) wire(); }
/** Поточний фоновий шум (RMS) за адаптивною оцінкою, 0 — ще невідомо. */
export function noiseLevel() { return floor.get(); }
/** Поріг тиші для визначення висоти: калібрований, піднятий до рівня фонового шуму (якщо фільтр увімкнено). */
export function pitchGate() { return filterOn() ? adaptiveGate(fgate(), floor.get()) : gate(); }
/** Калібрований поріг для сигналу після фільтра (з урахуванням чутливості). Без калібрування — як gate(). */
function fgate() { return tcal.fgate ? tcal.fgate * Math.pow(2, -(tcal.sens || 0) / 2.5) : gate(); }
const calGate = noise => Math.max(0.003, Math.min(0.08, noise * 3));
/** Калібрування: noise — типова гучність тиші (RMS) без фільтра, fnoise — після фільтра шуму.
 *  Поріг ставимо втричі вище, але в розумних межах. */
export function calibrate(noise, fnoise) {
  tcal.noise = noise; tcal.gate = calGate(noise);
  if (fnoise >= 0) { tcal.fnoise = fnoise; tcal.fgate = calGate(fnoise); }
  tcal.sens = 0; tcal.t = Date.now(); saveCal();
}

export function onPitch(fn) { pitchListeners.push(fn); }
export function onLevel(fn) { levelListeners.push(fn); }
export function onSpectrum(fn) { specListeners.push(fn); }
export function onStatus(fn) { statusListeners.push(fn); }
export function isListening() { return !!stream; }
function status(s, detail) { statusListeners.forEach(fn => fn(s, detail)); }

export function rms(b) { let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * b[i]; return Math.sqrt(s / b.length); }

/** Чистота тону останнього виклику detect(): нормована кореляція сигналу з собою, зсунутим на період
 *  (1 — ідеально періодичний звук, близько 0 — шум). */
export let clarity = 0;
/** Автокореляційний алгоритм: повертає частоту в Гц або -1 для тиші (тихіше за поріг g)
 *  чи шуму (чистота тону нижча за minClar). */
export function detect(b, sr, g = GATE, minClar = 0) {
  let n = b.length, i, j;
  clarity = 0;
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
  if (mp <= 0 || mp >= n - 1) return -1;
  // нормована кореляція на знайденому періоді (лише частина, що перекривається)
  let e0 = 0, e1 = 0; for (j = 0; j < n - mp; j++) { e0 += b[j] * b[j]; e1 += b[j + mp] * b[j + mp]; }
  clarity = e0 && e1 ? c[mp] / Math.sqrt(e0 * e1) : 0;
  if (clarity < minClar) return -1;
  // уточнюємо період за кореляцією, поділеною на кількість доданків: без цього пік зсувається
  // до коротшого періоду і тюнер завищує низькі ноти (Мі 6-ї струни — на ~20 центів)
  const cn = k => c[k] / (n - k);
  while (mp + 2 < n && cn(mp + 1) > cn(mp)) mp++;
  while (mp > 1 && cn(mp - 1) > cn(mp)) mp--;
  let T = mp; const x1 = cn(T - 1), x2 = cn(T), x3 = cn(T + 1), a = (x1 + x3 - 2 * x2) / 2, bb = (x3 - x1) / 2;
  if (a) T = T - bb / (2 * a);
  return sr / T;
}

function tick() {
  an.getFloatTimeDomainData(buf);
  const lv = rms(buf);
  let raw = lv; if (fout !== src) { anR.getFloatTimeDomainData(bufR); raw = rms(bufR); }
  levelListeners.forEach(fn => fn(lv, raw));
  let f;
  if (filterOn()) {
    const cl = needClarity(lv, fgate(), floor.get());
    f = cl < 0 ? -1 : detect(buf, ac.sampleRate, 0, cl);
    floor.update(lv, f > 0);
  } else f = lv < gate() ? -1 : detect(buf, ac.sampleRate, 0);
  pitchListeners.forEach(fn => fn(f));
  if (specListeners.length) { an2.getFloatFrequencyData(spec); specListeners.forEach(fn => fn(spec, ac.sampleRate, SPEC_FFT, raw)); }
}

/** Під'єднати аналізатор висоти до мікрофона: через фільтр шуму або напряму. */
function wire() {
  if (fout && fout !== src) { try { fout.disconnect(); } catch (e) {} }
  try { src.disconnect(); } catch (e) {} // старий ланцюжок фільтрів більше ніде не під'єднаний
  src.connect(an2); src.connect(anR);
  fout = filterOn() ? connectFilter(ac, src) : src;
  fout.connect(an);
}

export function stopMic() {
  starting = false; // якщо дозвіл ще не дали, мікрофон закриється одразу після нього
  if (!stream) return;
  clearInterval(timer); stream.getTracks().forEach(t => t.stop()); stream = null; ac.close(); src = fout = null;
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
    anR = ac.createAnalyser(); anR.fftSize = 2048; bufR = new Float32Array(anR.fftSize); // рівень без фільтра
    // другий аналізатор — довге вікно (~0,35 с) для спектра акорду, без згладжування
    an2 = ac.createAnalyser(); an2.fftSize = SPEC_FFT; an2.smoothingTimeConstant = 0; spec = new Float32Array(SPEC_FFT / 2);
    ac.resume(); src = ac.createMediaStreamSource(s); floor.reset(); wire(); timer = setInterval(tick, 90);
    status("on"); mark();
    setTimeout(needTap, 300);
  }).catch(e => { starting = false; status("error", (e && e.name) || "помилка"); });
}

export function toggleMic() { if (stream) stopMic(); else startMic(); }
