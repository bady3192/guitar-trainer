// Хмарна синхронізація прогресу через Google-вхід і Firestore (users/{uid}).
// Таблиця лідерів: публічна колекція leaderboard/{uid} = {nick, score, stars, acc, t} —
// лише нікнейм і очки (без e-mail чи імені акаунта); пишеться, коли є вхід і нікнейм.
// Використовує кнопку #login, текст #acc, таблицю #lb і кнопку #lbrefresh з розділу «Прогрес».
import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {getFirestore, doc, getDoc, setDoc, deleteDoc, onSnapshot, collection, query, orderBy, limit, getDocs, serverTimestamp} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {S, setPushHandler, mergeIn, applyRemote} from "../core/state.js";
import {rating} from "../core/stats.js";

const app = initializeApp({apiKey:"AIzaSyCyI85RIQHjfkYoZ0HJzXQE2BdPQUButrk",authDomain:"guitar-trainer-base.firebaseapp.com",projectId:"guitar-trainer-base",storageBucket:"guitar-trainer-base.firebasestorage.app",messagingSenderId:"953774148672",appId:"1:953774148672:web:e34fd4465cc65a3b19e3a5"});
const auth = getAuth(app), db = getFirestore(app), el = id => document.getElementById(id);
let ref = null, unsub = null, timer = null, lbLast = null;
const LB_SIZE = 100;

function ui(u, t) {
  el("acc").textContent = t || (u ? "Синхронізація увімкнена: " + (u.email || u.displayName || "акаунт") : "Прогрес зберігається лише на цьому пристрої");
  el("login").textContent = u ? "Вийти" : "Увійти через Google";
}

el("login").onclick = async () => {
  if (auth.currentUser) { await signOut(auth); return; }
  try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { ui(null, "Не вдалося увійти (" + (e.code || "помилка") + ")"); }
};

// Кожне save() у core/state.js викликає це (із затримкою 600 мс).
setPushHandler(s => {
  if (!ref) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    setDoc(ref, JSON.parse(JSON.stringify(s))).catch(() => ui(auth.currentUser, "Не вдалося зберегти в хмару"));
    pushBoard();
  }, 600);
});

/** Мій рядок у таблиці лідерів: оновити, якщо щось змінилося; прибрати, якщо нікнейм стерли. */
function pushBoard() {
  const u = auth.currentUser; if (!u) return;
  const r = rating(), row = S.nick ? {nick: S.nick, score: r.score, stars: r.stars, acc: r.acc} : null, key = JSON.stringify(row);
  if (key === lbLast) return;
  const lref = doc(db, "leaderboard", u.uid);
  (row ? setDoc(lref, Object.assign({t: serverTimestamp()}, row)) : deleteDoc(lref))
    .then(() => { lbLast = key; loadBoard(); })
    .catch(e => { el("lb").innerHTML = '<p class="msg">Не вдалося записати в таблицю лідерів (' + (e.code || "помилка") + '). Перевірте правила Firestore.</p>'; });
}

/** Топ-100 за очками. Свій рядок підсвічено. */
async function loadBoard() {
  const box = el("lb");
  try {
    const snap = await getDocs(query(collection(db, "leaderboard"), orderBy("score", "desc"), limit(LB_SIZE)));
    if (snap.empty) { box.innerHTML = '<p class="msg">Поки що тут нікого немає. Задайте нікнейм і увійдіть, щоб бути першим.</p>'; return; }
    const me = auth.currentUser && auth.currentUser.uid, t = document.createElement("table");
    t.innerHTML = '<thead><tr><th>#</th><th>Нікнейм</th><th>Очки</th><th>★</th><th>Точн.</th></tr></thead>';
    const tb = document.createElement("tbody"); let i = 0;
    snap.forEach(d => {
      const x = d.data(), tr = document.createElement("tr");
      [++i, x.nick, x.score, x.stars, x.acc + "%"].forEach(v => { const td = document.createElement("td"); td.textContent = v; tr.appendChild(td); });
      if (d.id === me) tr.className = "me";
      tb.appendChild(tr);
    });
    t.appendChild(tb); box.innerHTML = ""; box.appendChild(t);
  } catch (e) { box.innerHTML = '<p class="msg">Таблиця лідерів недоступна (' + (e.code || "помилка") + '). Перевірте правила Firestore.</p>'; }
}
el("lbrefresh").onclick = loadBoard;
loadBoard();

onAuthStateChanged(auth, async u => {
  if (unsub) { unsub(); unsub = null; }
  ref = null; lbLast = null; ui(u);
  if (!u) { loadBoard(); return; }
  ref = doc(db, "users", u.uid);
  try { const snap = await getDoc(ref); mergeIn(snap.exists() ? snap.data() : null); }
  catch (e) { ui(u, "Немає доступу до бази. Перевірте правила Firestore."); return; }
  pushBoard();
  unsub = onSnapshot(ref, sn => { const d = sn.data(); if (d && !sn.metadata.hasPendingWrites) applyRemote(d); });
});
