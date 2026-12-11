// Нова атака ноти (удар по струні) для тренажера нот.
// Проблема: струна довго дзвенить, а визначення висоти (pitch.js) часто чує її то в одній октаві,
// то в іншій (Мі 2 → Мі 3). Коли в тренажері кілька Мі підряд (різних октав), одна зіграна нота
// зараховувалася 3–4 рази. Тому наступну ноту, яку могла б «зіграти» струна, що ще дзвенить,
// зараховуємо лише після НОВОГО удару.
//   onsetDetector() — удар за спектром (той самий спектр і поріг, що й у переборі акордів, core/chroma.js):
//     середній ріст спектра 75–4000 Гц щодо двох попередніх кадрів не менший за ATT.flux дБ.
//     Удар — лише ПОЧАТОК такого росту: поки вікно спектра (~0,34 с) заповнюється тим самим ударом,
//     ріст триває кілька кадрів, і це не нові удари.
//   attackGate() — після зарахованої ноти блокує ту саму ноту (будь-яку октаву) і її квінту
//     (3-й і 6-й обертони), доки не буде нового удару або доки стабільно не зазвучить інша нота.
//     Ноти, яких дзвінка струна дати не може, пропускає одразу (як і раніше).

export const ATT = {
  flux: 2,    // дБ, середній ріст спектра для удару (як ARP.flux у chroma.js)
  change: 2,  // скільки кадрів поспіль має звучати інша нота, щоб вважати її новою
  near: [0, 7], // інтервали (у півтонах від попередньої ноти, без октави), які може дати дзвінка струна
};

/** Детектор ударів. step(db, sr, fft, level, gate) — кожен кадр спектра (pitch.js onSpectrum);
 *  повертає true на кадрі, де почався новий удар. */
export function onsetDetector() {
  const hist = []; let up = false;
  return {
    reset() { hist.length = 0; up = false; },
    step(db, sr, fft, level, gate = 0) {
      const bw = sr / fft, i0 = Math.ceil(75 / bw), i2 = Math.min(db.length - 1, Math.floor(4000 / bw));
      const cur = db.slice(0, i2 + 1); hist.push(cur); if (hist.length > 3) hist.shift();
      if (hist.length < 3) return false;
      const p1 = hist[0], p2 = hist[1];
      let fl = 0; for (let i = i0; i <= i2; i++) fl += Math.max(0, cur[i] - Math.max(p1[i], p2[i]));
      fl /= i2 - i0 + 1;
      const was = up; up = level >= gate && fl >= ATT.flux;
      return up && !was;
    },
  };
}

/** Чи можна зараховувати ноту. accept(m) — ноту m (MIDI) щойно зараховано; onset() — почувся удар;
 *  pitch(m) — висота кадру (MIDI або −1); allows(m) — чи можна зарахувати ноту m зараз. */
export function attackGate() {
  let armed = true, pc = -1, dm = -1, dn = 0;
  const near = m => ATT.near.includes(((m - pc) % 12 + 12) % 12);
  return {
    reset() { armed = true; pc = -1; dm = -1; dn = 0; },
    accept(m) { armed = false; pc = ((m % 12) + 12) % 12; dm = -1; dn = 0; },
    onset() { armed = true; },
    pitch(m) {
      if (armed || m < 0) return;
      if (near(m)) { dn = 0; dm = -1; return; }
      dn = m === dm ? dn + 1 : 1; dm = m;
      if (dn >= ATT.change) armed = true; // інша нота: струну заглушили й грають нову (легато, слайд)
    },
    allows(m) { return armed || pc < 0 || !near(m); },
    get armed() { return armed; },
  };
}
