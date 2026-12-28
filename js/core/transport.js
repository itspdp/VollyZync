/**
 * VollyZync v2 — Spark-Safe Hybrid Scale Transport (200-700 Viewers)
 * - Scorers, Organisers, Admin & OBS Overlays use dedicated Realtime WebSocket connections.
 * - Public pages & Blogger embeds use Adaptive REST ETag Polling (5s live / 15s paused / 60s idle / 0 hidden)
 *   so Firebase Spark's 100-connection limit is NEVER exhausted by viewers.
 */
import { dbWatch, getFirebaseConfig } from './firebase.js';

const COLD_CACHE_PREFIX = 'vz_cold_v2_';
const memCache = new Map();
let etagSupported = null;

function restUrl(path, baseDbUrl) {
  const base = (baseDbUrl || getFirebaseConfig()?.databaseURL || '').replace(/\/+$/, '');
  const clean = String(path || '').replace(/^\/+/, '');
  return `${base}/${clean}.json`;
}

export async function fetchRestNode(path, { etag = null, baseDbUrl = null } = {}) {
  const url = restUrl(path, baseDbUrl);
  const tryEtag = etagSupported !== false;

  let etagFailed = false;
  if (tryEtag) {
    try {
      const headers = { 'X-Firebase-ETag': 'true' };
      if (etag) headers['If-None-Match'] = etag;
      const res = await fetch(url, { method: 'GET', headers, mode: 'cors' });
      etagSupported = true;
      if (res.status === 304) return { notModified: true, etag, data: undefined };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const nextEtag = res.headers.get('ETag') || null;
      const data = await res.json();
      return { notModified: false, etag: nextEtag, data };
    } catch {
      if (!navigator.onLine) throw new Error('Offline');
      etagFailed = true;
    }
  }

  const res = await fetch(url, { method: 'GET', mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // Only mark ETag unsupported if plain GET succeeded while online (proving CORS/header block, not offline blip)
  if (etagFailed) etagSupported = false;
  const data = await res.json();
  return { notModified: false, etag: null, data };
}

export async function fetchColdNode(path, { ttlMs = 120000, force = false, coldVer = null, baseDbUrl = null } = {}) {
  const key = `${COLD_CACHE_PREFIX}${path}`;
  const now = Date.now();

  if (!force) {
    const m = memCache.get(key);
    if (m && (now - m.ts < ttlMs) && (coldVer === null || m.coldVer === coldVer)) return m.data;
    try {
      const stored = JSON.parse(localStorage.getItem(key) || 'null');
      if (stored && (now - stored.ts < ttlMs) && (coldVer === null || stored.coldVer === coldVer)) {
        memCache.set(key, stored);
        return stored.data;
      }
    } catch { /* ignore */ }
  }

  const prevEtag = memCache.get(key)?.etag || null;
  const res = await fetchRestNode(path, { etag: force ? null : prevEtag, baseDbUrl });
  if (res.notModified && memCache.has(key)) {
    const cur = memCache.get(key);
    cur.ts = now;
    cur.coldVer = coldVer;
    return cur.data;
  }

  const entry = { ts: now, coldVer, etag: res.etag, data: res.data };
  memCache.set(key, entry);
  // Skip writing giant media base64 payloads to localStorage (keep in memory only)
  if (!path.includes('/media/')) {
    try { localStorage.setItem(key, JSON.stringify(entry)); } catch { /* quota */ }
  }
  return res.data;
}

export function invalidateColdCache(pathPrefix = '') {
  const target = `${COLD_CACHE_PREFIX}${pathPrefix}`;
  for (const k of Array.from(memCache.keys())) {
    if (k.startsWith(target)) memCache.delete(k);
  }
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(target)) localStorage.removeItem(k);
    }
  } catch { /* ignore */ }
}

export function subscribeLiveNode(path, {
  mode = 'spark-hybrid',
  onData,
  onError,
  pollLiveMs = 5000,
  pollPausedMs = 15000,
  pollIdleMs = 60000,
  baseDbUrl = null
}) {
  let stopped = false;
  let timer = null;
  let rtUnsub = null;
  let lastEtag = null;
  let lastData = undefined;

  const computeDelay = (data) => {
    const st = data?.st || (data && typeof data === 'object'
      ? (Object.values(data).some((c) => c?.st === 'live' || c?.st === 'pendingSet')
        ? 'live'
        : Object.values(data).some((c) => c?.st === 'paused') ? 'paused' : 'idle')
      : 'idle');
    const base = (st === 'live' || st === 'pendingSet') ? pollLiveMs : (st === 'paused' ? pollPausedMs : pollIdleMs);
    return Math.max(2000, Math.round(base * (0.85 + Math.random() * 0.30)));
  };

  const schedulePoll = (delay) => {
    if (stopped || document.visibilityState === 'hidden') return;
    clearTimeout(timer);
    timer = setTimeout(runPoll, delay);
  };

  const runPoll = async () => {
    if (stopped || document.visibilityState === 'hidden') return;
    try {
      const res = await fetchRestNode(path, { etag: lastEtag, baseDbUrl });
      if (stopped) return;
      if (!res.notModified) {
        lastEtag = res.etag;
        lastData = res.data;
        onData(res.data, { transport: 'polling', delayLabel: true });
      }
      schedulePoll(computeDelay(lastData));
    } catch (err) {
      if (onError) onError(err);
      schedulePoll(Math.min(pollIdleMs, pollPausedMs));
    }
  };

  const onVisChange = () => {
    if (stopped) return;
    if (document.visibilityState === 'visible' && !rtUnsub) runPoll();
    else if (document.visibilityState === 'hidden') clearTimeout(timer);
  };
  document.addEventListener('visibilitychange', onVisChange);

  const startPolling = () => {
    if (rtUnsub) { rtUnsub(); rtUnsub = null; }
    runPoll();
  };

  const startRealtime = () => {
    let fallbackTimer = null;
    if (mode === 'realtime-first') {
      fallbackTimer = setTimeout(() => {
        if (!stopped && lastData === undefined) startPolling();
      }, 4000);
    }
    rtUnsub = dbWatch(path, (val) => {
      clearTimeout(fallbackTimer);
      lastData = val;
      onData(val, { transport: 'realtime', delayLabel: false });
    }, (err) => {
      clearTimeout(fallbackTimer);
      if (mode === 'realtime-first') startPolling();
      else if (onError) onError(err);
    });
  };

  if (mode === 'realtime-only' || mode === 'realtime-first') startRealtime();
  else startPolling();

  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisChange);
    if (rtUnsub) rtUnsub();
  };
}
