// Хмарна синхронізація прогресу через Google-вхід і Firestore (users/{uid}).
// Використовує кнопку #login і текст #acc з розділу «Прогрес».
import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {getFirestore, doc, getDoc, setDoc, onSnapshot} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {setPushHandler, mergeIn, applyRemote} from "../core/state.js";

const app = initializeApp({apiKey:"AIzaSyCyI85RIQHjfkYoZ0HJzXQE2BdPQUButrk",authDomain:"guitar-trainer-base.firebaseapp.com",projectId:"guitar-trainer-base",storageBucket:"guitar-trainer-base.firebasestorage.app",messagingSenderId:"953774148672",appId:"1:953774148672:web:e34fd4465cc65a3b19e3a5"});
const auth = getAuth(app), db = getFirestore(app), el = id => document.getElementById(id);
let ref = null, unsub = null, timer = null;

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
  timer = setTimeout(() => setDoc(ref, JSON.parse(JSON.stringify(s))).catch(() => ui(auth.currentUser, "Не вдалося зберегти в хмару")), 600);
});

onAuthStateChanged(auth, async u => {
  if (unsub) { unsub(); unsub = null; }
  ref = null; ui(u);
  if (!u) return;
  ref = doc(db, "users", u.uid);
  try { const snap = await getDoc(ref); mergeIn(snap.exists() ? snap.data() : null); }
  catch (e) { ui(u, "Немає доступу до бази. Перевірте правила Firestore."); return; }
  unsub = onSnapshot(ref, sn => { const d = sn.data(); if (d && !sn.metadata.hasPendingWrites) applyRemote(d); });
});
