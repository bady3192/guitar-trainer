// Розділ «Прогрес»: статистика, кнопка входу (її обслуговує sync/firebase-sync.js) і скидання.
import {$} from "../core/dom.js";
import {S, resetState, onStateReplaced} from "../core/state.js";
import {CHORDS} from "../data/chords.js";
import {LESSONS} from "../data/lessons.js";

const html = `
<div class="card" id="pstats"></div>
<div class="card"><p id="acc" class="msg" style="margin-top:0">Прогрес зберігається лише на цьому пристрої</p><button class="btn" id="login">Увійти через Google</button></div>
<p><button class="btn ghost" id="reset">Скинути прогрес</button></p>`;

function stat(name, value) { return '<div class="stat"><span>' + name + '</span><b>' + value + '</b></div>'; }
function barRow(name, done, total) {
  return stat(name, done + " / " + total) + '<div class="bar"><i style="width:' + (done / total * 100) + '%"></i></div>';
}

function render() {
  const c = Object.keys(S.chords).filter(k => S.chords[k]).length, q = Object.keys(S.quiz).length, d = Object.keys(S.days).length;
  let streak = 0; const dt = new Date();
  while (S.days[dt.toISOString().slice(0, 10)]) { streak++; dt.setDate(dt.getDate() - 1); }
  $("pstats").innerHTML = stat("Нот зіграно", S.notes || 0) + stat("Днів занять", d) + stat("Поспіль зараз", streak)
    + barRow("Акорди вивчено", c, CHORDS.length) + barRow("Уроки теорії", q, LESSONS.length);
}

function init() {
  $("reset").onclick = resetState;
  onStateReplaced(render);
}

export default {id: "prog", title: "Прогрес", html, init, onShow: render};
