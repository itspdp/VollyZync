/**
 * Firebase Modular SDK wrapper (pinned via sdk-config.js).
 * Google Sign-In, live multi-role & tournament-ownership session, RTDB CRUD, transactions, offline queue.
 */
import { SDK_URLS } from './sdk-config.js';
import { detectInAppBrowser } from './dom.js';

let fbApp = null;
let fbAuth = null;
let fbDb = null;
let modApp = null;
let modAuth = null;
let modDb = null;
let firebaseConfig = null;
let siteConfig = null;

const OFFLINE_QUEUE_KEY = 'vz_offline_queue_v2';
const authListeners = new Set();

export const session = {
  ready: false,
  user: null,
  profile: null,
  isAdmin: false,
  memberships: {}, // { [tid]: { owner?: bool, organiser?: bool, scorer?: bool } }
  deviceId: (() => {
    let id = sessionStorage.getItem('vz_device_id');
    if (!id) {
      id = 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      sessionStorage.setItem('vz_device_id', id);
    }
    return id;
  })()
};

let activeUserUnsubs = [];

function notifySession() {
  for (const fn of authListeners) {
    try { fn(session); } catch (e) { console.error(e); }
  }
}

export function onSessionChange(fn) {
  authListeners.add(fn);
  return () => authListeners.delete(fn);
}

export function getFirebaseConfig() { return firebaseConfig; }
export function getSiteConfig() { return siteConfig; }
export function getDbModule() { return modDb; }
export function getDb() { return fbDb; }

export async function initFirebase(baseUrl = '.') {
  const [fbCfg, stCfg] = await Promise.all([
    fetch(`${baseUrl}/firebase-config.json`, { cache: 'no-cache' }).then((r) => r.json()),
    fetch(`${baseUrl}/site-config.json`, { cache: 'no-cache' }).then((r) => r.json())
  ]);
  firebaseConfig = fbCfg;
  siteConfig = stCfg;

  [modApp, modAuth, modDb] = await Promise.all([
    import(SDK_URLS.app),
    import(SDK_URLS.auth),
    import(SDK_URLS.database)
  ]);

  fbApp = modApp.getApps().length ? modApp.getApps()[0] : modApp.initializeApp(firebaseConfig);
  fbAuth = modAuth.getAuth(fbApp);
  fbDb = modDb.getDatabase(fbApp);


  window.addEventListener('online', () => { flushOfflineQueue(); });

  return new Promise((resolve) => {
    let first = true;
    modAuth.onAuthStateChanged(fbAuth, (user) => {
      for (const u of activeUserUnsubs) u();
      activeUserUnsubs = [];

      session.user = user || null;
      session.profile = null;
      session.isAdmin = false;
      session.memberships = {};

      if (!user) {
        session.ready = true;
        notifySession();
        if (first) { first = false; resolve(session); }
        return;
      }

      const bootstrapUid = siteConfig?.adminBootstrapUid || '';
      const isBootstrapAdmin = Boolean(bootstrapUid && user.uid === bootstrapUid);
      let loadedFlags = { admin: false, profile: false, memb: false };

      const maybeReady = () => {
        if (loadedFlags.admin && loadedFlags.profile && loadedFlags.memb) {
          session.ready = true;
          notifySession();
          if (first) { first = false; resolve(session); }
        }
      };

      const adminRef = modDb.ref(fbDb, `private/admins/${user.uid}`);
      const u1 = modDb.onValue(adminRef, (snap) => {
        session.isAdmin = isBootstrapAdmin || snap.val() === true;
        loadedFlags.admin = true;
        if (session.ready) notifySession();
        maybeReady();
      }, () => {
        session.isAdmin = isBootstrapAdmin;
        loadedFlags.admin = true;
        maybeReady();
      });

      const userRef = modDb.ref(fbDb, `users/${user.uid}`);
      const u2 = modDb.onValue(userRef, (snap) => {
        session.profile = snap.val() || null;
        loadedFlags.profile = true;
        if (session.ready) notifySession();
        maybeReady();
      }, () => {
        loadedFlags.profile = true;
        maybeReady();
      });

      const membRef = modDb.ref(fbDb, `userMemberships/${user.uid}`);
      const u3 = modDb.onValue(membRef, (snap) => {
        session.memberships = snap.val() || {};
        loadedFlags.memb = true;
        if (session.ready) notifySession();
        maybeReady();
      }, () => {
        loadedFlags.memb = true;
        maybeReady();
      });

      activeUserUnsubs = [u1, u2, u3];
    });
  });
}

export function getUserRoles() {
  const isSuspended = session.profile?.status === 'suspended';
  const isApprovedUser = session.profile?.status === 'approved';
  let scorer = false;
  let organiser = false;
  let owner = false;

  if (!isSuspended) {
    for (const m of Object.values(session.memberships || {})) {
      if (m?.owner) { owner = true; organiser = true; scorer = true; }
      if (m?.scorer) scorer = true;
      if (m?.organiser && (isApprovedUser || m?.owner)) organiser = true;
    }
  }
  if (isApprovedUser) {
    if (session.profile?.roles?.scorer) scorer = true;
    if (session.profile?.roles?.organiser) organiser = true;
  }

  return {
    admin: session.isAdmin,
    owner: session.isAdmin || owner,
    scorer: session.isAdmin || scorer,
    organiser: session.isAdmin || organiser,
    approved: session.isAdmin || isApprovedUser || owner || scorer
  };
}

export function getAssignedTournaments(roleType) {
  const list = [];
  for (const [tid, m] of Object.entries(session.memberships || {})) {
    if (!m) continue;
    if (roleType === 'organiser' && (m.organiser || m.owner)) list.push(tid);
    else if (roleType === 'scorer' && (m.scorer || m.owner)) list.push(tid);
    else if (m[roleType]) list.push(tid);
  }
  return list;
}

export async function signInWithGoogle() {
  if (detectInAppBrowser()) {
    const err = new Error('IN_APP_BROWSER');
    err.code = 'IN_APP_BROWSER';
    throw err;
  }
  const provider = new modAuth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await modAuth.signInWithPopup(fbAuth, provider);
    return cred.user;
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/popup-blocked') {
      throw new Error('Sign-in popup was blocked by your browser. Please allow popups for this site and tap Sign in again.');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Sign-in was cancelled. Tap Sign in to try again.');
    }
    throw err;
  }
}

export async function signOutUser() {
  await modAuth.signOut(fbAuth);
}

export async function registerUserProfile({ displayName, requestedRole }) {
  if (!session.user) throw new Error('Not signed in');
  const payload = {
    displayName: String(displayName).trim().slice(0, 40),
    requestedRole: requestedRole === 'organiser' ? 'organiser' : 'scorer',
    status: 'pending',
    email: session.user.email || '',
    createdAt: Date.now()
  };
  await dbSet(`users/${session.user.uid}`, payload);
  return payload;
}

export async function dbGet(path) {
  const snap = await modDb.get(modDb.ref(fbDb, path));
  return snap.exists() ? snap.val() : null;
}

export async function dbSet(path, value) {
  return modDb.set(modDb.ref(fbDb, path), value);
}

export async function dbUpdate(updates) {
  return modDb.update(modDb.ref(fbDb), updates);
}

export async function dbRemove(path) {
  return modDb.remove(modDb.ref(fbDb, path));
}

export function dbWatch(path, onData, onError) {
  const r = modDb.ref(fbDb, path);
  return modDb.onValue(r, (snap) => onData(snap.val()), (err) => {
    if (onError) onError(err);
  });
}

export async function dbTransaction(path, updater) {
  const r = modDb.ref(fbDb, path);
  return modDb.runTransaction(r, updater);
}

export function watchConnection(cb) {
  return dbWatch('.info/connected', (val) => cb(Boolean(val)));
}

export function queueOfflineWrite(path, value) {
  try {
    const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    const filtered = q.filter((item) => item.path !== path);
    filtered.push({ path, value, ts: Date.now() });
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(filtered.slice(-20)));
  } catch { /* ignore */ }
}

export async function flushOfflineQueue() {
  if (!navigator.onLine || !fbDb) return 0;
  let q = [];
  try { q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); } catch { return 0; }
  if (!q.length) return 0;
  const remaining = [];
  let flushed = 0;
  for (const item of q) {
    try {
      await dbSet(item.path, item.value);
      flushed++;
    } catch {
      remaining.push(item);
    }
  }
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  return flushed;
}


export function getOfflineQueueForPath(path) {
  try {
    const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    return q.find((item) => item.path === path) || null;
  } catch {
    return null;
  }
}

export function clearOfflineQueueForPath(path) {
  try {
    const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q.filter((item) => item.path !== path)));
  } catch { /* ignore */ }
}
