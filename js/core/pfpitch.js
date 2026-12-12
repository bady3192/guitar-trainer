// Визначення висоти бібліотекою Pitchfinder (js/vendor/pitchfinder.js) — друга версія тюнера.
// Свій тюнер (core/pitch.js → detect/frame) лишається як є; цей модуль лише перетворює кадр мікрофона
// на частоту одним із алгоритмів Pitchfinder.
//   makeDetector(id, sampleRate, frameLength) → функція кадру: Float32Array → Гц або -1
//   detectGated(fn, b, gate) — те саме, але тихіший за поріг кадр одразу -1 (тиша)
// Кадр має бути довгим: YIN у Pitchfinder бере лише чверть кадру як найдовший період, тож на кадрі
// 2048 відліків (48 кГц) він не чує нот нижче ~94 Гц, тобто 6-ї струни. Тому тюнер дає сюди 4096.
import {YIN, AMDF, Macleod, DynamicWavelet} from "../vendor/pitchfinder.js";

/** Алгоритми для вибору в тюнері: [id, назва, коротко]. */
export const PF_ALGOS = [
  ["yin", "YIN", "класика для голосу й інструментів, рідко помиляється на октаву"],
  ["mpm", "McLeod (MPM)", "нормована автокореляція, швидко ловить ноту після удару"],
  ["amdf", "AMDF", "середня різниця амплітуд, найпростіший і найшвидший"],
  ["dw", "Dynamic Wavelet", "вейвлети, швидкий, але грубіший на низьких нотах"],
];
const LO = 55, HI = 1300; // гітарний діапазон із запасом (Drop C ≈ 65 Гц)

export function makeDetector(id, sr, n) {
  let fn;
  if (id === "mpm") { const d = Macleod({sampleRate: sr, bufferSize: n}); fn = b => d(b).freq; }
  else if (id === "amdf") {
    // AMDF перебирає всі періоди по всьому кадру — на 4096 відліках це ~35 мс навіть на комп'ютері.
    // Половини кадру (2048) вистачає з запасом і для 6-ї струни (найдовший період ~870 відліків).
    const d = AMDF({sampleRate: sr, minFrequency: LO, maxFrequency: HI}), m = Math.min(n, 2048);
    fn = b => d(b.subarray(b.length - m));
  }
  else if (id === "dw") fn = DynamicWavelet({sampleRate: sr});
  else {
    // YIN у Pitchfinder 2.3.4 залежить від гучності: перший доданок нормування в нього завжди 1, і в тихого
    // кадру (мікрофон дає 0,01…0,1) вже зсув на 2 відліки «проходить» поріг — виходить ~20 кГц замість ноти.
    // Тому перед YIN підсилюємо кадр до RMS = 10: тоді ця одиниця нічого не важить і YIN працює як задумано.
    const d = YIN({sampleRate: sr, threshold: 0.15}), t = new Float32Array(n);
    fn = b => {
      let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * b[i];
      const k = 10 / Math.sqrt(s / b.length || 1e-12), y = b.length === n ? t : new Float32Array(b.length);
      for (let i = 0; i < b.length; i++) y[i] = b[i] * k;
      return d(y);
    };
  }
  return b => { const f = fn(b); return f > LO && f < HI ? f : -1; };
}

export function detectGated(fn, b, g) {
  let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * b[i];
  return Math.sqrt(s / b.length) < g ? -1 : fn(b);
}
