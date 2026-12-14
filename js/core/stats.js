// Статистика вправ: правильні й неправильні спроби по днях і по нотах, швидкість, ритм.
// Живе в спільному стані S (синхронізується разом із прогресом):
//   S.st.d["YYYY-MM-DD"] = {ok, bad, t, tn, rok, rbad, rms, rn}
//     ok/bad — правильні й неправильні ноти; t/tn — сума секунд і кількість нот із часом;
//     rok/rbad — удари в ритмі (влучання «добре» і краще / промахи); rms/rn — сума |відхилення| мс і кількість
//     act — активний час на вправах і акордах, секунди (теорія не рахується)
//     cok/cbad — тренажер акордів: правильно / неправильно зіграні струни й удари
//   S.st.n["Фа♯"] = [ok, bad] — по назві ноти
import {S, today, save} from "./state.js";
import {LEVELS, SCALES, POSITIONS, SHIFTS, scaleKey, shiftKey} from "../data/trainer.js";
import {CHORDS, PROGRESSIONS} from "../data/chords.js";

let saveT = 0;
function day() {
  S.st = S.st || {d: {}, n: {}};
  const k = today();
  return S.st.d[k] || (S.st.d[k] = {ok: 0, bad: 0, t: 0, tn: 0, rok: 0, rbad: 0, rms: 0, rn: 0});
}
/** Зберегти не частіше ніж раз на 2 с (ритм пише кожен удар). */
function later() { clearTimeout(saveT); saveT = setTimeout(save, 2000); }
/** Активний час: кожна спроба (нота, удар, струна акорду) додає час від попередньої, якщо пауза ≤ ACT_GAP с.
 *  Довша пауза чи згорнута вкладка — відлік починається заново, тож перерви не рахуються. */
const ACT_GAP = 20;
let lastAct = 0;
function active() {
  const now = Date.now();
  if (document.hidden) { lastAct = 0; return; }
  const gap = (now - lastAct) / 1000;
  if (lastAct && gap > 0 && gap <= ACT_GAP) { const d = day(); d.act = Math.round(((d.act || 0) + gap) * 10) / 10; }
  lastAct = now;
}
function byNote(name, i) { const n = S.st.n[name] || (S.st.n[name] = [0, 0]); n[i]++; }

/** Правильно зіграна нота; sec — скільки секунд пішло (або не вказано). */
export function noteOk(name, sec) {
  active(); const d = day(); d.ok++;
  if (sec > 0 && sec < 30) { d.t = Math.round((d.t + sec) * 100) / 100; d.tn++; }
  byNote(name, 0); later();
}
/** Неправильна спроба: треба було зіграти name. */
export function noteBad(name) { active(); day().bad++; byNote(name, 1); later(); }
/** Удар у ритмі: off — відхилення в мс або null (промах/пропуск); good — чи в межах оцінки. */
export function rhythmHit(off, good) {
  active(); const d = day();
  if (good) d.rok++; else d.rbad++;
  if (off !== null) { d.rms += Math.abs(off); d.rn++; }
  later();
}

/** Тренажер акордів: струна чи удар зіграні правильно (ok) чи ні. */
export function chordHit(ok) { active(); const d = day(); if (ok) d.cok = (d.cok || 0) + 1; else d.cbad = (d.cbad || 0) + 1; later(); }

/** Зірки за точність акорду чи послідовності (0…100). */
export function chordStars(a) { return a >= 90 ? 5 : a >= 80 ? 4 : a >= 70 ? 3 : a >= 55 ? 2 : a > 0 ? 1 : 0; }

/** Злиття двох копій статистики (вхід через Google): у кожному полі беремо більше. */
export function mergeStats(a, b) {
  const out = {d: {}, n: {}};
  [a, b].forEach(x => {
    if (!x) return;
    Object.keys(x.d || {}).forEach(k => { const o = out.d[k] || (out.d[k] = {}); Object.keys(x.d[k]).forEach(f => { o[f] = Math.max(o[f] || 0, x.d[k][f]); }); });
    Object.keys(x.n || {}).forEach(k => { const o = out.n[k] || (out.n[k] = [0, 0]); o[0] = Math.max(o[0], x.n[k][0]); o[1] = Math.max(o[1], x.n[k][1]); });
  });
  return out;
}

/** Рейтинг для таблиці лідерів. Очки = сума найкращих рахунків у вправах і гамах / 100
 *  плюс найкраща точність у кожному акорді й послідовності (до 100 очок за кожен)
 *  (кожна вправа рахується один раз, тож очки не накрутити повторами; максимум ~100 за вправу).
 *  Зірки — сума найкращих зірок; точність — % правильних нот за весь час. */
export function rating() {
  let score = 0, stars = 0;
  // лише вправи й гами, які є зараз (старі результати прибраних глав не рахуються)
  const live = new Set();
  SCALES.forEach(x => { POSITIONS.forEach(p => live.add(scaleKey(x.name, p))); SHIFTS.forEach(s => live.add(shiftKey(x.name, s))); });
  LEVELS.forEach((lv, l) => lv.chapters.forEach((ch, c) => ch.ex.forEach((x, e) => live.add((l + 1) + "." + (c + 1) + "." + (e + 1)))));
  Object.keys(S.nex || {}).forEach(k => { if (live.has(k)) { score += S.nex[k][0] || 0; stars += S.nex[k][1] || 0; } });
  // акорди й послідовності: найкраща точність (до 100 очок за кожен) і зірки за неї
  CHORDS.map(c => c[0]).concat(PROGRESSIONS.map(p => "p:" + p.id)).forEach(k => { const r = S.cp && S.cp[k]; if (r && r.b) { score += r.b * 100; stars += chordStars(r.b); } });
  let ok = 0, bad = 0;
  Object.values((S.st && S.st.d) || {}).forEach(d => { ok += d.ok || 0; bad += d.bad || 0; });
  return {score: Math.round(score / 100), stars, acc: ok + bad ? Math.round(100 * ok / (ok + bad)) : 0};
}
/** Нікнейм: обрізати пробіли, 3–20 символів — літери, цифри, пробіл, _ . - */
export function cleanNick(t) {
  const n = String(t || "").replace(/\s+/g, " ").trim();
  return /^[\p{L}\p{N} _.\-]{3,20}$/u.test(n) ? n : null;
}
