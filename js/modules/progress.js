// Розділ «Прогрес»: статистика, кнопка входу (її обслуговує sync/firebase-sync.js) і скидання.
// Точність і помилки беруться з S.st (див. core/stats.js): записуються з оновлення, де їх додали.
import {$} from "../core/dom.js";
import {S, resetState, onStateReplaced, today, save} from "../core/state.js";
import {CHORDS, PROGRESSIONS} from "../data/chords.js";
import {theoryCounts} from "./theory.js";
import {LEVELS, UNLOCK_STARS} from "../data/trainer.js";
import {cleanNick, rating} from "../core/stats.js";

const html = `
<div class="card" id="pnotes"></div>
<div class="card" id="prhythm"></div>
<div class="card" id="pchords"></div>
<div class="card" id="pstats"></div>
<div class="card"><p id="acc" class="msg" style="margin-top:0">Прогрес зберігається лише на цьому пристрої</p><button class="btn" id="login">Увійти через Google</button>
<label class="pnick">Нікнейм для таблиці лідерів <span><input id="nick" maxlength="20" autocomplete="nickname" placeholder="3–20 символів"><button class="btn ghost" id="nicksave">Зберегти</button></span></label>
<p id="nickmsg" class="msg"></p></div>
<div class="card"><h3 class="th">Таблиця лідерів</h3>
<p class="msg">Очки — сума найкращих рахунків у вправах і гамах, поділена на 100: кожна вправа дає до 100 очок і рахується один раз. Кожен акорд і кожна акордова послідовність дають стільки очок, яка в них найкраща точність (до 100). Показуються лише нікнейм, очки, зірки й точність.</p>
<div id="lb" class="lb"><p class="msg">Таблиця завантажується, коли є з'єднання з базою.</p></div>
<p><button class="btn ghost" id="lbrefresh">Оновити</button></p></div>
<p><button class="btn ghost" id="reset">Скинути прогрес</button></p>`;

function stat(name, value) { return '<div class="stat"><span>' + name + '</span><b>' + value + '</b></div>'; }
function barRow(name, done, total) {
  return stat(name, done + " / " + total) + '<div class="bar"><i style="width:' + (total ? done / total * 100 : 0) + '%"></i></div>';
}
function tries(n) { const a = n % 10, b = n % 100; return n + (a === 1 && b !== 11 ? " спроба" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? " спроби" : " спроб"); }
function pc(a, b) { return a + b ? Math.round(100 * a / (a + b)) : null; }
function fmtDay(k) { return k.slice(8, 10) + "." + k.slice(5, 7); }
/** Дні, коли щось записано у полях f (наприклад ok+bad), останні n. */
function lastDays(f, n) {
  const d = (S.st && S.st.d) || {};
  return Object.keys(d).sort().filter(k => f.some(x => d[k][x] > 0)).slice(-n).map(k => [k, d[k]]);
}
/** Секунди → «2 год 05 хв», «12 хв» або «до 1 хв». */
function fmtTime(sec) {
  const m = Math.round(sec / 60);
  if (m < 1) return sec > 0 ? "менше хвилини" : "—";
  return m >= 60 ? Math.floor(m / 60) + " год " + String(m % 60).padStart(2, "0") + " хв" : m + " хв";
}
function sum(rows, f) { return rows.reduce((s, r) => s + (r[1][f] || 0), 0); }

/** Стовпчики точності по днях. Підпис значення — лише на останньому дні; решта — у підказці. */
function chart(rows, okF, badF, title) {
  if (rows.length < 2) return "";
  const W = 300, H = 132, top = 18, base = 104, bw = 26, x0 = 40, gap = (W - x0 - 6) / rows.length;
  let s = '', aria = [];
  [50, 100].forEach(v => { const y = base - (base - top) * v / 100; s += '<line x1="' + x0 + '" x2="' + (W - 6) + '" y1="' + y + '" y2="' + y + '" class="pgrid"/><text x="' + (x0 - 6) + '" y="' + (y + 3) + '" text-anchor="end" class="pax">' + v + '%</text>'; });
  rows.forEach((r, i) => {
    const p = pc(r[1][okF], r[1][badF]), h = Math.max(2, (base - top) * p / 100), x = x0 + gap * i + (gap - bw) / 2;
    aria.push(fmtDay(r[0]) + " " + p + "%");
    s += '<g><title>' + fmtDay(r[0]) + ': ' + p + '% (' + r[1][okF] + ' з ' + (r[1][okF] + r[1][badF]) + ')</title>' +
      '<rect x="' + (x - 4) + '" y="' + top + '" width="' + (bw + 8) + '" height="' + (base - top + 20) + '" fill="transparent"/>' +
      '<path d="M' + x + ' ' + base + 'V' + (base - h + 4) + 'q0 -4 4 -4h' + (bw - 8) + 'q4 0 4 4V' + base + 'Z" class="pbar"/>' +
      '<text x="' + (x + bw / 2) + '" y="' + (base + 14) + '" text-anchor="middle" class="pax">' + fmtDay(r[0]) + '</text>' +
      (i === rows.length - 1 ? '<text x="' + (x + bw / 2) + '" y="' + (base - h - 4) + '" text-anchor="middle" class="pval">' + p + '%</text>' : '') + '</g>';
  });
  s += '<line x1="' + x0 + '" x2="' + (W - 6) + '" y1="' + base + '" y2="' + base + '" class="pbase"/>';
  return '<p class="ptitle">' + title + '</p><svg class="pchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + title + ': ' + aria.join(", ") + '">' + s + '</svg>';
}

function notesCard() {
  const all = lastDays(["ok", "bad"], 9999), ok = sum(all, "ok"), bad = sum(all, "bad"), acc = pc(ok, bad);
  const t = S.st && S.st.d[today()], last7 = all.slice(-7), tn = sum(last7, "tn");
  let h = '<h3 class="th">Тренажер нот</h3>';
  if (acc === null) h += '<p class="msg">Точність і помилки почнуть рахуватися, щойно ви зіграєте першу вправу або гаму.</p>';
  else {
    h += '<div class="phero"><div><b>' + acc + '%</b><span>точність</span></div><div><b>' + (100 - acc) + '%</b><span>помилки</span></div></div>' +
      stat("Сьогодні", t && t.ok + t.bad ? pc(t.ok, t.bad) + "% · " + tries(t.ok + t.bad) : "—") +
      stat("Правильних / помилок", ok + " / " + bad) +
      stat("Середній час на ноту (7 днів занять)", tn ? (sum(last7, "t") / tn).toFixed(1).replace(".", ",") + " с" : "—") +
      chart(last7, "ok", "bad", "Точність за останні дні занять");
    const n = (S.st && S.st.n) || {}, hard = Object.keys(n).filter(k => n[k][0] + n[k][1] >= 5 && n[k][1] > 0)
      .sort((a, b) => n[b][1] / (n[b][0] + n[b][1]) - n[a][1] / (n[a][0] + n[a][1])).slice(0, 5);
    if (hard.length) h += '<p class="ptitle">Найскладніші ноти</p>' + hard.map(k => stat(k, (100 - pc(n[k][0], n[k][1])) + "% помилок · " + tries(n[k][0] + n[k][1]))).join("");
  }
  let total = 0, passed = 0, stars = 0;
  LEVELS.forEach((lv, l) => lv.chapters.forEach((ch, c) => ch.ex.forEach((x, e) => {
    const r = S.nex && S.nex[(l + 1) + "." + (c + 1) + "." + (e + 1)]; total++;
    if (r) { stars += r[1]; if (r[1] >= UNLOCK_STARS) passed++; }
  })));
  const ks = Object.keys(S.nex || {}), sc = ks.filter(k => k.indexOf("s.") === 0).length, sx = ks.filter(k => k.indexOf("x.") === 0).length;
  return h + barRow("Вправ пройдено (від " + UNLOCK_STARS + " зірок)", passed, total) + barRow("Зірок зібрано", stars, total * 5) + stat("Гам зіграно (гама + позиція)", sc) + stat("Переходів між позиціями зіграно", sx);
}

function rhythmCard() {
  const all = lastDays(["rok", "rbad"], 9999), last7 = all.slice(-7), acc = pc(sum(all, "rok"), sum(all, "rbad")), rn = sum(last7, "rn");
  let h = '<h3 class="th">Ритм</h3>';
  if (acc === null) return h + '<p class="msg">Статистика ритму з\'явиться після першої вправи в «Тренажері ритму».</p>';
  return h + '<div class="phero"><div><b>' + acc + '%</b><span>ударів у долю</span></div><div><b>' + (rn ? Math.round(sum(last7, "rms") / rn) : "—") + ' мс</b><span>середнє відхилення (7 днів)</span></div></div>' +
    stat("Ударів усього", sum(all, "rok") + sum(all, "rbad")) + chart(last7, "rok", "rbad", "Удари в долю за останні дні занять");
}

function chordsCard() {
  const all = lastDays(["cok", "cbad"], 9999), last7 = all.slice(-7), acc = pc(sum(all, "cok"), sum(all, "cbad")), cp = S.cp || {};
  const names = CHORDS.map(c => c[0]), learned = names.filter(k => S.chords[k] === true).length, rep = names.filter(k => S.chords[k] === "r");
  const reps = names.reduce((s, k) => s + ((cp[k] && cp[k].rs) || 0) + ((cp[k] && cp[k].rb) || 0), 0);
  const pl = PROGRESSIONS.filter(p => cp["p:" + p.id] && cp["p:" + p.id].n && cp["p:" + p.id].a >= 90).length;
  let h = '<h3 class="th">Акорди</h3>';
  if (acc !== null) h += '<div class="phero"><div><b>' + acc + '%</b><span>струн і ударів правильно</span></div><div><b>' + reps + '</b><span>повторень акордів</span></div></div>';
  else h += '<p class="msg">Точність з\'явиться після першого заняття в тренажері акордів (натисніть на акорд у розділі «Акорди»).</p>';
  h += barRow("Акорди вивчено", learned, CHORDS.length) + barRow("Послідовності вивчено", pl, PROGRESSIONS.length);
  if (rep.length) h += stat("Повторити", rep.join(", "));
  return h + chart(last7, "cok", "cbad", "Точність акордів за останні дні занять");
}

function render() {
  const c = CHORDS.filter(x => S.chords[x[0]] === true).length, tc = theoryCounts(), d = Object.keys(S.days).length;
  let streak = 0; const dt = new Date();
  while (S.days[dt.toISOString().slice(0, 10)]) { streak++; dt.setDate(dt.getDate() - 1); }
  $("pnotes").innerHTML = notesCard();
  $("prhythm").innerHTML = rhythmCard();
  $("pchords").innerHTML = chordsCard();
  if (document.activeElement !== $("nick")) $("nick").value = S.nick || "";
  nickMsg();
  $("pstats").innerHTML = '<h3 class="th">Загалом</h3>' + stat("Днів занять", d) + actStats() + stat("Поспіль зараз", streak) + stat("Нот зіграно", S.notes || 0)
    + barRow("Акорди вивчено", c, CHORDS.length) + barRow("Уроки теорії", tc.done, tc.total);
}

/** Час на вправах (ноти, гами, ритм) і акордах; теорію не рахуємо. */
function actStats() {
  const dd = (S.st && S.st.d) || {}, keys = Object.keys(dd).sort(), t = dd[today()];
  const all = keys.reduce((s, k) => s + (dd[k].act || 0), 0), w = keys.slice(-7).reduce((s, k) => s + (dd[k].act || 0), 0);
  return stat("Час на вправах і акордах: усього", fmtTime(all)) + stat("Сьогодні", fmtTime(t && t.act || 0)) + stat("Останні 7 днів занять", fmtTime(w));
}

function nickMsg() {
  const r = rating();
  $("nickmsg").textContent = S.nick ? "Ваші очки: " + r.score + " · зірок " + r.stars + " · точність " + r.acc + "%. У таблиці ви з’явитеся, коли ввійдете через Google." : "Задайте нікнейм, щоб потрапити в таблицю лідерів (потрібен вхід через Google).";
}

function init() {
  $("reset").onclick = resetState;
  $("nicksave").onclick = () => {
    const raw = $("nick").value, n = cleanNick(raw);
    if (raw.trim() === "") { S.nick = ""; save(); nickMsg(); $("nickmsg").textContent = "Нікнейм прибрано: вас не буде в таблиці лідерів."; return; }
    if (!n) { $("nickmsg").textContent = "Нікнейм: 3–20 символів — літери, цифри, пробіл, _ . -"; return; }
    S.nick = n; $("nick").value = n; save(); nickMsg();
  };
  onStateReplaced(render);
}

export default {id: "prog", title: "Прогрес", html, init, onShow: render};
