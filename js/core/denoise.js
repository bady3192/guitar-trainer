// Фільтрація шуму мікрофона для визначення висоти звуку (core/pitch.js).
// Три кроки:
//   1) смуговий фільтр гітари: зрізаємо все нижче ~60 Гц (гул, стукіт, вітер, удари по столу)
//      і вище ~5 кГц (шипіння, свист); окремо глушимо мережевий гул 50 Гц (вузький режекторний фільтр).
//      Найнижча нота тюнера — До 65 Гц (Drop C) — слабшає лише на ~2 дБ, Мі 82 Гц — на ~0,4 дБ;
//   2) «чистота» тону (clarity): нота гітари періодична, а шум — ні. Кадр, у якому періодичність
//      слабка (шум, розмова, шурхіт), не вважається нотою, навіть якщо він гучний;
//   3) адаптивний поріг шуму: поки ноти немає, стежимо за рівнем фонового шуму і піднімаємо поріг тиші,
//      коли в кімнаті стає гучніше (вентилятор, телевізор), — не більше ніж у NF.cap раза від калібрування.
// Фільтр можна вимкнути в Тюнері; вибір зберігається в калібруванні тюнера ("gt1-tcal", на пристрої).

export const NF = {
  hp: 60,      // Гц, зріз знизу (4-й порядок, Баттерворт)
  lp: 5000,    // Гц, зріз зверху (2-й порядок)
  hum: 50,     // Гц, мережевий гул (Європа)
  humQ: 4,     // ширина режекції гулу (більше — вужче)
  clar: 0.5,   // мінімальна чистота тону 0…1, коли звук набагато гучніший за шум (у snr разів)…
  snr: 2.5,
  clarLo: 0.8, // …і вища, коли звук ледь гучніший за шум (у snrLo разів): затухаюча струна ще чиста,
  snrLo: 1.4,  // а випадковий шум такої чистоти не дає
  cap: 4,      // адаптивний поріг — не вище за калібрований поріг × cap
  win: 33,     // скільки кадрів без ноти (по 90 мс) пам'ятає оцінка шуму
};

/** Коефіцієнти біквадратного фільтра (формули RBJ), b і a нормовані на a0. */
function biquad(type, f, q, sr) {
  const w = 2 * Math.PI * f / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b;
  if (type === "hp") b = [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  else if (type === "lp") b = [(1 - c) / 2, 1 - c, (1 - c) / 2];
  else b = [1, -2 * c, 1]; // notch
  const a0 = 1 + al;
  return {b: b.map(x => x / a0), a: [1, -2 * c / a0, (1 - al) / a0]};
}

/** Секції фільтра для частоти дискретизації sr: [{b, a}] (для IIRFilterNode). */
export function filterSections(sr) {
  return [
    biquad("hp", NF.hp, 0.5412, sr), biquad("hp", NF.hp, 1.3066, sr), // Баттерворт 4-го порядку
    biquad("notch", NF.hum, NF.humQ, sr),
    biquad("lp", NF.lp, Math.SQRT1_2, sr),
  ];
}

/** Під'єднати ланцюжок фільтрів до вузла src; повертає вихідний вузол (або src, якщо браузер не вміє). */
export function connectFilter(ac, src) {
  if (!ac.createIIRFilter) return src;
  let node = src;
  try {
    filterSections(ac.sampleRate).forEach(s => { const f = ac.createIIRFilter(s.b, s.a); node.connect(f); node = f; });
  } catch (e) { return src; }
  return node;
}

/** Той самий фільтр у JS (для перевірок без браузера): повертає новий масив. */
export function applyFilter(x, sr) {
  let y = Float32Array.from(x);
  filterSections(sr).forEach(({b, a}) => {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const v = y[i], o = b[0] * v + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o;
    }
  });
  return y;
}

/** Адаптивна оцінка фонового шуму (RMS) за «мінімальною статистикою»: update(level, tonal) — кожен кадр;
 *  шум — найтихіший із останніх NF.win кадрів без ноти (≈3 с). Кадри з нотою (tonal) не враховуються,
 *  а гучні удари, акорди чи стук не піднімають оцінку, бо між ними завжди є тихіші кадри.
 *  Коли в кімнаті стає гучніше надовго (увімкнули вентилятор), оцінка підлаштовується за ~3 с. */
export function noiseFloor() {
  const h = []; let n = 0;
  return {
    update(lv, tonal) {
      if (tonal || !(lv > 1e-4)) return n; // цифрова тиша (мікрофон ще не дав звук) — не шум
      h.push(lv); if (h.length > NF.win) h.shift();
      n = Math.min(...h);
      return n;
    },
    get() { return n; },
    reset() { h.length = 0; n = 0; },
  };
}

/** Поріг тиші з урахуванням фонового шуму (у k разів вище за шум): не нижче за калібрований g,
 *  не вище за g × NF.cap і за lim (половина струни, почутої при калібруванні). */
export function adaptiveGate(g, noise, k = NF.snrLo, lim = Infinity) { return Math.max(g, Math.min(k * noise, NF.cap * g, lim)); }
/** Яку чистоту тону вимагати від звуку з рівнем lv: що ближче до шуму, то вищу; -1 — тихіше за поріг (тиша). */
export function needClarity(lv, g, noise, lim = Infinity) {
  if (lv < adaptiveGate(g, noise, NF.snrLo, lim)) return -1;
  return lv < adaptiveGate(g, noise, NF.snr, lim) ? NF.clarLo : NF.clar;
}
