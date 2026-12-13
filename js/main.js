// Точка входу. Щоб прибрати чи переставити розділ, змініть список MODULES.
import {$} from "./core/dom.js";
import {initTabs} from "./core/tabs.js";
import {initWakeLock} from "./core/wakelock.js";
import {initPWA} from "./core/pwa.js";
import {initBack} from "./core/back.js";
import tuner from "./modules/tuner.js";
import metronome from "./modules/metronome.js";
import chords from "./modules/chords.js";
import trainer from "./modules/trainer.js";
import theory from "./modules/theory.js";
import progress from "./modules/progress.js";
import circle from "./modules/circle.js";
import analyzer from "./modules/analyzer.js";

// Кожен модуль: {id, title, html, init(), onShow?(), onHide?(), back?()}
// back() — крок «Назад» усередині вкладки; повертає true, якщо щось зробив.
const MODULES = [tuner, metronome, chords, circle, analyzer, trainer, theory, progress];
// Вкладка, яка відкривається при запуску
const START = metronome;

const app = $("app");
MODULES.forEach((m, i) => {
  const s = document.createElement("section");
  s.id = m.id;
  if (m === START) s.className = "on";
  s.innerHTML = m.html;
  app.appendChild(s);
});
initTabs(MODULES, START.id);
MODULES.forEach(m => m.init && m.init());
if (START.onShow) START.onShow(); // стартова вкладка відкрита одразу
initWakeLock(); // екран не гасне, поки застосунок відкритий
initPWA(); // офлайн-режим, встановлення на екран, кнопка «Оновити»
initBack(); // кнопка «Назад» повертає до попереднього екрана, на стартовому — двічі, щоб вийти

// Хмарна синхронізація вантажиться окремо: якщо Firebase недоступний
// (немає інтернету), решта застосунку все одно працює.
import("./sync/firebase-sync.js").catch(e => console.warn("Синхронізація недоступна:", e));
