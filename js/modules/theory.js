// Розділ «Теорія»: уроки з тестами. Тексти уроків — у js/data/lessons.js.
import {$} from "../core/dom.js";
import {S, mark, onStateReplaced} from "../core/state.js";
import {LESSONS} from "../data/lessons.js";

const html = `
<div id="tlist"></div>
<div id="tview" style="display:none"></div>`;

let tl, tv;

function renderList() {
  tl.innerHTML = "";
  LESSONS.forEach((l, i) => {
    const b = document.createElement("button");
    b.className = "lesson";
    b.innerHTML = "<span><b>" + (i + 1) + ". " + l[0] + "</b></span><small>" + (S.quiz[i] ? "✓ пройдено" : "відкрити") + "</small>";
    b.onclick = () => openLesson(i);
    tl.appendChild(b);
  });
  tv.style.display = "none"; tl.style.display = "block";
}

function openLesson(i) {
  const l = LESSONS[i], q = l[2];
  tl.style.display = "none"; tv.style.display = "block";
  tv.innerHTML = '<button class="btn ghost" id="back">← Назад</button><div class="card"><h2 style="font:700 21px Georgia,serif;margin:0 0 8px">' + l[0] + '</h2><p>' + l[1] + '</p></div><div class="card"><b>' + q.q + '</b><div id="opts"></div><p class="msg" id="fb"></p></div>';
  $("back").onclick = renderList;
  const oc = $("opts");
  q.o.forEach((t, j) => {
    const b = document.createElement("button");
    b.className = "opt"; b.textContent = t;
    b.onclick = () => {
      if (j === q.a) { b.classList.add("right"); $("fb").textContent = "Правильно!"; S.quiz[i] = 1; mark(); }
      else { b.classList.add("wrong"); $("fb").textContent = "Ще раз: перечитайте урок вище."; }
    };
    oc.appendChild(b);
  });
}

function init() {
  tl = $("tlist"); tv = $("tview");
  renderList();
  onStateReplaced(renderList);
}

export default {id: "theory", title: "Теорія", html, init};
