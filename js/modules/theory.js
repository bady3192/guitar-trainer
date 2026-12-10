// Розділ «Теорія»: 20 розділів → уроки → текст, вправи в тренажерах і тест (питання по одному, залік від 80%).
// Тексти й тести — у js/data/lessons.js. Вправи відкриваються в наявних вкладках
// («Тренажер нот», «Тренажер ритму», «Акорди», «Тюнер», «Метроном»), тут їх не дублюємо.
import {$} from "../core/dom.js";
import {S, mark, onStateReplaced} from "../core/state.js";
import {goTab} from "../core/tabs.js";
import {chordSvg} from "../core/chordsvg.js";
import {practice} from "./trainer.js";
import {SECTIONS, lessonKey} from "../data/lessons.js";

const html = `<div id="tview"></div>`;
const PASS = 3; // скільки зірок потрібно, щоб вправа зарахувалася в урок
const PASS_SHARE = 0.8; // частка правильних відповідей, щоб тест зарахувався (8 з 10)
const UA = {C: "До", D: "Ре", E: "Мі", F: "Фа", G: "Соль", A: "Ля", B: "Сі"};
const MUS = 'fill="currentColor" font-family="Noto Music,Segoe UI Symbol,serif"';

let tv, view = "list", si = 0, li = 0;

/* ---------- Прогрес ---------- */
const pKey = (s, l, b) => "p" + (s + 1) + "." + (l + 1) + "." + b;
/** Вправи уроку: [{b: номер блоку, x: блок}] — лише ті, що зараховуються (train, scale). */
function drills(s, l) { return SECTIONS[s].lessons[l].body.map((x, b) => ({b, x})).filter(d => d.x.train || d.x.scale); }
function drillStars(s, l, d) { return d.x.scale ? ((S.nex && S.nex["s." + d.x.scale]) || [0, 0])[1] : +S.quiz[pKey(s, l, d.b)] || 0; }
const testDone = (s, l) => !!S.quiz[lessonKey(s, l)];
const drillsDone = (s, l) => drills(s, l).every(d => drillStars(s, l, d) >= PASS);
const lessonDone = (s, l) => testDone(s, l) && drillsDone(s, l);
function sectionDone(s) { const ls = SECTIONS[s].lessons || []; return ls.filter((x, l) => lessonDone(s, l)).length; }
/** Для вкладки «Прогрес»: скільки уроків пройдено з написаних. */
export function theoryCounts() {
  let done = 0, total = 0;
  SECTIONS.forEach((sec, s) => { if (sec.lessons) { total += sec.lessons.length; done += sectionDone(s); } });
  return {done, total};
}

/* ---------- Дрібниці ---------- */
function stars(n) { return "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n); }
function bar(done, total) { return '<span class="tbar"><i style="width:' + Math.round(100 * done / total) + '%"></i></span>'; }
/** Ноти з підписами на нотоносці: list = [[назва, d, підпис]], d = 0 — нижня лінія. */
function staffSvg(list) {
  const n = list.length, dx = n > 1 ? Math.min(40, 190 / (n - 1)) : 0, x0 = n > 1 ? 85 : 180;
  let s = '<svg class="tstaff" viewBox="0 0 300 150" role="img" aria-label="Ноти: ' + list.map(x => UA[x[0]]).join(", ") + '">', i;
  for (i = 0; i < 5; i++) s += '<line x1="8" x2="292" y1="' + (30 + i * 10) + '" y2="' + (30 + i * 10) + '" stroke="currentColor" opacity=".7"/>';
  s += '<text x="12" y="72" font-size="62" ' + MUS + '>𝄞</text>';
  list.forEach((it, k) => {
    const x = x0 + k * dx, d = it[1], y = 70 - d * 5;
    let l;
    for (l = -2; l >= d; l -= 2) s += '<line x1="' + (x - 12) + '" x2="' + (x + 12) + '" y1="' + (70 - l * 5) + '" y2="' + (70 - l * 5) + '" stroke="currentColor" opacity=".7"/>';
    for (l = 10; l <= d; l += 2) s += '<line x1="' + (x - 12) + '" x2="' + (x + 12) + '" y1="' + (70 - l * 5) + '" y2="' + (70 - l * 5) + '" stroke="currentColor" opacity=".7"/>';
    s += '<ellipse cx="' + x + '" cy="' + y + '" rx="7.5" ry="5" fill="var(--acc)" transform="rotate(-18 ' + x + ' ' + y + ')"/>';
    s += '<text x="' + x + '" y="128" font-size="13" font-weight="700" text-anchor="middle" fill="currentColor">' + UA[it[0]] + '</text>';
    if (it[2]) s += '<text x="' + x + '" y="144" font-size="10" text-anchor="middle" fill="var(--mute)">' + it[2] + '</text>';
  });
  return s + '</svg>';
}
const STEP = {C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6};
const steps = t => t.split(" ").map(n => +n.slice(1) * 7 + STEP[n[0]]);

/* ---------- Екрани ---------- */
function show(h) { tv.innerHTML = h; window.scrollTo(0, 0); }

function renderList() {
  view = "list";
  let h = '<p class="sub">20 розділів від перших кроків до соло. Кожен урок — короткий текст, вправа в тренажері й тест.</p>';
  SECTIONS.forEach((sec, s) => {
    const ls = sec.lessons, d = ls ? sectionDone(s) : 0;
    h += '<button class="tsec' + (ls ? "" : " soon") + '"' + (ls ? ' data-s="' + s + '"' : " disabled") + '><span class="tnum">' + (s + 1) + '</span><span class="tbody"><b>' + sec.t + '</b><small>' + sec.topics + '</small>' +
      (ls ? '<span class="tprog">' + bar(d, ls.length) + ' ' + d + '/' + ls.length + (d === ls.length ? " ✓" : "") + '</span>' : '<span class="tsoon">скоро</span>') + '</span></button>';
  });
  show(h);
}

function renderSection(s) {
  view = "section"; si = s;
  const sec = SECTIONS[s];
  let h = '<button class="btn ghost" data-back="list">← Усі розділи</button><div class="card"><div class="tk">Розділ ' + (s + 1) + '</div><h2 class="th2">' + sec.t + '</h2><p class="msg" style="margin:0">' + sec.topics + '</p></div>';
  sec.lessons.forEach((les, l) => {
    const ds = drills(s, l), td = testDone(s, l), dd = ds.filter(d => drillStars(s, l, d) >= PASS).length;
    h += '<button class="lesson" data-l="' + l + '"><span><b>' + (s + 1) + '.' + (l + 1) + '. ' + les.t + '</b></span><small>' +
      (lessonDone(s, l) ? "✓ пройдено" : [ds.length ? "вправи " + dd + "/" + ds.length : "", td ? "тест ✓" : "тест"].filter(Boolean).join(" · ")) + '</small></button>';
  });
  show(h);
}

function block(x, b) {
  if (typeof x === "string") return '<p>' + x + '</p>';
  if (x.h) return '<h3 class="th3">' + x.h + '</h3>';
  if (x.list) return '<ul class="tlist">' + x.list.map(t => '<li>' + t + '</li>').join("") + '</ul>';
  if (x.tip) return '<p class="ttip">' + x.tip + '</p>';
  if (x.chords) return '<div class="tchords">' + x.chords.map(c => '<div class="chord"><b style="font:700 20px Georgia,serif">' + c[0] + '</b>' + chordSvg(c[1], c[2]) + '</div>').join("") + '</div>';
  if (x.staff) return '<figure class="tfig">' + staffSvg(x.staff) + (x.cap ? '<figcaption>' + x.cap + '</figcaption>' : "") + '</figure>';
  if (x.go) return '<p><button class="btn ghost tgo" data-go="' + x.go + '">' + x.t + ' →</button></p>';
  if (x.penta) return '<p><button class="btn ghost" data-p="' + b + '">▶ ' + x.t + '</button></p>';
  if (x.train || x.scale) {
    const st = drillStars(si, li, {b, x});
    return '<div class="tdrill" id="pb' + b + '"><button class="btn" data-p="' + b + '">▶ ' + x.t + '</button><span class="tst" aria-label="' + st + ' з 5 зірок">' + stars(st) + (st >= PASS ? " ✓" : "") + '</span></div>';
  }
  return "";
}

function renderLesson(s, l, focus) {
  view = "lesson"; si = s; li = l;
  const les = SECTIONS[s].lessons[l], ds = drills(s, l);
  let h = '<button class="btn ghost" data-back="section">← Розділ ' + (s + 1) + '</button>' +
    '<div class="card"><div class="tk">Урок ' + (s + 1) + '.' + (l + 1) + '</div><h2 class="th2">' + les.t + '</h2>' + les.body.map(block).join("") + '</div>';
  if (ds.length) h += '<p class="msg">Вправа зараховується в урок від ' + PASS + ' зірок. Після неї натисніть «До уроку».</p>';
  h += '<h3 class="th3">Тест</h3><div class="card" id="tquiz"></div><div id="tdone"></div>';
  show(h);
  qz = null; quizIntro();
  doneNote();
  if (focus != null && $("pb" + focus)) $("pb" + focus).scrollIntoView({block: "center"});
}

/** Підсумок уроку під тестом: що ще лишилося і кнопка далі. */
function doneNote() {
  const s = si, l = li, ls = SECTIONS[s].lessons, el = $("tdone");
  if (!el) return;
  let h = "";
  if (lessonDone(s, l)) h = '<p class="tok">Урок пройдено ✓</p>';
  else if (testDone(s, l)) h = '<p class="msg">Тест здано. Залишилося виконати вправи уроку на ' + PASS + ' зірки.</p>';
  const nx = l + 1 < ls.length ? [s, l + 1] : null;
  if (testDone(s, l)) h += nx ? '<p><button class="btn" data-next="1">Наступний урок →</button></p>' : '<p><button class="btn" data-back="list">До розділів</button></p>';
  el.innerHTML = h;
}

/* ---------- Тест: питання по одному, у випадковому порядку ---------- */
// qz = {order: порядок питань, opts: порядок варіантів для кожного, i: поточне, right: скільки правильно, picked: чи вже відповіли}
let qz = null;
const passMark = n => Math.ceil(n * PASS_SHARE);
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function quizIntro() {
  const n = SECTIONS[si].lessons[li].quiz.length, done = testDone(si, li);
  $("tquiz").innerHTML = '<p style="margin-top:0">' + n + ' питань. Урок зараховується від ' + passMark(n) + ' правильних відповідей.</p>' +
    (done ? '<p class="tok">Тест здано ✓</p>' : "") + '<button class="btn' + (done ? " ghost" : "") + '" data-qstart="1">' + (done ? "Пройти ще раз" : "Почати тест") + '</button>';
}
function quizStart() {
  const qs = SECTIONS[si].lessons[li].quiz;
  qz = {order: shuffle(qs.map((x, i) => i)), opts: qs.map(q => shuffle(q.o.map((x, j) => j))), i: 0, right: 0, picked: false};
  quizShow();
}
function quizShow() {
  const qs = SECTIONS[si].lessons[li].quiz, k = qz.order[qz.i], q = qs[k];
  $("tquiz").innerHTML = '<div class="tqhead"><span>Питання ' + (qz.i + 1) + ' з ' + qs.length + '</span><span>правильно: ' + qz.right + '</span></div>' +
    '<span class="tbar tqbar"><i style="width:' + Math.round(100 * qz.i / qs.length) + '%"></i></span><p><b>' + q.q + '</b></p>' +
    qz.opts[k].map(j => '<button class="opt" data-o="' + j + '">' + q.o[j] + '</button>').join("") + '<p class="msg" id="tfb"></p><div id="tqnext"></div>';
  $("tquiz").scrollIntoView({block: "start", behavior: "smooth"});
}
function answer(j) {
  if (!qz || qz.picked) return;
  const qs = SECTIONS[si].lessons[li].quiz, k = qz.order[qz.i], q = qs[k];
  qz.picked = true;
  tv.querySelectorAll("#tquiz .opt").forEach(b => { if (+b.dataset.o === q.a) b.classList.add("right"); else if (+b.dataset.o === j) b.classList.add("wrong"); });
  if (j === q.a) { qz.right++; $("tfb").textContent = "Правильно!"; } else $("tfb").textContent = "Неправильно. Правильна відповідь виділена зеленим.";
  $("tqnext").innerHTML = '<button class="btn" data-qnext="1">' + (qz.i + 1 < qs.length ? "Далі →" : "Результат") + '</button>';
  $("tqnext").scrollIntoView({block: "nearest", behavior: "smooth"});
}
function quizNext() {
  const n = SECTIONS[si].lessons[li].quiz.length;
  qz.i++; qz.picked = false;
  if (qz.i < n) { quizShow(); return; }
  const ok = qz.right >= passMark(n);
  if (ok && !testDone(si, li)) { S.quiz[lessonKey(si, li)] = 1; mark(); }
  $("tquiz").innerHTML = '<p class="tqres"><b>' + qz.right + ' з ' + n + '</b></p>' +
    (ok ? '<p class="tok">Тест здано ✓</p>' : '<p class="msg">Потрібно ' + passMark(n) + '. Перечитайте урок і спробуйте ще раз.</p>') +
    '<button class="btn ghost" data-qstart="1">Пройти ще раз</button>';
  qz = null; doneNote();
}

function startDrill(b) {
  const x = SECTIONS[si].lessons[li].body[b], s = si, l = li;
  const back = () => { goTab("theory"); renderLesson(s, l, b); };
  goTab("notes");
  practice(x.penta ? {title: x.t, penta: x.penta, back} : x.scale ? {title: x.t, scale: x.scale, back} : {title: x.t, notes: steps(x.train), key: pKey(s, l, b), back});
}

function go(where) {
  if (where === "rhythm") { goTab("notes"); $("tswR").click(); }
  else goTab(where);
}

function init() {
  tv = $("tview");
  tv.onclick = ev => {
    const b = ev.target.closest("button"); if (!b || b.disabled) return;
    if (b.dataset.s) renderSection(+b.dataset.s);
    else if (b.dataset.l) renderLesson(si, +b.dataset.l);
    else if (b.dataset.back === "list") renderList();
    else if (b.dataset.back === "section") renderSection(si);
    else if (b.dataset.next) renderLesson(si, li + 1);
    else if (b.dataset.go) go(b.dataset.go);
    else if (b.dataset.p) startDrill(+b.dataset.p);
    else if (b.dataset.qstart) quizStart();
    else if (b.dataset.qnext) quizNext();
    else if (b.dataset.o) answer(+b.dataset.o);
  };
  renderList();
  // прогрес оновився з хмари: перемалювати списки (урок не чіпаємо, щоб не скинути відповіді)
  onStateReplaced(() => { if (view === "list") renderList(); else if (view === "section") renderSection(si); else doneNote(); });
}

export default {id: "theory", title: "Теорія", html, init};
