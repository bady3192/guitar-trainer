// Розпізнавання акордів і темпу для вкладки «Аналізатор» (js/modules/analyzer.js).
// Чисті функції без DOM і звуку, щоб їх можна було перевірити в Node на синтетичних звуках і записах.
//
// АКОРД. Спектр мікрофона (pitch.js onSpectrum, ~0,34 с) перетворюємо на хрому — 12 нот без октави
// (chroma() з core/chroma.js, та сама, що в тренажері акордів). Далі порівнюємо її з «шаблонами» всіх
// акордів: 12 тонік × типи з TYPES. Шаблон — ноти акорду разом з обертонами, які дає гітарна струна
// (2-й і 4-й — та сама нота, 3-й і 6-й — квінта, 5-й — велика терція), бо мікрофон чує не лише основні
// тони. Схожість — косинус між хромою і шаблоном. Акорд підходить, лише якщо чути всі його ноти.
// Складніші акорди (септакорди) мають невеликий «штраф», щоб звичайне C не ставало Cmaj7 через обертони.
// Басова нота (найнижчий сильний пік до 260 Гц) трохи підтримує акорд із такою тонікою.
//
// ТЕМП. Удари по струнах дає детектор core/onset-worklet.js (точний час у годиннику AudioContext).
// Для кожного темпу 40…200 уд/хв рахуємо, наскільки інтервали між УСІМА парами ударів за останні
// TEMPO.win секунд кратні його долі (автокореляція ударів), з невеликою перевагою темпів біля 100.
// Так рахуються й пропущені удари, і синкопи; поодинокий зайвий удар темп не ламає.

import {chroma} from "./chroma.js";

// Типи акордів: суфікс, назва українською, інтервали від тоніки (півтони), штраф за складність.
export const TYPES = [
  ["", "мажор", [0, 4, 7], 0],
  ["m", "мінор", [0, 3, 7], 0],
  ["7", "домінантсептакорд", [0, 4, 7, 10], 0.03],
  ["maj7", "великий мажорний септакорд", [0, 4, 7, 11], 0.04],
  ["m7", "малий мінорний септакорд", [0, 3, 7, 10], 0.03],
  ["sus2", "акорд із секундою (sus2)", [0, 2, 7], 0.03],
  ["sus4", "акорд із квартою (sus4)", [0, 5, 7], 0.03],
  ["5", "квінтакорд (power chord)", [0, 7], 0.05],
];
export const ROOTS = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

/** Налаштування розпізнавання акорду (частки найсильнішої ноти: c — уся хрома, low — до 400 Гц). */
export const CH = {
  minSim: 0.8,   // менша схожість — «не схоже на акорд» (шум, одна нота, випадкові ноти)
  cover: 0.12,   // кожна нота акорду — не слабша за таку частку найсильнішої ноти акорду
  third: 0.25,   // терція «чути», якщо в хромі не слабша за це…
  thirdLow: 0.1, // …або в нижній смузі не слабша за це
  susLow: 0.25,  // кварта sus4 має звучати як основний тон (у нижній смузі)
  sus2Low: 0.4,  // секунда sus2 — сильніше: її дає й 3-й обертон квінти
  sev: 0.25,     // септима: у хромі не слабша за це
  sevLow: 0.15,  // і в нижній смузі (основний тон струни, а не обертон) не слабша за це
  maj7: 0.35,    // велика септима — сильніша: її дає й 3-й обертон терції (у G — Фа♯ від Сі)
  maj7Low: 0.3,
  bass: 0.03,    // підтримка акорду, тоніка якого — басова нота
  frac: 0.4,     // частка енергії в нотах акорду
};

// Обертони струни: [зсув у півтонах від ноти, вага]. 2-й і 4-й — та сама нота (октави),
// 3-й і 6-й — квінта, 5-й — велика терція. Ваги приблизно як у chroma() (вищі важать менше).
const PARTIALS = [[0, 1], [0, 0.5], [7, 0.33], [0, 0.25], [4, 0.2], [7, 0.17]];
function makeTemplate(root, iv) {
  const t = new Array(12).fill(0);
  iv.forEach((d, i) => {
    const w = i === 0 ? 1.2 : 1; // тоніку частіше подвоюють (бас і октава)
    PARTIALS.forEach(([s, a]) => { t[(root + d + s) % 12] += w * a; });
  });
  return t;
}
function cos(a, b) { let s = 0, x = 0, y = 0; for (let k = 0; k < 12; k++) { s += a[k] * b[k]; x += a[k] * a[k]; y += b[k] * b[k]; } return x && y ? s / Math.sqrt(x * y) : 0; }
const TI = Object.fromEntries(TYPES.map((t, i) => [t[0], i]));
// Спершу шукаємо «основу» (тризвук, sus, зменшений, квінтакорд) за схожістю з шаблоном,
// а септиму додаємо окремою перевіркою: косинус погано відрізняє C від Cmaj7, бо обертони
// і так дають трохи сусідніх нот. Септима зараховується, лише якщо звучить як основний тон струни.
const BASES = ["", "m", "sus2", "sus4", "5"];
const TEMPLATES = [];
const EXT = []; // шаблони всіх типів: EXT[номер типу * 12 + тоніка]
TYPES.forEach((ty, ti) => { for (let r = 0; r < 12; r++) EXT[ti * 12 + r] = makeTemplate(r, ty[2]); });
BASES.forEach(ty => { const ti = TI[ty]; for (let r = 0; r < 12; r++) TEMPLATES.push({r, ti, pcs: TYPES[ti][2].map(d => (r + d) % 12), t: makeTemplate(r, TYPES[ti][2])}); });

/** Басова нота: найнижчий пік 70…260 Гц, не слабший за найсильніший пік цієї смуги більше ніж на 20 дБ
 *  (мікрофон телефона глушить низ). Повертає {pc, f} або null. */
export function bassNote(db, sr, fft) {
  const bw = sr / fft, i0 = Math.max(2, Math.ceil(70 / bw)), i1 = Math.floor(260 / bw);
  let top = -Infinity, i;
  for (i = i0; i <= i1; i++) if (db[i] > top) top = db[i];
  if (top < -100) return null;
  for (i = i0; i <= i1; i++) {
    const v = db[i];
    if (v < top - 20 || v <= db[i - 1] || v < db[i + 1]) continue;
    const a = db[i - 1], b = db[i + 1], d = a - 2 * v + b, p = d ? 0.5 * (a - b) / d : 0;
    const f = (i + p) * bw, m = 69 + 12 * Math.log2(f / 440), n = Math.round(m);
    if (Math.abs(m - n) > 0.35) continue;
    return {pc: ((n % 12) + 12) % 12, f, db: v};
  }
  return null;
}
/** Найсильніший пік (локальний максимум) спектра на частоті f (уточнена частота піка — не далі ±35 центів), дБ.
 *  Саме пік, а не просто рівень: на низьких частотах «хвіст» сусідньої сильної ноти заходить у смугу. */
function peakAt(db, bw, f) {
  let v = -Infinity;
  for (let i = Math.max(1, Math.floor(f * 0.97 / bw)); i <= Math.min(db.length - 2, Math.ceil(f * 1.03 / bw)); i++) {
    const x = db[i], a = db[i - 1], b = db[i + 1];
    if (x <= v || x < a || x < b) continue;
    const d = a - 2 * x + b, p = d ? 0.5 * (a - b) / d : 0;
    if (Math.abs(12 * Math.log2((i + p) * bw / f)) <= 0.35) v = x;
  }
  return v;
}
function peakNear(db, bw, f, lvl) { return peakAt(db, bw, f) >= lvl; }
/** Чи звучить нота класу pc окремою струною (70…400 Гц), а не лише як 3-й обертон іншої струни:
 *  пік на її частоті є, а на третині частоти (нота, що могла б дати цей обертон) піка немає (або він слабший на 25+ дБ). */
function ownString(db, bw, pc) {
  let top = -Infinity; for (let i = Math.ceil(70 / bw); i <= Math.floor(400 / bw); i++) if (db[i] > top) top = db[i];
  for (let m = 38; m <= 67; m++) {
    if (m % 12 !== pc) continue;
    const f = 440 * Math.pow(2, (m - 69) / 12), v = peakAt(db, bw, f);
    if (v < top - 25) continue;
    if (f / 3 < 70 || peakAt(db, bw, f / 3) < v - 25) return true; // основний тон буває набагато тихішим за 3-й обертон (телефон глушить низ)
  }
  return false;
}

/** Найсхожіший акорд для хроми c (12 чисел, c.low — нижня смуга). bass — басова нота або −1.
 *  Повертає {name, root, type, typeName, pcs, sim, score} або null, якщо на акорд не схоже. */
export function bestChord(c, bass = -1) {
  if (!c || !c.some(x => x > 0)) return null;
  const low = c.low || c, mx = Math.max(...c), mxL = Math.max(...low) || 1;
  const s = k => c[k % 12] / mx, l = k => low[k % 12] / mxL;
  const hasThird = k => s(k) >= CH.third || l(k) >= CH.thirdLow;
  let best = null;
  for (const T of TEMPLATES) {
    const r = T.r, ty = TYPES[T.ti][0];
    let maxIn = 0, inn = 0;
    for (const k of T.pcs) { maxIn = Math.max(maxIn, c[k]); inn += c[k]; }
    if (!T.pcs.every(k => c[k] >= CH.cover * maxIn)) continue;
    const m3 = hasThird(r + 3), M3 = hasThird(r + 4);
    if (ty === "" && !M3 || ty === "m" && !m3) continue;
    if ((ty === "5" || ty === "sus2" || ty === "sus4") && (s(r + 3) >= CH.third || s(r + 4) >= CH.third)) continue;
    if (ty === "sus2" && l(r + 2) < CH.sus2Low || ty === "sus4" && l(r + 5) < CH.susLow) continue;
    if (ty === "5" && (l(r + 2) >= CH.sus2Low || l(r + 5) >= CH.susLow)) continue;
    // септима: до тризвуку додаємо, якщо вона звучить як основний тон струни
    let ti = T.ti, t = T.t;
    if (ty === "" || ty === "m") {
      const sev = d => c[(r + d) % 12] >= CH.sev * maxIn && l(r + d) >= CH.sevLow;
      if (ty === "" && sev(10) && c[(r + 10) % 12] >= c[(r + 11) % 12]) ti = TI["7"];
      else if (ty === "" && sev(11) && c[(r + 11) % 12] >= CH.maj7 * maxIn && l(r + 11) >= CH.maj7Low) ti = TI["maj7"];
      else if (ty === "m" && sev(10)) ti = TI["m7"];
      if (ti !== T.ti) t = EXT[ti * 12 + r];
    }
    const sim = cos(c, t), score = sim + (r === bass ? CH.bass : 0);
    if (!best || score > best.score) best = {r, ti, sim, score, inn};
  }
  if (!best || best.sim < CH.minSim || best.inn < CH.frac) return null;
  const ty = TYPES[best.ti], r = best.r;
  return {name: ROOTS[r] + ty[0], root: r, type: ty[0], typeName: ty[1], pcs: ty[2].map(d => (r + d) % 12), sim: best.sim, score: best.score};
}

/** Акорд зі спектра в дБ (як дає AnalyserNode). Повертає {chord, c (хрома)}. */
export function chordFromSpectrum(db, sr, fft) {
  const c = chroma(db, sr, fft), bass = bassNote(db, sr, fft);
  let chord = bestChord(c, bass ? bass.pc : -1);
  // Одна струна сама дає «квінту» (3-й обертон), тож квінтакорд показуємо, лише якщо квінта
  // звучить окремою струною: пік на 1,5 частоти баса (а не лише на 3-й гармоніці).
  // Велика септима — це й 3-й обертон терції (у G: Фа♯ = 3 × Сі 123 Гц), тож вимагаємо, щоб вона звучала окремою струною.
  if (chord && chord.type === "maj7" && !ownString(db, sr / fft, (chord.root + 11) % 12)) {
    const t = TYPES[0];
    chord = {...chord, name: ROOTS[chord.root], type: "", typeName: t[1], pcs: t[2].map(d => (chord.root + d) % 12)};
  }
  if (chord && chord.type === "5" && !(bass && bass.pc === chord.root && peakNear(db, sr / fft, bass.f * 1.5, bass.db - 18))) chord = null;
  return {chord, c};
}

/** Чи не суперечить хрома c акорду ch: найсильніша нота — з акорду, а «чужих» нот мало.
 *  Після удару звучить переважно найтовща струна (в «Ре» — бас Ре), решта нот швидко стихає, і акорд за
 *  шаблоном не розпізнається, хоча нічого іншого не зіграно. Тоді поточний акорд просто лишаємо. */
export function chordFits(c, ch) {
  if (!c || !ch) return false;
  const mx = Math.max(...c); if (!(mx > 0)) return false;
  let inn = 0, out = 0, top = 0;
  for (let k = 0; k < 12; k++) { if (c[k] > c[top]) top = k; if (ch.pcs.includes(k)) inn += c[k]; else out += c[k]; }
  return ch.pcs.includes(top) && out <= 0.35 * inn;
}

/** Згладжування акордів у часі: показуємо акорд, коли він переміг у STABLE з останніх WIN
 *  кадрів; тиша або «не акорд» довше за HOLD кадрів — нічого не показуємо.
 *  Після зміни акорду попередній ще кілька десятих секунди дзвенить, і його нота може здатися
 *  септимою нового (після G грають Am — Соль ще звучить, і виходить Am7). Тому септакорд, септима
 *  якого — нота одного з двох останніх акордів, що звучав у останні RECENT кадрів (~1 с), показуємо, лише якщо він тримається
 *  TAIL кадрів поспіль. Так само завжди — великий мажорний септакорд (його септиму дає й обертон терції).
 *  Якщо акорд не розпізнано (або розпізнано лише «квінту» тієї ж тоніки — Ре без терції), але хрома (c) не суперечить
 *  показаному акорду (chordFits), він лишається, поки звук не стихне.
 *  step(chord|null, loud, c?) → {cur: показаний акорд або null, changed: показаний акорд змінився}. */
const CAND_AGO = 3;
export function chordSmoother(STABLE = 3, WIN = 4, HOLD = 4, TAIL = 8, RECENT = 12) {
  const win = []; let cur = null, prev = null, quiet = 0, run = 0, runName = null, curAgo = 99, prevAgo = 99, cand = null, candAgo = 99;
  return {
    reset() { win.length = 0; cur = prev = null; quiet = 0; run = 0; runName = null; curAgo = prevAgo = 99; cand = null; candAgo = 99; },
    step(ch, loud, c) {
      if (loud && cur && (!ch || ch.type === "5" && ch.root === cur.root) && chordFits(c, cur)) ch = cur; // див. chordFits
      // Кандидат: акорд, розпізнаний у кадрі удару. Далі лишається майже лише бас (у «Ре» — Ре, Фа♯ і Ля тихі),
      // і шаблон уже не спрацьовує, хоча хрома нічому не суперечить. Такі кадри (до CAND_AGO після удару)
      // рахуємо голосами за кандидата, інакше акорд, розпізнаний лише в одному кадрі, не показується.
      candAgo++;
      if (loud && ch && ch.type !== "5") { cand = ch; candAgo = 0; }
      else if (loud && (!ch || ch.type === "5") && cand && candAgo <= CAND_AGO && chordFits(c, cand)) ch = cand;
      const name = loud && ch ? ch.name : null; curAgo++; prevAgo++;
      win.push(name); if (win.length > WIN) win.shift();
      if (name === runName) run++; else { runName = name; run = 1; }
      let changed = false;
      if (!name) { if (++quiet > HOLD && cur) { cur = null; changed = true; } return {cur, changed}; }
      quiet = 0;
      if (cur && cur.name === name) { cur = ch; curAgo = 0; return {cur, changed}; }
      const sev = ch.pcs[3], tail = ch.type === "maj7" || ch.pcs.length > 3 &&
        (cur && curAgo < RECENT && cur.pcs.includes(sev) || prev && prevAgo < RECENT && prev.pcs.includes(sev));
      const ok = tail ? run >= TAIL : win.filter(x => x === name).length >= STABLE;
      if (ok) { if (cur) { prev = cur; prevAgo = curAgo; } cur = ch; curAgo = 0; changed = true; }
      return {cur, changed};
    },
  };
}

/** Налаштування темпу. */
export const TEMPO = {
  win: 10,        // с — скільки останніх ударів враховуємо
  min: 40, max: 200,
  need: 4,        // скільки ударів треба для першої оцінки
  center: 100,    // уд/хв — найімовірніший темп (перевага при сумнівах між темпом і подвійним/половинним)
  width: 1.2,     // ширина цієї переваги, в октавах темпу
  fast: 0.2,      // частка «серединних» ударів, з якої темп вважаємо удвічі швидшим (приглушені удари)
  fastLocked: 0.12, // те саме, коли бій зафіксовано як «Четвірка»
  pause: 2.5,     // с без ударів, після яких темп «на паузі» (показуємо останній)
};

/** Оцінка темпу за часами ударів (секунди, за зростанням) і їхньою силою w.
 *  Повертає {bpm, conf 0…1, jitter (мс, наскільки удари відхиляються від сітки)} або null. */
export function estimateTempo(ts, ws) {
  const n = ts.length;
  if (n < TEMPO.need) return null;
  const w = ws ? ws.map(x => Math.sqrt(Math.max(0.1, x))) : ts.map(() => 1);
  const pairs = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const dt = ts[j] - ts[i];
    if (dt > 4.5) break;
    pairs.push([dt, w[i] * w[j]]);
  }
  // автокореляція ударів на затримці L (гаусове «вікно», ширше для довших затримок)
  const A = L => { let s = 0; const sg = 0.012 + 0.03 * L; for (const [dt, ww] of pairs) { const d = dt - L; if (d < 3 * sg && d > -3 * sg) s += ww * Math.exp(-d * d / (2 * sg * sg)); } return s; };
  let best = 0, bestS = -1, total = 0;
  const S = [];
  for (let bpm = TEMPO.min; bpm <= TEMPO.max; bpm += 0.5) {
    const p = 60 / bpm;
    // доля p, а також 2, 3, 4 долі (з меншою вагою): так пропущені удари теж рахуються,
    // а темп удвічі швидший за справжній (на половинах долі ударів немає) програє
    let s = A(p) + A(2 * p) / 2 + A(3 * p) / 3 + A(4 * p) / 4;
    const oct = Math.log2(bpm / TEMPO.center) / TEMPO.width;
    s *= Math.exp(-0.5 * oct * oct);
    S.push([bpm, s]); total += s;
    if (s > bestS) { bestS = s; best = bpm; }
  }
  if (bestS <= 0) return null;
  // уточнюємо: середнє dt/k для пар, кратних долі
  let p = 60 / best, num = 0, den = 0;
  for (const [dt, ww] of pairs) {
    const k = Math.round(dt / p);
    if (k < 1 || k > 4) continue;
    const e = dt / k - p;
    if (Math.abs(e) < 0.06 * p) { num += ww * dt; den += ww * k; }
  }
  if (den) p = num / den;
  // відхилення ударів від сітки (мс): медіана відхилень сусідніх інтервалів від кратного половини долі
  // (удари бувають і на «і» — восьмими)
  const res = [], h = p / 2;
  for (let i = 1; i < n; i++) { const dt = ts[i] - ts[i - 1], k = Math.round(dt / h); if (k >= 1 && k <= 8) res.push(Math.abs(dt - k * h) * 1000); }
  res.sort((a, b) => a - b);
  // впевненість: наскільки пік виділяється серед сусідніх темпів (частка «маси» біля переможця)
  let near = 0; for (const [b, s] of S) if (Math.abs(b - best) <= 3) near += s;
  return {bpm: 60 / p, conf: Math.min(1, 3 * near / total), jitter: res.length ? res[res.length >> 1] : 0};
}

/** Слідкування за темпом: add(t, w) — новий удар; get(now) — {bpm, conf, jitter, paused} або null.
 *  Показаний темп згладжений: дрібні зміни — плавно, різка зміна (інша пісня) — після 3 оцінок поспіль. */
export function tempoTracker() {
  const ts = [], ws = []; let shown = null, jump = 0, last = null, need = TEMPO.fast;
  /** Приглушені удари слабкі й детектор їх часто пропускає — тоді лишаються тільки гучні удари (1-й і 3-й), і
   *  темп виходить удвічі повільнішим. Якщо між гучними ударами все ж трапляються удари посередині (хоч кожен
   *  третій-четвертий), правильний темп — удвічі швидший. Частка = «серединні» проміжки / усі «довгі» інтервали. */
  function fixHalf(bpm) {
    const q = 30 / bpm; let m = 0, M = 0; // q — період удвічі швидшого темпу
    for (let i = 1; i < ts.length; i++) {
      const g = ts[i] - ts[i - 1];
      if (g > 0.75 * q && g < 1.25 * q) m++; else if (g > 1.75 * q && g < 2.25 * q) M++;
    }
    if (m + M < 4 || bpm * 2 > TEMPO.max) return bpm;
    return (m / 2) / (m / 2 + M) >= need ? bpm * 2 : bpm;
  }
  return {
    /** Якщо бій зафіксовано як «Четвірка» — удари це й є долі, тож швидший темп приймаємо охочіше. */
    setFast(on) { need = on ? TEMPO.fastLocked : TEMPO.fast; },
    reset() { ts.length = 0; ws.length = 0; shown = null; jump = 0; last = null; },
    count() { return ts.length; },
    times() { return ts.slice(); },
    add(t, w = 1) {
      if (ts.length && t - ts[ts.length - 1] > TEMPO.pause * 2) { ts.length = 0; ws.length = 0; } // довга пауза — нова гра
      ts.push(t); ws.push(w);
      while (ts.length && ts[0] < t - TEMPO.win) { ts.shift(); ws.shift(); }
      let e = estimateTempo(ts, ws);
      if (!e) return;
      e = {...e, bpm: fixHalf(e.bpm)};
      if (shown === null) shown = e.bpm;
      else if (Math.abs(e.bpm / shown - 1) < 0.06) { shown += (e.bpm - shown) * 0.35; jump = 0; }
      else if (++jump >= (Math.abs(Math.log2(e.bpm / shown)) > 0.8 ? 6 : 3)) { shown = e.bpm; jump = 0; } // удвічі швидший/повільніший темп — обережніше
      last = {bpm: shown, conf: e.conf, jitter: e.jitter};
    },
    get(now) {
      if (!last) return null;
      return {...last, paused: !ts.length || now - ts[ts.length - 1] > TEMPO.pause};
    },
  };
}

/** «Бій» — малюнок удару правою рукою. Назва = скільки ударів у такті (4/4):
 *  четвірка — 4 рівні удари (↓ ↓ ↓ ↓), вісімка — 8 рівних (↓↑ ↓↑ ↓↑ ↓↑),
 *  шістка — 6 ударів нерівно: ↓ ↓ ↑ ↑ ↓ ↑ (у восьмих: 0, 2, 3, 5, 6, 7 із 8, тобто проміжки 2-1-2-1-1-1). */
export const BOYS = [
  {id: "4", name: "Четвірка", hint: "4 рівні удари в такті: ↓ ↓ ↓ ↓"},
  {id: "6", name: "Шістка", hint: "6 ударів: ↓ ↓ ↑ ↑ ↓ ↑ (два довших проміжки)"},
  {id: "8", name: "Вісімка", hint: "8 рівних ударів: ↓↑ ↓↑ ↓↑ ↓↑"},
];
const SIX = [2, 1, 2, 1, 1, 1];
const med = a => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };

/** Який бій грають за часами ударів ts (секунди): "4" | "6" | "8" | null (ще не ясно або інший бій).
 *  Рівні удари: швидші за ~143 уд/хв — вісімка, повільніші — четвірка (на слух їх не відрізнити без долі,
 *  тому, якщо вгадало не те, бій можна зафіксувати вручну). */
export function classifyBoy(ts) {
  const t = ts.slice(-17), iois = [];
  for (let i = 1; i < t.length; i++) iois.push(t[i] - t[i - 1]);
  if (iois.length < 7) return null;
  const sorted = iois.slice().sort((a, b) => a - b), lo = sorted[Math.floor(sorted.length * 0.2)];
  if (sorted[sorted.length - 1] > 4 * lo) return null; // пропущені удари / пауза
  const u = med(iois.filter(x => x <= 1.35 * lo));
  // рівні удари: усі проміжки майже однакові
  if (Math.max(...iois) <= 1.3 * Math.min(...iois)) return u < 0.42 ? "8" : "4";
  // шістка: проміжки — 1 або 2 одиниці, і вони йдуть колом 2-1-2-1-1-1
  const q = iois.map(x => x / u);
  if (!q.every(x => (x >= 0.7 && x <= 1.35) || (x >= 1.7 && x <= 2.4))) return null;
  const qi = q.map(x => Math.round(x));
  let best = 0;
  for (let r = 0; r < 6; r++) {
    let ok = 0; for (let i = 0; i < qi.length; i++) if (qi[i] === SIX[(i + r) % 6]) ok++;
    best = Math.max(best, ok / qi.length);
  }
  return best >= 0.8 ? "6" : null;
}
