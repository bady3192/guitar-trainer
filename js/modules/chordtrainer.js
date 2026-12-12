// Тренажер акорду й акордової послідовності (відкривається з розділу «Акорди», js/modules/chords.js).
// Акорд: етап 1 — 10 разів перебрати струни акорду по одній (кожну струну перевіряємо за висотою ноти,
// core/pitch.js); етап 2 — 10 ударів боєм (весь акорд перевіряємо за спектром, core/chroma.js).
// Точність = середнє двох етапів: етап 1 — частка струн, зіграних правильно з першої спроби;
// етап 2 — частка ударів, у яких звучить саме цей акорд. Від LEARN% акорд вивчено, менше — «повторити».
// Послідовність: акорди по черзі, PASSES проходів; без темпу (наступний акорд — після правильного удару)
// або під клік метронома (кожен акорд — один такт на 4 долі).
// Прогрес: S.cp[назва або "p:"+id] = {rs: повторів перебором, rb: ударів (для послідовності — проходів),
// n: завершених сесій, a: остання точність, b: найкраща, t: коли}; вивчений акорд — S.chords[назва] = true,
// «повторити» — "r". Суворість перевірки удару й темп — на пристрої: localStorage "gt1-ccal", "gt1-ctempo", "gt1-ctbpm".
import {$} from "../core/dom.js";
import {S, mark, save} from "../core/state.js";
import {onSpectrum, startMic, stopMic, isListening, gate} from "../core/pitch.js";
import {chroma, matchChord, chordNotes, chordPcs, arpDetector, STRICT_NAMES, STRICT_DEF} from "../core/chroma.js";
import {chordHit} from "../core/stats.js";
import {CHORDS, chordBy} from "../data/chords.js";
import {chordSvg} from "../core/chordsvg.js";
import {PC_NAMES, STRING_NAMES} from "../data/trainer.js";

export const REPS = 10, STRUMS = 10, LEARN = 90, PASSES = 4;
// темп послідовності: TEMPO_KEY — 0 (без темпу) або уд/хв; BPM_KEY — останній вибраний темп, щоб не губився, коли клік вимкнено
const CAL = "gt1-ccal", TEMPO_KEY = "gt1-ctempo", BPM_KEY = "gt1-ctbpm", BPM = {min: 30, max: 120, def: 50, step: 5};
const ALL = CHORDS.map(c => c[1]);
let cal = {}, tempo = 0, bpm = BPM.def;
try { cal = JSON.parse(localStorage.getItem(CAL)) || {}; } catch (e) {}
try { tempo = +localStorage.getItem(TEMPO_KEY) || 0; bpm = +localStorage.getItem(BPM_KEY) || tempo || BPM.def; } catch (e) {}
bpm = Math.max(BPM.min, Math.min(BPM.max, bpm)); if (tempo) tempo = bpm;
const strict = () => (cal.s >= 0 && cal.s < STRICT_NAMES.length ? cal.s : STRICT_DEF);

export const html = `
<div id="ct" hidden>
<button class="nback" id="ctBack">← До списку</button>
<div id="ctHead" class="nhead"></div>
<div class="card center">
<div id="ctStage" class="ctstage"></div>
<div id="ctDiag" class="ctdiag"></div>
<div id="ctStr" class="ctstr"></div>
<p id="ctMsg" class="ctmsg" aria-live="polite">Натисніть «Старт» і грайте</p>
<div id="ctMeter" class="ctmeter" aria-hidden="true"></div>
<div id="ctRes" class="nres" hidden></div>
<div id="ctTempoBox" class="cttempo">
<label class="cttog"><input type="checkbox" id="ctTempoOn"> Грати під клік (темп)</label>
<div id="ctTempoCtl">
<div class="cttrow"><button class="btn ghost" id="ctBpmM" aria-label="Повільніше">−</button><div><b id="ctBpmV"></b> уд/хв</div><button class="btn ghost" id="ctBpmP" aria-label="Швидше">+</button></div>
<input type="range" id="ctBpm" aria-label="Темп послідовності">
</div>
</div>
<p><button class="btn" id="ctStart">Старт</button> <button class="btn ghost" id="ctSkip" hidden>Не звучить — далі</button></p>
</div>
<div class="card ctset">
<label>Суворість перевірки удару<select id="ctStrict" class="sel"></select></label>
<p class="msg" id="ctHelp"></p>
</div>
</div>`;

const HELP_C = "Етап 1: " + REPS + " разів переберіть струни акорду по одній, від товстої до тонкої (струни з × не грайте). Грайте у зручному темпі й не глушіть струни: попередні можуть звучати далі. Струна зарахована, якщо після удару з’явилась її нота; не та нота — помилка, грайте струну ще раз. Етап 2: " + STRUMS + " ударів по всіх струнах, з паузою між ударами. Удар зарахований, якщо звучать усі ноти акорду і майже немає сторонніх. Точність — середнє двох етапів: від " + LEARN + "% акорд вивчено, менше — «повторити». Стовпчики внизу показують, які ноти чує мікрофон (жовті — ноти акорду). Якщо правильні удари не зараховуються, зменште суворість; якщо зараховуються й неправильні — збільште. Гітара має бути налаштована у стандартний стрій. Якщо мікрофон не чує тихих звуків, змініть чутливість у «Тюнері».";
const HELP_P = "Грайте акорди по черзі, " + PASSES + " проходи. Без кліку наступний акорд з’являється після правильного удару. Якщо увімкнути «Грати під клік», темп можна вибрати від " + BPM.min + " до " + BPM.max + " уд/хв (починайте повільно, швидше — коли переходи виходять чисто); лунає клік, спершу 4 долі відліку, далі кожен акорд звучить один такт (4 долі): вдарте його на початку такту. Акорд зарахований, якщо він прозвучав правильно у своєму такті (або без темпу — з першого удару). Точність — частка зарахованих акордів, від " + LEARN + "% послідовність вивчено. Суворість перевірки — як у тренажері акорду.";

let item = null, onBack = null, run = false, own = false, stage = 0;
// етап 1: notes — струни акорду; rep — повтор; si — яка струна; slotErr — чи була помилка на цій струні
let notes = [], rep = 0, si = 0, slotErr = false, s1ok = 0, s1bad = 0;
const arp = arpDetector();
// етап 2 і послідовність: hist — останні рівні (для пошуку удару), lastOn — час останнього удару, pend — оцінка удару
let hist = [], lastOn = 0, pend = null, s2ok = 0, s2bad = 0, strums = 0;
// послідовність: seq — назви акордів, pos — поточний, slot — стан кожного (1 ок, −1 помилка), tempo-режим: mac (клік), t0, beat
let seq = [], pos = 0, slot = [], mac = null, t0 = 0, beat = 0, schedT = 0, nextBeat = 0, uiT = 0;
let saveT = 0;
function later() { clearTimeout(saveT); saveT = setTimeout(save, 2000); }

function key() { return item.kind === "c" ? item.name : "p:" + item.p.id; }
function rec() { S.cp = S.cp || {}; return S.cp[key()] || (S.cp[key()] = {rs: 0, rb: 0, n: 0, a: 0, b: 0, t: 0}); }
function noteName(m) { return PC_NAMES[m % 12]; }
function place(n) { return STRING_NAMES[n.s] + " струна, " + (n.fret ? n.fret + "-й лад" : "відкрита"); }
function msg(t, cls) { const e = $("ctMsg"); e.textContent = t; e.className = "ctmsg" + (cls ? " " + cls : ""); }
function esc(t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
function plural(n, one, few, many) { const a = n % 10, b = n % 100; return n + " " + (a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many); }

/* ---------- Відкрити / закрити ---------- */
/** Відкрити тренажер: it = {kind: "c", name} | {kind: "p", p: послідовність}; back() — повернення до списку. */
export function open(it, back) {
  stop(); item = it; onBack = back;
  if (it.kind === "c") { const c = chordBy(it.name); item.f = c[1]; item.fing = c[2]; }
  $("ct").hidden = false; $("ctRes").hidden = true;
  $("ctTempoBox").hidden = it.kind !== "p";
  $("ctHelp").textContent = it.kind === "c" ? HELP_C : HELP_P;
  head(); reset(); window.scrollTo(0, 0);
}
export function close() { stop(); $("ct").hidden = true; item = null; }

function head() {
  const r = (S.cp && S.cp[key()]) || null;
  const info = r ? (item.kind === "c" ? "Повторень: перебором " + r.rs + ", боєм " + r.rb : "Проходів: " + r.rb) + (r.n ? " · остання точність " + r.a + "%, найкраща " + r.b + "%" : "") : "Ще не відпрацьовано";
  $("ctHead").innerHTML = item.kind === "c"
    ? '<div class="nk">Тренажер акорду</div><div class="nt" style="font:700 26px Georgia,serif">' + esc(item.name) + '</div><div class="nd">' + info + '</div>'
    : '<div class="nk">Акордова послідовність · ' + esc(item.p.key) + '</div><div class="nt" style="font:700 20px Georgia,serif">' + item.p.ch.join(" – ") + '</div><div class="nd">' + esc(item.p.deg) + ' · ' + info + '</div>';
}

function reset() {
  stage = item.kind === "c" ? 1 : 3; rep = 0; si = 0; s1ok = s1bad = 0; s2ok = s2bad = 0; strums = 0; slotErr = false;
  pend = null; arp.reset();
  if (item.kind === "c") notes = chordNotes(item.f);
  else { seq = []; for (let i = 0; i < PASSES; i++) seq = seq.concat(item.p.ch); pos = 0; slot = seq.map(() => 0); }
  draw(); msg("Натисніть «Старт» і грайте"); meter(null);
}

/* ---------- Малювання ---------- */
function draw() {
  if (!item) return;
  const sk = $("ctSkip"); sk.hidden = !run || !(stage === 1 || (stage === 3 && !tempo));
  sk.textContent = stage === 1 ? "Не звучить — далі" : "Пропустити акорд";
  tempoUi();
  if (stage === 1 || stage === 2) {
    $("ctStage").innerHTML = stage === 1
      ? '<b>Етап 1 з 2 · перебір по струнах</b><span>Повтор ' + Math.min(rep + 1, REPS) + ' з ' + REPS + '</span>' + dots(REPS, rep)
      : '<b>Етап 2 з 2 · бій</b><span>Удар ' + Math.min(strums + 1, STRUMS) + ' з ' + STRUMS + '</span>' + dots(STRUMS, strums);
    $("ctDiag").innerHTML = '<div class="ctch">' + chordSvg(item.f, item.fing) + '</div>';
    $("ctStr").innerHTML = stage === 1 ? item.f.map((v, i) => {
      const s = 6 - i, k = notes.findIndex(n => n.s === s);
      if (k < 0) return '<span class="cts off"><i>' + s + '</i>×</span>';
      const st = k < si ? "done" : k === si ? (slotErr ? "cur err" : "cur") : "";
      return '<span class="cts ' + st + '"><i>' + s + '</i>' + noteName(notes[k].m) + '</span>';
    }).join("") : "";
  } else if (stage === 3) {
    const n = item.p.ch.length, pass = Math.floor(pos / n), cur = seq[Math.min(pos, seq.length - 1)], nx = seq[pos + 1];
    $("ctStage").innerHTML = '<b>Прохід ' + Math.min(pass + 1, PASSES) + ' з ' + PASSES + (tempo ? ' · ' + tempo + ' уд/хв' : ' · без темпу') + '</b>' +
      '<span class="ctseq">' + seq.slice(pass * n, pass * n + n).map((c, i) => { const j = pass * n + i; return '<em class="' + (slot[j] > 0 ? "ok" : slot[j] < 0 ? "bad" : j === pos ? "cur" : "") + '">' + esc(c) + '</em>'; }).join("") + '</span>';
    $("ctDiag").innerHTML = '<div class="ctch"><b>' + esc(cur) + '</b>' + chordSvg(chordBy(cur)[1], chordBy(cur)[2]) + '</div>' +
      (nx ? '<div class="ctch next"><b>далі: ' + esc(nx) + '</b>' + chordSvg(chordBy(nx)[1], chordBy(nx)[2]) + '</div>' : "");
    $("ctStr").innerHTML = "";
  }
}
function dots(n, k) { let s = '<span class="ctdots">'; for (let i = 0; i < n; i++) s += '<i class="' + (i < k ? "on" : "") + '"></i>'; return s + '</span>'; }

/** Стовпчики хроми: які ноти чує мікрофон. Ноти потрібного акорду — кольором акценту. */
function meter(c, pcs) {
  const m = $("ctMeter");
  if (!c) { m.innerHTML = ""; return; }
  const mx = Math.max(...c, 0.01);
  m.innerHTML = c.map((v, k) => '<span class="' + (pcs.includes(k) ? "in" : "") + '"><i style="height:' + Math.round(100 * v / mx) + '%"></i><b>' + PC_NAMES[k].replace("Соль", "Сол") + '</b></span>').join("");
}

/* ---------- Старт / стоп ---------- */
function start() {
  if (!item) return;
  if (stage === 0 || !$("ctRes").hidden) reset();
  $("ctRes").hidden = true;
  run = true; $("ctStart").textContent = "Стоп"; mark();
  hist = []; lastOn = 0; pend = null; arp.reset();
  if (!isListening()) { own = true; startMic(); setTimeout(() => { if (run && !isListening()) msg("Мікрофон недоступний — перевірте дозвіл у браузері", "bad"); }, 1500); }
  if (stage === 3 && tempo) startClick();
  prompt(); draw();
}
export function stop() {
  if (run) { run = false; $("ctStart").textContent = "Старт"; msg("Пауза. «Старт» — продовжити з того ж місця"); }
  stopClick(); later(); draw();
}
/** Розділ «Акорди» сховали: зупинити тренажер і мікрофон, якщо його вмикали ми. */
export function hide() { stop(); if (own) { own = false; stopMic(); } }

function prompt() {
  if (stage === 1) { const n = notes[si]; msg("Зіграйте " + place(n) + " — " + noteName(n.m)); }
  else if (stage === 2) msg("Вдарте по всіх струнах акорду " + item.name);
  else if (stage === 3 && !tempo) msg("Вдарте акорд " + seq[pos]);
}

/* ---------- Етап 1: перебір ---------- */
// Струни перевіряємо за спектром (core/chroma.js, arpDetector): після кожного удару шукаємо ноту,
// яка з'явилась, — попередні струни можуть дзвеніти далі, темп будь-який (від ~0,3 с між струнами).
// Правильною вважаємо ту саму ноту в будь-якій октаві (ноти акорду часто повторюються октавами).
// Нота поза акордом — помилка: струна зарахується, але не з першої спроби.
function handleArp(db, sr, n, level) {
  const r = arp.step(db, sr, n, level, notes, si, gate());
  if (!r) return;
  if (r.wrong !== undefined) {
    if (!slotErr) { slotErr = true; draw(); }
    msg("Не та нота: чую " + PC_NAMES[r.wrong] + ", а треба " + noteName(notes[si].m) + " (" + place(notes[si]) + ")", "bad");
    return;
  }
  if (r.skip) doneString(false); // струну si не почули, а наступна вже звучить — si рахуємо як помилку
  doneString(!slotErr);
}
function doneString(ok) {
  if (ok) s1ok++; else s1bad++;
  chordHit(ok); slotErr = false; si++;
  if (si >= notes.length) {
    si = 0; rep++; rec().rs++; later();
    if (rep >= REPS) { stage = 2; strums = 0; hist = []; lastOn = performance.now(); msg("Етап 1 готовий: " + pc(s1ok, s1bad) + "% струн правильно. Тепер бій: вдарте по всіх струнах", "ok"); draw(); return; }
  }
  draw(); prompt();
}
function pc(a, b) { return a + b ? Math.round(100 * a / (a + b)) : 0; }

/* ---------- Удар (етап 2 і послідовність) ---------- */
// Удар — різкий ріст гучності (у 1,6 раза від найтихішого з трьох попередніх кадрів, вище порогу тиші).
// Акорд оцінюємо через 270–450 мс після удару (вікно спектра ~0,35 с тоді заповнене самим акордом).
function handleSpec(db, sr, n, level) {
  if (run && stage === 1) { meter(level > gate() ? chroma(db, sr, n) : null, chordPcs(item.f)); handleArp(db, sr, n, level); return; }
  if (!run || (stage !== 2 && stage !== 3)) return;
  const now = performance.now(), mn = hist.length ? Math.min(...hist) : 1;
  hist.push(level); if (hist.length > 3) hist.shift();
  const target = stage === 2 ? item.f : chordBy(currentChord())[1];
  const c = chroma(db, sr, n);
  meter(level > gate() ? c : null, chordPcs(target));
  if (level > gate() && level > 1.6 * mn && now - lastOn > 350) { lastOn = now; pend = {k: 0, res: [], on: now, target}; return; }
  if (!pend) return;
  pend.k++;
  if (pend.k >= 3) pend.res.push(matchChord(c, pend.target, strict(), ALL));
  if (pend.k >= 5 || (pend.res.length && pend.res[pend.res.length - 1].ok)) {
    const r = pend.res.find(x => x.ok) || pend.res.reduce((a, b) => (b.frac > a.frac ? b : a)), on = pend.on;
    pend = null;
    if (stage === 2) strum(r); else progStrum(r, on);
  }
}
/** Чому удар не зараховано — коротко для користувача. */
function why(r) {
  if (r.ok) return "";
  if (r.like >= 0) return "схоже на " + CHORDS[r.like][0];
  if (r.miss.length) return "не чути: " + r.miss.map(k => PC_NAMES[k]).join(", ");
  if (r.extra >= 0) return "зайва нота: " + PC_NAMES[r.extra];
  return "звук нечіткий (" + Math.round(r.frac * 100) + "% нот акорду)";
}
function strum(r) {
  strums++; if (r.ok) s2ok++; else s2bad++;
  chordHit(r.ok); rec().rb++; later();
  if (r.ok) msg("✓ Акорд звучить правильно", "ok"); else msg("✗ Не зараховано: " + why(r), "bad");
  draw();
  if (strums >= STRUMS) finish();
}

/* ---------- Послідовність ---------- */
function currentChord() { return seq[Math.min(pos, seq.length - 1)]; }
function progStrum(r, on) {
  if (tempo) { // зараховуємо в такт, у який припав удар (з запасом 0,2 с до початку такту)
    if (!mac) return;
    const t = mac.currentTime - (performance.now() - on) / 1000, i = Math.floor((t - t0 + 0.2) / (4 * beat));
    if (i >= 0 && i < seq.length && !slot[i] && r.ok) { slot[i] = 1; chordHit(true); msg("✓ " + seq[i], "ok"); draw(); }
    else if (i === pos && !r.ok && !slot[i]) msg("✗ " + seq[i] + ": " + why(r), "bad");
    return;
  }
  if (r.ok) {
    if (!slot[pos]) { slot[pos] = 1; chordHit(true); }
    msg("✓ " + seq[pos], "ok"); nextChord();
  } else {
    if (!slot[pos]) { slot[pos] = -1; chordHit(false); }
    msg("✗ " + seq[pos] + ": " + why(r) + ". Ще раз", "bad"); draw();
  }
}
function nextChord() {
  pos++;
  if (pos % item.p.ch.length === 0) { rec().rb++; later(); }
  if (pos >= seq.length) { finish(); return; }
  draw(); if (!tempo) setTimeout(() => { if (run && stage === 3) prompt(); }, 700);
}
// клік під темп: власний звук (високий, коротший за 30 мс — перевірка акорду його не чує, бо дивиться до 1000 Гц)
function startClick() {
  stopClick();
  mac = new (window.AudioContext || window.webkitAudioContext)(); mac.resume();
  // t0 — початок такту першого акорду; продовжуємо з поточного акорду pos після 4 доль відліку
  beat = 60 / tempo; t0 = mac.currentTime + 0.3 + 4 * beat - pos * 4 * beat; nextBeat = pos * 4 - 4;
  schedT = setInterval(sched, 25); uiT = setInterval(tick, 50);
}
function stopClick() { clearInterval(schedT); clearInterval(uiT); if (mac) { mac.close(); mac = null; } }
function click(t, acc) {
  const o = mac.createOscillator(), g = mac.createGain();
  o.frequency.value = acc ? 3000 : 2200; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(acc ? 0.5 : 0.3, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  o.connect(g).connect(mac.destination); o.start(t); o.stop(t + 0.04);
}
function sched() {
  if (!mac) return;
  while (t0 + nextBeat * beat < mac.currentTime + 0.12) {
    const b = nextBeat; if (b < seq.length * 4) click(t0 + b * beat, ((b % 4) + 4) % 4 === 0); nextBeat++;
  }
}
function tick() {
  if (!mac || !run) return;
  const t = mac.currentTime, bar = 4 * beat, i = Math.floor((t - t0) / bar);
  const s0 = t0 + pos * bar; // початок такту, з якого (від)новили гру
  if (t < s0) { msg("Відлік: " + (Math.floor((t - (s0 - bar)) / beat) + 1) + " — приготуйтеся грати " + seq[pos]); return; }
  // такт закінчився (і ще 0,6 с на оцінку удару) — якщо акорд не прозвучав, це помилка
  for (let j = 0; j < Math.min(i, seq.length); j++) if (!slot[j] && t > t0 + (j + 1) * bar + 0.6) { slot[j] = -1; chordHit(false); draw(); }
  if (i !== pos && i < seq.length) { pos = i; if (pos % item.p.ch.length === 0 && pos) { rec().rb++; later(); } msg("Грайте " + seq[pos]); draw(); }
  if (i >= seq.length && t > t0 + seq.length * bar + 0.7) { slot.forEach((v, j) => { if (!v) { slot[j] = -1; chordHit(false); } }); rec().rb++; finish(); }
}

/* ---------- Пропуск і результат ---------- */
function skip() {
  if (!run) return;
  if (stage === 1) { slotErr = true; msg("Струну пропущено — це помилка", "bad"); doneString(false); }
  else if (stage === 3 && !tempo) { if (!slot[pos]) { slot[pos] = -1; chordHit(false); } msg("Пропущено: " + seq[pos], "bad"); nextChord(); }
}

function finish() {
  run = false; stopClick(); $("ctStart").textContent = "Знову";
  let acc, detail;
  if (item.kind === "c") {
    const a1 = pc(s1ok, s1bad), a2 = pc(s2ok, s2bad);
    acc = Math.round((a1 + a2) / 2);
    detail = "Перебір: " + a1 + "% (" + s1ok + " з " + (s1ok + s1bad) + " струн) · бій: " + a2 + "% (" + s2ok + " з " + STRUMS + " ударів)";
  } else {
    const ok = slot.filter(v => v > 0).length;
    acc = pc(ok, seq.length - ok);
    detail = "Зараховано " + ok + " з " + plural(seq.length, "акорда", "акордів", "акордів");
  }
  const r = rec(), learned = acc >= LEARN;
  r.n++; r.a = acc; r.b = Math.max(r.b || 0, acc); r.t = Date.now();
  if (item.kind === "c") S.chords[item.name] = learned ? true : "r";
  clearTimeout(saveT); save();
  stage = 0; draw(); head(); meter(null);
  msg(learned ? "Готово!" : "Ще трохи практики", learned ? "ok" : "");
  const res = $("ctRes"); res.hidden = false;
  res.innerHTML = '<div class="ctacc">' + acc + '%</div><p>' + detail + '</p>' +
    (learned ? '<p><span class="cbadge ok">вивчив</span> ' + (item.kind === "c" ? "Акорд" : "Послідовність") + ' зараховано (від ' + LEARN + '%).</p>'
             : '<p><span class="cbadge r">повторити</span> Для зарахування потрібно від ' + LEARN + '%. Спробуйте ще раз.</p>');
}

/* ---------- Темп послідовності ---------- */
// Темп міняємо лише на паузі: «Старт» продовжить із того ж акорду вже в новому темпі.
function tempoUi() {
  const on = $("ctTempoOn"); on.checked = !!tempo; on.disabled = run;
  $("ctTempoCtl").hidden = !tempo;
  $("ctBpm").value = bpm; $("ctBpmV").textContent = bpm;
  ["ctBpm", "ctBpmM", "ctBpmP"].forEach(id => { $(id).disabled = run; });
}
function setTempo(on, v) {
  if (run) return;
  if (v !== undefined) bpm = Math.max(BPM.min, Math.min(BPM.max, v));
  tempo = on ? bpm : 0;
  try { localStorage.setItem(TEMPO_KEY, tempo); localStorage.setItem(BPM_KEY, bpm); } catch (e) {}
  draw();
}

export function init() {
  const r = $("ctBpm"); r.min = BPM.min; r.max = BPM.max; r.step = 1;
  r.oninput = () => setTempo(true, +r.value);
  $("ctBpmM").onclick = () => setTempo(true, bpm - BPM.step);
  $("ctBpmP").onclick = () => setTempo(true, bpm + BPM.step);
  $("ctTempoOn").onchange = e => setTempo(e.target.checked);
  tempoUi();
  const ss = $("ctStrict");
  ss.innerHTML = STRICT_NAMES.map((n, i) => '<option value="' + i + '">' + n[0].toUpperCase() + n.slice(1) + (i === STRICT_DEF ? " (типова)" : "") + '</option>').join("");
  ss.value = strict();
  ss.onchange = () => { cal.s = +ss.value; try { localStorage.setItem(CAL, JSON.stringify(cal)); } catch (e) {} };
  $("ctStart").onclick = () => (run ? stop() : start());
  $("ctSkip").onclick = skip;
  $("ctBack").onclick = () => { close(); if (onBack) onBack(); };
  onSpectrum(handleSpec);
}
