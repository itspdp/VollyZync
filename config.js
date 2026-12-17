// ---- EDIT THIS BLOCK ------------------------------------------------------
// Firebase keys live in firebase-config.json (separate file).
export const SITE = {
  sdk: '13.4.0',                        // Firebase JS SDK version (change here to upgrade)
  credit: { text: 'Made by Pranay', btnLabel: 'Contact', btnUrl: 'https://wa.me/+917987942503?text=Hello%20Pranay%2C%20Volleyball%20Score%20Ke%20Bare%20Me', size: 12 }
};
// ---------------------------------------------------------------------------
const B = 'https://www.gstatic.com/firebasejs/' + SITE.sdk + '/';
let C;
// Loads Firebase once. fb(true) also loads Auth (scorer/admin only).
export async function fb(auth) {
  if (!C) {
    const cfg = await (await fetch('firebase-config.json', { cache: 'no-cache' })).json();
    if (JSON.stringify(cfg).includes('YOUR_')) throw Error('Fill in firebase-config.json first');
    const [{ initializeApp }, D] = await Promise.all([import(B + 'firebase-app.js'), import(B + 'firebase-database.js')]);
    const app = initializeApp(cfg);
    C = { ...D, app, db: D.getDatabase(app), off: 0 };
    D.onValue(D.ref(C.db, '.info/serverTimeOffset'), s => { C.off = s.val() || 0; });
  }
  if (auth && !C.auth) { const A = await import(B + 'firebase-auth.js'); Object.assign(C, A, { auth: A.getAuth(C.app) }); }
  return C;
}
export const now = () => Date.now() + (C ? C.off : 0);   // server-corrected clock
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

// ---- Bilingual dictionary (EN / everyday Hindi) ----
const T = {
  en: { live: 'LIVE', paused: 'PAUSED / BREAK', idle: 'NO LIVE MATCH', sp: 'SET POINT', mp: 'MATCH POINT', deuce: 'DEUCE (win by 2)', sw: 'COURT SWITCH AT 8', timeout: 'Timeout', undo: 'Undo', flip: 'Flip Sides', results: 'Previous Matches', table: 'Points Table', fix: 'Next Fixtures', sets: 'Sets', winner: 'Winner', set: 'Set', share: 'Share', resume: 'Resume', signin: 'Sign in with Google', reqTitle: 'Register as Scorer', name: 'Your name', reqBtn: 'Send request', pending: 'Request sent. Waiting for admin approval…', noTour: 'Tournament is not set up yet. The admin must set it up first.', start: 'Start Match', teamA: 'Team A name', teamB: 'Team B name', label: 'Match label (optional)', nsets: 'Total sets', pts: 'Points per set', dec: 'Deciding set points', w2: 'Win by 2', serve: 'First serve', confirmSet: 'Confirm Set Win & Start Next Set', nextSet: 'Start Next Set', finish: 'Finish & Save to Results', edit: 'Edit Match', swServe: 'Switch Serve', setWon: 'Set won!', matchWon: 'Match won!', admin: 'Open Admin' },
  hi: { live: 'लाइव मैच', paused: 'मैच रुका है (ब्रेक)', idle: 'अभी कोई लाइव मैच नहीं', sp: 'सेट पॉइंट', mp: 'मैच पॉइंट', deuce: 'ड्यूस (2 पॉइंट की लीड जरूरी)', sw: '8 पर साइड बदलें', timeout: 'टाइमआउट', undo: 'वापस लें (Undo)', flip: 'साइड बदलें', results: 'आज के पिछले मैच', table: 'अंक तालिका (Points Table)', fix: 'अगले मैच', sets: 'कुल सेट', winner: 'विजेता', set: 'सेट', share: 'शेयर करें', resume: 'फिर शुरू करें', signin: 'Google से लॉगिन करें', reqTitle: 'स्कोरर के लिए रजिस्टर करें', name: 'आपका नाम', reqBtn: 'रिक्वेस्ट भेजें', pending: 'रिक्वेस्ट भेज दी है। एडमिन की मंज़ूरी का इंतज़ार है…', noTour: 'टूर्नामेंट अभी सेट नहीं हुआ है। पहले एडमिन को सेटअप करना होगा।', start: 'मैच शुरू करें', teamA: 'टीम A का नाम', teamB: 'टीम B का नाम', label: 'मैच लेबल (ज़रूरी नहीं)', nsets: 'कुल सेट', pts: 'हर सेट के पॉइंट', dec: 'आखिरी सेट के पॉइंट', w2: '2 पॉइंट की लीड', serve: 'पहली सर्विस', confirmSet: 'सेट पक्का करें और अगला सेट शुरू करें', nextSet: 'अगला सेट शुरू करें', finish: 'मैच खत्म करें और रिज़ल्ट सेव करें', edit: 'मैच सेटिंग बदलें', swServe: 'सर्विस बदलें', setWon: 'सेट जीत लिया!', matchWon: 'मैच जीत लिया!', admin: 'एडमिन खोलें' }
};
let L = localStorage.vbLang || 'en';
export const lang = () => L;
export const t = k => (T[L] && T[L][k]) || T.en[k] || k;
export function langBtn(cb) {   // 1-tap EN | हिंदी toggle, saved in localStorage
  const b = document.createElement('button'); b.className = 'btn sm';
  const show = () => { b.innerHTML = L === 'en' ? '<b>EN</b> | हिंदी' : 'EN | <b>हिंदी</b>'; };
  b.onclick = () => { L = L === 'en' ? 'hi' : 'en'; localStorage.vbLang = L; show(); cb(); };
  show(); return b;
}

// ---- Volleyball rules (everything derived from totalSets + scores, never stored) ----
export const need = m => Math.ceil((m.totalSets || 3) / 2);                       // sets needed to win
export const isDec = m => m.teamA.sets === need(m) - 1 && m.teamB.sets === need(m) - 1;  // deciding set = both one set short
export const target = m => isDec(m) ? m.decidingSetPoints : m.regularSetPoints;
export const won = (a, b, m) => a >= target(m) && (!m.winBy2 || a - b >= 2);
export function info(m) {
  if (m.status !== 'LIVE' && m.status !== 'PAUSED') return {};
  const a = m.teamA.score, b = m.teamB.score, g = target(m);
  const sa = won(a + 1, b, m), sb = won(b + 1, a, m);
  return { sp: sa || sb, mp: (sa && m.teamA.sets + 1 >= need(m)) || (sb && m.teamB.sets + 1 >= need(m)), deuce: !!m.winBy2 && a === b && a >= g - 1, sw: isDec(m) && g === 15 && Math.max(a, b) === 8 };
}

// ---- Footer credit: chip + custom button, font size 10-20px ----
export function footer(size) {
  const c = SITE.credit;
  const f = document.querySelector('footer.cr') || document.body.appendChild(Object.assign(document.createElement('footer'), { className: 'cr' }));
  f.style.fontSize = Math.min(20, Math.max(10, +size || c.size)) + 'px';
  f.innerHTML = '<span class=chip>' + esc(c.text) + '</span>' + (c.btnUrl ? '<a class="chip btnc" target=_blank rel=noopener href="' + esc(c.btnUrl) + '">' + esc(c.btnLabel) + '</a>' : '');
}
