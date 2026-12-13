// Перевірка акорду за спектром (хрома). Мікрофон чує всі струни разом, а визначення
// висоти (pitch.js) знаходить лише одну ноту, тому для удару по всіх струнах
// розкладаємо спектр на 12 нот (До, До♯ … Сі) без урахування октави:
//   1) у спектрі шукаємо піки (75–1000 Гц: основні тони струн і перші обертони; вищі важать менше);
//   2) пік, близький до ноти рівномірного строю (±35 центів), додає свою амплітуду до її класу;
//   3) акорд зіграно, якщо звучать усі його ноти (кожна не слабша за COVER від найсильнішої ноти
//      акорду), частка енергії в нотах акорду не менша за поріг, і жодна стороння нота не сильна.
// Поріг залежить від «суворості» (0…3), яку можна змінити в тренажері; зберігається
// на пристрої в localStorage "gt1-ccal" (як калібрування тюнера: у кожного пристрою свій мікрофон і шум).

const LO = 75, HI = 1000;
// До 400 Гц звучать основні тони всіх струн акорду (найвища — Соль 1-ї струни, 392 Гц),
// а одна струна дає там лише свою ноту, октаву і квінту (5-й обертон найнижчої Мі — вже 412 Гц).
// Тому в цій смузі мають бути всі ноти акорду: так окрема струна не зарахується як акорд.
const LOW = 400;
/** Хрома зі спектра в дБ (AnalyserNode.getFloatFrequencyData): 12 чисел, сума = 1 (або всі 0, якщо піків немає). */
export function chroma(db, sr, fft) {
  const c = new Array(12).fill(0), low = new Array(12).fill(0), bw = sr / fft, i0 = Math.max(2, Math.ceil(LO / bw)), i1 = Math.min(db.length - 2, Math.floor(HI / bw));
  let top = -Infinity, i;
  for (i = i0; i <= i1; i++) if (db[i] > top) top = db[i];
  const floor = Math.max(top - 40, -100); // слабші за найсильніший пік на 40 дБ — шум
  for (i = i0; i <= i1; i++) {
    const v = db[i];
    if (v < floor || v <= db[i - 1] || v < db[i + 1]) continue;
    // уточнюємо частоту піка параболою по трьох точках
    const a = db[i - 1], b = db[i + 1], d = a - 2 * v + b, p = d ? 0.5 * (a - b) / d : 0;
    const f = (i + p) * bw, m = 69 + 12 * Math.log2(f / 440), n = Math.round(m);
    if (Math.abs(m - n) > 0.35) continue;
    const w = Math.pow(10, (v - floor) / 20) - 1, k = ((n % 12) + 12) % 12;
    c[k] += w * (f < 330 ? 1 : 330 / f); // вищі обертони важать менше
    if (f < LOW) low[k] += w;
  }
  const s = c.reduce((x, y) => x + y, 0), out = s > 0 ? c.map(x => x / s) : c;
  out.low = low; // окремо — лише до 400 Гц (див. matchChord)
  return out;
}

/** Суворість 0…3 (0 — м'яка, 1 — звичайна, за замовчуванням): поріг частки нот акорду
 *  і межа для сторонньої ноти (відносно найсильнішої ноти акорду). */
export const STRICT = [{frac: 0.55, out: 0.75}, {frac: 0.62, out: 0.65}, {frac: 0.7, out: 0.55}, {frac: 0.77, out: 0.45}];
export const STRICT_NAMES = ["м'яка", "звичайна", "сувора", "дуже сувора"], STRICT_DEF = 1;
export const COVER = 0.1, LOW_COVER = 0.03;

/** Очікувана хрома акорду з ладами f: основні тони струн і обертони 2…8 (слабшають як 1/n),
 *  з тим самим зважуванням частот, що й у chroma(). */
export function template(f) {
  const c = new Array(12).fill(0);
  chordNotes(f).forEach(n => {
    for (let h = 1; h <= 8; h++) {
      const m = n.m + 12 * Math.log2(h), fr = 440 * Math.pow(2, (m - 69) / 12), k = Math.round(m);
      if (fr > HI || Math.abs(m - k) > 0.35) continue;
      c[k % 12] += (1 / h) * (fr < 330 ? 1 : 330 / fr);
    }
  });
  const s = c.reduce((x, y) => x + y, 0);
  return c.map(x => x / s);
}
function cos(a, b) { let s = 0, x = 0, y = 0; for (let k = 0; k < 12; k++) { s += a[k] * b[k]; x += a[k] * a[k]; y += b[k] * b[k]; } return x && y ? s / Math.sqrt(x * y) : 0; }

/** Порівняти хрому c з акордом f (лади струн 6…1). strict — 0…3 (за замовчуванням 1).
 *  others — лади інших акордів, з якими акорд можна сплутати (наприклад E і Em): якщо звук
 *  більше схожий на інший акорд, ніж на потрібний, удар не зараховується.
 *  Повертає {ok, frac (частка енергії в нотах акорду), sim (схожість 0…1), miss (яких нот акорду не чути),
 *  extra (найсильніша стороння нота або −1), like (індекс у others, на який звук схожіший, або −1)}. */
export function matchChord(c, f, strict = STRICT_DEF, others = []) {
  const st = STRICT[Math.max(0, Math.min(3, strict))], pcs = chordPcs(f);
  let inn = 0, maxIn = 0, ex = -1, exV = 0;
  for (let k = 0; k < 12; k++) {
    if (pcs.includes(k)) { inn += c[k]; maxIn = Math.max(maxIn, c[k]); }
    else if (c[k] > exV) { exV = c[k]; ex = k; }
  }
  const lo = c.low || c, loMax = Math.max(...pcs.map(k => lo[k]));
  const miss = maxIn ? pcs.filter(k => c[k] < COVER * maxIn || lo[k] < LOW_COVER * loMax) : pcs.slice();
  const sim = cos(c, template(f)), key = pcs.slice().sort().join();
  let like = -1, best = sim;
  others.forEach((o, i) => {
    const op = chordPcs(o);
    if (op.slice().sort().join() === key) return; // ті самі ноти — це той самий акорд
    // інший акорд рахуємо, лише якщо його «свої» ноти справді звучать як основні тони (до 400 Гц),
    // а не лише як обертони (7-й обертон Соль — це Фа, але від цього G не стає G7)
    if (!op.filter(k => !pcs.includes(k)).every(k => lo[k] >= COVER * loMax)) return;
    const v = cos(c, template(o)); if (v > best) { best = v; like = i; }
  });
  const ok = maxIn > 0 && !miss.length && inn >= st.frac && exV < st.out * maxIn && like < 0;
  return {ok, frac: inn, sim, miss, extra: exV >= st.out * maxIn ? ex : -1, like};
}

/** Звучні MIDI-ноти струн 6…1 у стандартному строї. */
export const OPEN_SOUND = [40, 45, 50, 55, 59, 64];
/** MIDI-ноти акорду (лади f для струн 6…1, −1 — не грати): [{s: номер струни 6…1, fret, m}]. */
export function chordNotes(f) {
  const r = [];
  f.forEach((v, i) => { if (v >= 0) r.push({s: 6 - i, fret: v, m: OPEN_SOUND[i] + v}); });
  return r;
}
/** Класи нот акорду (без повторів). */
export function chordPcs(f) { return [...new Set(chordNotes(f).map(n => n.m % 12))]; }

/* ---------- Перебір по струнах (етап 1 тренажера акорду) ----------
 * Коли струни грають по одній, попередні струни ще звучать, і визначення однієї висоти (pitch.js)
 * часто чує не нову струну, а гучнішу стару. Тому шукаємо в спектрі, що саме ЗРОСЛО після удару:
 *   1) удар — середній ріст спектра 75–4000 Гц щодо двох попередніх кадрів (кадри кожні 90 мс)
 *      не менший за ARP.flux дБ: атака нової струни видна на всіх частотах;
 *   2) у наступних двох кадрах (вікно спектра ~0,34 с уже заповнене новою нотою) рахуємо приріст амплітуди
 *      кожної ноти відносно кадрів ДО удару, з її обертонами 2…4 (основний тон низьких струн у телефона слабкий);
 *   3) нову ноту шукаємо за класом (без октави): так ловимо і ту, що вже звучала октавою на іншій
 *      струні (D4 після відкритої D3), — її власна смуга росте мало, а обертони помітно.
 * Струна зіграна, якщо її нота зросла найбільше або майже найбільше (ARP.near) і досить сильно (ARP.min).
 * Помилка — найбільше зросла сильна нота, якої в акорді немає (ARP.wrong), помітно сильніша за ноти акорду (ARP.clear). Ноти акорду з інших струн
 * не рахуються ні так, ні так. */
export const ARP = {flux: 2, min: 25, near: 0.7, wrong: 40, clear: 1.5};
function band(db, bw, m) {
  const f = 440 * Math.pow(2, (m - 69) / 12), c = Math.round(f / bw);
  const a = Math.min(c - 1, Math.floor(f * Math.pow(2, -0.45 / 12) / bw)), b = Math.max(c + 1, Math.ceil(f * Math.pow(2, 0.45 / 12) / bw));
  let v = -Infinity; for (let i = Math.max(1, a); i <= Math.min(db.length - 1, b); i++) if (db[i] > v) v = db[i];
  return v;
}
/** Наскільки зросла кожна з 12 нот (клас ноти, без октави) у спектрі cur відносно base:
 *  приріст амплітуди (не дБ: шум атаки в тихих смугах дає великий ріст у дБ, але малу амплітуду)
 *  з обертонами 2…4, у частках найсильнішого піка (×100). */
export function newNotes(cur, base, bw) {
  let top = -Infinity; const i0 = Math.ceil(75 / bw), i1 = Math.floor(1000 / bw);
  for (let i = i0; i <= i1; i++) if (cur[i] > top) top = cur[i];
  const r = m => Math.max(0, Math.pow(10, (band(cur, bw, m) - top) / 20) - Math.pow(10, (band(base, bw, m) - top) / 20));
  const pc = new Array(12).fill(0);
  for (let m = 40; m <= 84; m++) {
    let s = 0;
    for (let h = 1; h <= 4; h++) { const x = m + 12 * Math.log2(h); if (440 * Math.pow(2, (x - 69) / 12) > 1500) break; s += r(x) / h; }
    if (100 * s > pc[m % 12]) pc[m % 12] = 100 * s;
  }
  return pc;
}
/** Детектор перебору. step(db, sr, fft, level, notes, si, gate) — кожен кадр спектра:
 *  notes — [{m}] ноти акорду за порядком струн, si — яку струну чекаємо, gate — поріг тиші.
 *  Повертає null, {hit: si, pc} (струна зіграна), {hit: si + 1, skip: true, pc} (струну si не розчули,
 *  а наступна прозвучала чітко) або {wrong: клас ноти 0…11, pc} (нота поза акордом);
 *  pc — ріст 12 нот (для підказок). */
export function arpDetector() {
  const hist = []; let n = 0, on = -9, base = null, hitN = -9, armed = true;
  return {
    reset() { hist.length = 0; on = -9; base = null; hitN = -9; armed = true; },
    step(db, sr, fft, level, notes, si, gateLv = 0) {
      const bw = sr / fft, i0 = Math.ceil(75 / bw), i2 = Math.min(db.length - 1, Math.floor(4000 / bw));
      n++; const cur = db.slice(0, i2 + 1); hist.push(cur); if (hist.length > 3) hist.shift();
      if (hist.length < 3) return null;
      const p1 = hist[0], p2 = hist[1];
      let fl = 0; for (let i = i0; i <= i2; i++) fl += Math.max(0, cur[i] - Math.max(p1[i], p2[i]));
      fl /= i2 - i0 + 1;
      if (level < gateLv) { base = null; armed = true; return null; }
      // після зарахованої струни зростання тієї самої струни (вікно спектра ще заповнюється) не є новим ударом:
      // чекаємо кадру зі спокійним спектром, інакше обертони щойно зіграної струни зарахуються наступним
      if (fl < ARP.flux) armed = true;
      if (fl >= ARP.flux && armed && (!base || n - on > 1)) { // новий удар: запам'ятовуємо спектр до нього
        on = n; base = new Float32Array(p1.length); for (let i = 0; i < p1.length; i++) base[i] = Math.max(p1[i], p2[i]);
        return null;
      }
      if (!base || n - on > 2) { base = null; return null; }
      const pc = newNotes(cur, base, bw), pcs = notes.map(x => x.m % 12), t = notes[si].m % 12;
      let b = 0; for (let k = 1; k < 12; k++) if (pc[k] > pc[b]) b = k;
      if (pc[t] >= ARP.min && pc[t] >= ARP.near * pc[b]) { base = null; hitN = n; armed = false; return {hit: si, pc}; }
      // струну si мікрофон не розчув (тихо зіграна), а наступна прозвучала чітко — не застрягаємо на si
      if (si + 1 < notes.length) {
        const t2 = notes[si + 1].m % 12;
        if (t2 !== t && !(si > 0 && t2 === notes[si - 1].m % 12) && t2 === b && pc[b] >= ARP.wrong && pc[b] >= ARP.clear * pc[t]) { base = null; hitN = n; armed = false; return {hit: si + 1, skip: true, pc}; }
      }
      const inChord = Math.max(...pcs.map(k => pc[k]));
      if (!pcs.includes(b) && pc[b] >= ARP.wrong && pc[b] >= ARP.clear * inChord && n - on === 2) { base = null; return {wrong: b, pc}; }
      return null;
    }
  };
}
