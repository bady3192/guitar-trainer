// Точка входу. Щоб прибрати чи переставити розділ, змініть список MODULES.
import {$} from "./core/dom.js";
import {initTabs} from "./core/tabs.js";
import {initWakeLock} from "./core/wakelock.js";
import tuner from "./modules/tuner.js";
import metronome from "./modules/metronome.js";
import chords from "./modules/chords.js";
import trainer from "./modules/trainer.js";
import theory from "./modules/theory.js";
import progress from "./modules/progress.js";

// Кожен модуль: {id, title, html, init(), onShow?(), onHide?()}
const MODULES = [tuner, metronome, chords, trainer, theory, progress];

const app = $("app");
MODULES.forEach((m, i) => {
  const s = document.createElement("section");
  s.id = m.id;
  if (i === 0) s.className = "on";
  s.innerHTML = m.html;
  app.appendChild(s);
});
initTabs(MODULES);
MODULES.forEach(m => m.init && m.init());
if (MODULES[0].onShow) MODULES[0].onShow(); // перша вкладка відкрита одразу
initWakeLock(); // екран не гасне, поки застосунок відкритий

// Хмарна синхронізація вантажиться окремо: якщо Firebase недоступний
// (немає інтернету), решта застосунку все одно працює.
import("./sync/firebase-sync.js").catch(e => console.warn("Синхронізація недоступна:", e));
