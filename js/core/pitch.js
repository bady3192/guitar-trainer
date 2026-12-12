// Мікрофон і визначення висоти звуку. Спільне джерело для Тюнера й Тренажера.
//   onPitch(fn)  — fn(f) кожні 90 мс; f у Гц, або -1, якщо тихо
//   onStatus(fn) — fn(status, detail): "requesting" | "tap" | "on" | "off" | "unsupported" | "error"
//                  "tap" — браузер не дав запустити звук без дотику: слухання почнеться
//                  після першого дотику до екрана (або натискання клавіші)
//   onLevel(fn)  — fn(rms, raw) кожні 90 мс: гучність сигналу 0…1 після фільтра шуму і без нього
//                  (для індикатора й калібрування)
//   onSpectrum(fn) — fn(db, sampleRate, fftSize, rms) кожні 90 мс: спектр у дБ (16384 точки, для
//                  перевірки акорду в core/chroma.js); рахується, лише коли є підписники
//   onFrame(fn)  — fn(b, sampleRate) кожні 90 мс: сирий кадр 4096 відліків після фільтра шуму (для другого
//                  тюнера на Pitchfinder, core/pfpitch.js); читається, лише коли є підписники
//   startMic() / stopMic() / toggleMic() / isListening() / micSource() — {ac, src} для інших аналізаторів
//   Чутливість: тихіше за поріг gate() вважається тишею. Поріг береться з калібрування
//   шуму (calibrate) і повзунка чутливості (setSens); зберігається в localStorage
//   "gt1-tcal" окремо від прогресу, бо мікрофон і шум у кожного пристрою свої.
//   Фільтр шуму (core/denoise.js): смуга гітари 60 Гц…5 кГц без гулу 50 Гц, перевірка «чистоти» тону
//   й адаптивний поріг фонового шуму. Вмикається/вимикається setFilter (tcal.nf === false — вимкнено).
//   Спектр і рівень для акордів (onSpectrum) — без фільтра, як і поріг gate(): перевірку акордів фільтр не змінює.
//   Для визначення висоти — свій поріг pitchGate(): калібрування після фільтра + адаптивний шум.
import {mark} from "./state.js";
import {connectFilter, noiseFloor, adaptiveGate, needClarity, NF} from "./denoise.js";

const pitchListeners = [], statusListeners = [], levelListeners = [], specListeners = [], frameListeners = [];
export const SPEC_FFT = 16384;
const GATE = 0.012, CAL_KEY = "gt1-tcal";
let ac, an, anR, an2, anL, spec, buf, bufR, bufL, timer, stream = null, starting = false, src = null, fout = null;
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
export function pitchGate() { return filterOn() ? adaptiveGate(fgate(), floor.get(), NF.snrLo, sigLimit()) : gate(); }
/** Калібрований поріг для сигналу після фільтра (з урахуванням чутливості). Без калібрування — як gate(). */
function fgate() { return tcal.fgate ? tcal.fgate * Math.pow(2, -(tcal.sens || 0) / 2.5) : gate(); }
const calGate = (noise, lo) => Math.max(lo, Math.min(0.08, noise * 3));
/** Калібрування: noise — типова гучність тиші (RMS) без фільтра, fnoise — після фільтра шуму;
 *  sig/rsig — гучність тихої частини звучання струни (після фільтра / без нього), 0 — струну не почули.
 *  Поріг ставимо втричі вище за шум, але в розумних межах і не вище за половину звуку струни. */
export function calibrate(noise, fnoise, sig = 0, rsig = 0) {
  tcal.noise = noise; tcal.gate = calGate(noise, 0.003);
  if (rsig > 0) tcal.gate = Math.min(tcal.gate, Math.max(rsig / 2, noise * 1.3));
  if (fnoise >= 0) {
    tcal.fnoise = fnoise; tcal.fgate = calGate(fnoise, 0.001);
    if (sig > 0) tcal.fgate = Math.min(tcal.fgate, Math.max(sig / 2, fnoise * 1.3));
  }
  tcal.fsig = sig > 0 ? sig : undefined;
  tcal.sens = 0; tcal.t = Date.now(); saveCal();
}
/** Межа, вище за яку адаптивний поріг не піднімається: половина почутої при калібруванні струни. */
function sigLimit() { return tcal.fsig ? tcal.fsig / 2 * Math.pow(2, -(tcal.sens || 0) / 2.5) : Infinity; }

export function onPitch(fn) { pitchListeners.push(fn); }
export function onLevel(fn) { levelListeners.push(fn); }
export function onSpectrum(fn) { specListeners.push(fn); }
export function onStatus(fn) { statusListeners.push(fn); }
export function onFrame(fn) { frameListeners.push(fn); }
export function isListening() { return !!stream; }
/** AudioContext і джерело мікрофона, поки мікрофон увімкнений (інакше null). Щоб інші розділи
 *  (Аналізатор: точний час ударів через AudioWorklet) слухали той самий мікрофон, а не відкривали другий. */
export function micSource() { return stream && ac && src ? {ac, src} : null; }
function status(s, detail) { statusListeners.forEach(fn => fn(s, detail)); }

export function rms(b) { let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * b[i]; return Math.sqrt(s / b.length); }

/** Чистота тону останнього виклику detect(): нормована кореляція сигналу з собою, зсунутим на період
 *  (1 — ідеально періодичний звук, близько 0 — шум). */
export let clarity = 0;
/** Нормована кореляція кадру b із собою, зсунутим на k відліків (лише частина, що перекривається). */
function nsdf(b, k) {
  let c = 0, e0 = 0, e1 = 0;
  for (let j = 0; j < b.length - k; j++) { c += b[j] * b[j + k]; e0 += b[j] * b[j]; e1 += b[j + k] * b[j + k]; }
  return e0 && e1 ? c / Math.sqrt(e0 * e1) : 0;
}
/** Найкращий зсув біля L (±3%): [кореляція, зсув]. Кореляцію уточнюємо параболою між сусідніми зсувами:
 *  період зазвичай не ціле число відліків, і без цього коротший період програвав би довшому лише через
 *  округлення (особливо у високих нот). */
function nsdfNear(b, L) {
  let bv = -2, bk = 0;
  for (let k = Math.max(2, Math.floor(L * 0.97)), e = Math.min(b.length - 3, Math.ceil(L * 1.03)); k <= e; k++) {
    const v = nsdf(b, k); if (v > bv) { bv = v; bk = k; }
  }
  const v0 = nsdf(b, bk - 1), v2 = nsdf(b, bk + 1), a = (v0 + v2 - 2 * bv) / 2, d = (v2 - v0) / 2;
  if (a < 0) bv -= d * d / (4 * a);
  return [bv, bk];
}
// Октавні помилки низьких струн. Основний тон Мі 6-ї струни (82 Гц) у мікрофоні телефона затухає швидше
// за 2-гу гармоніку (165 Гц), і найвищий пік автокореляції перескакує на вдвічі коротший період: тюнер
// спочатку показує 80 Гц, а потім 160. Тому перевіряємо вдвічі довший період:
//  - якщо на ньому кадр повторюється помітно краще (на OCT.gain) і чисто (не нижче OCT.sure),
//    справжня нота — октавою нижче;
//  - якщо попередні кадри цієї ж струни (без нового удару) чули ноту октавою нижче (hint) і вдвічі довший
//    період повторюється майже так само добре (не гірше на OCT.keep і не нижче OCT.min) — лишаємо нижчу ноту.
//  Нижче OCT.low Гц не опускаємося: там гітарних нот немає, а фільтр шуму все одно зрізає ці частоти.
//  Перша умова спрацьовувала й на чистих високих нотах посеред звучання (Мі 1-ї струни 330 → 165 Гц,
//  Ре 4-ї 147 → 73 Гц): затухаюча нота майже синусоїда і через два періоди повторюється так само добре.
//  Тому вона діє, лише коли цю (вищу) ноту щойно не чули, і лише якщо в спектрі є непарні гармоніки нижчої
//  ноти (oddShare ≥ OCT.odd). Друга умова (hint) спектр майже не перевіряє: у Мі 6-ї струни через секунду після
//  удару лишається майже лише 165 Гц, і нижчу ноту видно тільки з того, що чули на початку.
//  Але «чули на початку» теж буває хибним: кадр самого удару (частково тиша, частково клацання) інколи дає
//  ноту октавою нижче — Соль 1-ї струни на 3-му ладу (392 Гц) ставала 196 Гц і так трималася до кінця звучання,
//  а Сі 2-ї струни (247) — 123 Гц. Тому ноту, яку утримуємо (hint), спершу підтверджуємо: ≥ OCT.conf кадрів
//  чистого звуку (чистота ≥ OCT.evClar), де в спектрі справді є її основний тон і непарні гармоніки
//  (oddShare ≥ OCT.ev). У справжньої низької ноти таких кадрів на початку багато (0,03…0,5), у хибної
//  нижчої октави — жодного (~0,001…0,02). Поки нота не підтверджена, нижчу октаву лишаємо, лише якщо хоч
//  слід її основного тону є (oddShare ≥ OCT.weak). Підтверджену ноту утримуємо в обидва боки: якщо в
//  затуханні найвищий пік автокореляції перескакує на вдвічі довший період (392 → 196 Гц), а в спектрі немає
//  чистого основного тону нижчої ноти, лишається підтверджена нота.
export const OCT = {gain: 0.02, sure: 0.9, keep: 0.08, min: 0.8, low: 60, attack: 1.3, miss: 2, odd: 0.04,
  ev: 0.025, evClar: 0.9, conf: 2, weak: 0.01, upMin: 0.3};
/** Частка енергії непарних гармонік нижчої ноти f0 (f0, 3·f0, 5·f0) відносно парних (2·f0, 4·f0 — це
 *  1-ша і 2-га гармоніки вищої октави). На записах із телефона: удар по низькій струні — 0,05…0,1,
 *  чиста вища нота — ~0,01.
 *  Потужність на частоті рахуємо алгоритмом Гьорцеля з вікном Ганна (кадр 2048 відліків). */
export let lastOdd = 0;
export function oddShare(b, sr, f0) {
  const n = b.length, pw = f => {
    if (f >= sr / 2) return 0;
    const w = 2 * Math.PI * f / sr, k = 2 * Math.cos(w);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) { const s0 = b[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))) + k * s1 - s2; s2 = s1; s1 = s0; }
    return s1 * s1 + s2 * s2 - k * s1 * s2;
  };
  const odd = pw(f0) + pw(3 * f0) + pw(5 * f0), even = pw(2 * f0) + pw(4 * f0);
  return even > 0 ? odd / even : 1;
}
/** Автокореляційний алгоритм: повертає частоту в Гц або -1 для тиші (тихіше за поріг g)
 *  чи шуму (чистота тону нижча за minClar). hint — частота, яку чули щойно на цій самій струні (або 0),
 *  sure — чи ця нота вже підтверджена спектром (див. OCT). */
export function detect(b, sr, g = GATE, minClar = 0, hint = 0, sure = false) {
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
  // нормована кореляція на знайденому періоді
  clarity = nsdf(b, mp);
  // октава (див. OCT)
  const r = hint > 0 ? sr / hint / mp : 0, near = (x, y) => x > y * 0.97 && x < y * 1.03;
  const up = near(r, 0.5) || near(r, 0.25); // кандидат на одну-дві октави нижче за підтверджену ноту
  if (sure && (up || near(r, 2))) {
    // підтверджена нота октавою нижче чи вище: лишаємо її, якщо її період теж повторюється.
    // Униз (затухання низької струни) — майже так само добре, як кандидат, і не нижче OCT.low;
    // угору (хвіст високої ноти, де пік автокореляції перескочив на 2–4 періоди) — якщо в кандидата
    // немає чистих непарних гармонік, тобто це не справжня нижча нота
    const v1 = nsdfNear(b, mp)[0], [vh, kh] = nsdfNear(b, sr / hint);
    const ok = up ? vh >= OCT.upMin && !(clarity >= OCT.evClar && (lastOdd = oddShare(b, sr, sr / mp)) >= OCT.odd)
      : hint >= OCT.low && vh >= OCT.min && vh >= v1 - OCT.keep;
    if (ok) { mp = kh; clarity = Math.max(clarity, nsdf(b, kh)); }
  } else if (2 * mp * 1.03 < n - 3 && sr / (2 * mp) >= OCT.low) {
    const v1 = nsdfNear(b, mp)[0], [v2, k2] = nsdfNear(b, 2 * mp), lo = sr / (2 * mp);
    const keep = near(r, 2) && v2 >= OCT.min && v2 >= v1 - OCT.keep && (lastOdd = oddShare(b, sr, lo)) >= OCT.weak,
      same = near(r, 1); // щойно чули саме цю (вищу) ноту — посеред звучання на октаву не опускаємося
    if (keep || (!same && v2 > v1 + OCT.gain && v2 >= OCT.sure && (lastOdd = oddShare(b, sr, lo)) >= OCT.odd)) {
      mp = k2; clarity = Math.max(clarity, nsdf(b, k2));
    }
  }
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

/** Рішення по одному кадру (90 мс): частота ноти або -1. b — кадр після фільтра (якщо він увімкнений),
 *  lv/raw — гучність після фільтра й без нього. Окремо від tick(), щоб перевіряти без браузера. */
export function frame(b, sr, lv, raw) {
  if (calRun) return calFrame(b, sr, lv, raw);
  const h = hint(lv), sure = last.ev >= OCT.conf;
  if (!filterOn()) return held(lv < gate() ? -1 : detect(b, sr, 0, 0, h, sure), b, sr);
  const g = fgate(), lim = sigLimit(), cl = needClarity(lv, g, floor.get(), lim);
  let f = -1;
  if (cl >= 0) f = detect(b, sr, 0, 0, h, sure); else clarity = 0;
  const cv = clarity;
  if (f > 0 && cv < cl) f = -1;
  held(f, b, sr);
  // Шум оцінюємо лише за кадрами без тону. Струна, що дзвенить довго (і сусідні струни, що відгукуються),
  // дає кадри з помітною чистотою, але нижчою за потрібну — раніше вони вважалися шумом і піднімали поріг,
  // доки тюнер не переставав чути саму струну.
  floor.update(lv, f > 0 || cv >= CAL.tone);
  return f;
}

// Остання почута нота для перевірки октави (OCT): забуваємо після OCT.miss кадрів тиші
// або коли звук різко гучнішає (новий удар по струні — може бути вже інша нота).
// ev — скільки кадрів цієї ноти підтвердили спектром, що це саме вона, а не октава вище (OCT.ev).
const last = {f: 0, lv: 0, miss: 0, ev: 0};
function hint(lv) {
  const attack = lv > last.lv * OCT.attack; last.lv = lv;
  if (attack) last.f = 0;
  return last.f;
}
function held(f, b, sr) {
  if (f > 0) {
    const good = clarity >= OCT.evClar && oddShare(b, sr, f) >= OCT.ev ? 1 : 0;
    if (last.f && f > last.f * 0.97 && f < last.f * 1.03) last.ev += good; else last.ev = good;
    last.f = f; last.miss = 0;
  } else if (++last.miss > OCT.miss) { last.f = 0; last.ev = 0; }
  return f;
}

function tick() {
  an.getFloatTimeDomainData(buf);
  const lv = rms(buf);
  let raw = lv; if (fout !== src) { anR.getFloatTimeDomainData(bufR); raw = rms(bufR); }
  levelListeners.forEach(fn => fn(lv, raw));
  const f = frame(buf, ac.sampleRate, lv, raw);
  pitchListeners.forEach(fn => fn(f));
  if (frameListeners.length) { anL.getFloatTimeDomainData(bufL); frameListeners.forEach(fn => fn(bufL, ac.sampleRate)); }
  if (specListeners.length) { an2.getFloatFrequencyData(spec); specListeners.forEach(fn => fn(spec, ac.sampleRate, SPEC_FFT, raw)); }
}

// ---------- калібрування ----------
// Два кроки: 1) тиша CAL.quiet кадрів — міряємо шум (якщо в цей час дзвенить струна, просимо її приглушити
// й міряємо знову, бо інакше поріг ставав вищим за саму струну і тюнер її більше не чув);
// 2) удар по струні — чекаємо до CAL.wait кадрів, доки струна прозвучить як нота, і ставимо поріг так,
// щоб навіть затухаючу струну було чути (не вище за половину її тихої частини).
// cb(стан, дані): "quiet" | "busy" (у тиші чути ноту) | "string" | "done" {f, noise, sig} | "nostring" {noise, peak}
//   | "fail" (тиші так і не було — калібрування не змінено)
export const CAL = {quiet: 22, wait: 111, need: 6, busyShare: 0.3, loud: 0.1, tone: 0.7, probe: 2};
let calRun = null;
/** Почати калібрування (мікрофон має слухати). */
export function startCalibration(cb) { calRun = {ph: "quiet", a: [], cb, n: 0, busy: 0, tries: 0}; floor.reset(); cb("quiet"); }
export function cancelCalibration() { calRun = null; }
export function calibrating() { return !!calRun; }
const qnt = (a, p) => { const v = a.slice().sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.floor(v.length * p))]; };

function calFrame(b, sr, lv, raw) {
  const r = calRun;
  let f = detect(b, sr, 0, 0); const cv = clarity;
  if (!(f >= 55 && f <= 1200)) f = -1;
  if (r.ph === "quiet") {
    r.a.push({lv, raw, tone: f > 0 && cv >= CAL.tone});
    if (r.a.length < CAL.quiet) return -1;
    const a = r.a; r.a = [];
    const quiet = a.filter(x => !x.tone);
    // «тиша» гучніша за −20 дБ — це не шум кімнати, а гра (у мікрофона без автопідсилення шум набагато тихіший)
    const loud = qnt(a.map(x => x.lv), 0.5) > CAL.loud, toned = a.length - quiet.length >= CAL.busyShare * a.length;
    // дзвенить струна — просимо приглушити й міряємо ще раз; після 3 спроб (постійний гул) беремо кадри без тону
    if (loud || (toned && (++r.busy < 3 || quiet.length < 5))) {
      if (++r.tries >= 6) { calRun = null; r.cb("fail"); } else r.cb("busy");
      return -1;
    }
    const use = quiet.length >= 5 ? quiet : a;
    r.noise = qnt(use.map(x => x.lv), 0.9); r.rnoise = qnt(use.map(x => x.raw), 0.9);
    r.probe = Math.max(0.0005, CAL.probe * r.noise); r.ph = "string"; r.peak = 0; r.n = 0;
    r.cb("string"); return -1;
  }
  // крок 2: струна — звук помітно гучніший за шум і з чіткою висотою
  r.peak = Math.max(r.peak, lv);
  const note = f > 0 && cv >= NF.clar && lv >= r.probe;
  if (note) r.a.push({lv, raw, f});
  if (++r.n >= CAL.wait || (r.a.length >= CAL.need && !note) || r.a.length >= 3 * CAL.need) finishCal();
  return note ? f : -1;
}

function finishCal() {
  const r = calRun; calRun = null;
  const ok = r.a.length >= CAL.need;
  const sig = ok ? qnt(r.a.map(x => x.lv), 0.2) : 0, rsig = ok ? qnt(r.a.map(x => x.raw), 0.2) : 0;
  calibrate(r.rnoise, r.noise, sig, rsig);
  if (ok) r.cb("done", {f: qnt(r.a.map(x => x.f), 0.5), noise: r.noise, sig});
  else r.cb("nostring", {noise: r.noise, peak: r.peak});
}

/** Під'єднати аналізатор висоти до мікрофона: через фільтр шуму або напряму. */
function wire() {
  if (fout && fout !== src) { try { fout.disconnect(); } catch (e) {} }
  try { src.disconnect(); } catch (e) {} // старий ланцюжок фільтрів більше ніде не під'єднаний
  src.connect(an2); src.connect(anR);
  fout = filterOn() ? connectFilter(ac, src) : src;
  fout.connect(an); fout.connect(anL);
}

export function stopMic() {
  starting = false; // якщо дозвіл ще не дали, мікрофон закриється одразу після нього
  if (!stream) return;
  calRun = null; clearInterval(timer); stream.getTracks().forEach(t => t.stop()); stream = null; ac.close(); src = fout = null;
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
    anL = ac.createAnalyser(); anL.fftSize = 4096; bufL = new Float32Array(anL.fftSize); // довший кадр для Pitchfinder
    ac.resume(); src = ac.createMediaStreamSource(s); floor.reset(); wire(); timer = setInterval(tick, 90);
    status("on"); mark();
    setTimeout(needTap, 300);
  }).catch(e => { starting = false; status("error", (e && e.name) || "помилка"); });
}

export function toggleMic() { if (stream) stopMic(); else startMic(); }
