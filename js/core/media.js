/**
 * VollyZync v2.1 — Spark-Free Temporary Media Engine (Zero Firebase Storage)
 *
 * - Promo images (banners, prizes, logos): compressed < 500 KB (480 KB target), 24-hour auto-expiry.
 * - Tournament Posters: accepts up to 5 MB upload with 10-day auto-expiry, generates BOTH a crisp
 *   full poster (<= 950 KB) AND a tiny < 35 KB Homepage card thumbnail so 700 viewers never burn
 *   Spark's 10 GB/month download cap.
 * - Browser Cache API ('vz-media-v2') caches resolved media blobs locally so returning viewers
 *   download each poster/banner only once.
 */
import { randomId, safeUrl } from './dom.js';
import { dbSet, dbGet, dbUpdate } from './firebase.js';
import { fetchColdNode, invalidateColdCache } from './transport.js';

const MEDIA_CACHE_NAME = 'vz-media-v2';

export const MEDIA_POLICIES = Object.freeze({
  standard: {
    kind: 'promo',
    maxInputBytes: 8 * 1024 * 1024,
    maxCompressedBytes: 480 * 1024,
    maxWidth: 1280,
    maxHeight: 720,
    ttlMs: 24 * 60 * 60 * 1000
  },
  poster: {
    kind: 'poster',
    maxInputBytes: 5 * 1024 * 1024,
    maxCompressedBytes: 950 * 1024,
    maxWidth: 1440,
    maxHeight: 1440,
    ttlMs: 10 * 24 * 60 * 60 * 1000
  },
  thumb: {
    kind: 'thumb',
    maxInputBytes: 5 * 1024 * 1024,
    maxCompressedBytes: 35 * 1024,
    maxWidth: 480,
    maxHeight: 270,
    ttlMs: 10 * 24 * 60 * 60 * 1000
  }
});

function estimateBase64Bytes(dataUrl) {
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return dataUrl.length;
  return Math.ceil((dataUrl.length - idx - 1) * 0.75);
}

function loadFileToImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Invalid or unsupported image format.'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

async function compressLoadedImage(img, policy) {
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  const scale = Math.min(1, policy.maxWidth / w, policy.maxHeight / h);
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let mime = 'image/webp';
  let dataUrl = '';

  for (let pass = 0; pass < 6; pass++) {
    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    for (const q of [0.85, 0.74, 0.62, 0.50, 0.38]) {
      dataUrl = canvas.toDataURL(mime, q);
      if (!dataUrl.startsWith('data:image/webp')) {
        mime = 'image/jpeg';
        dataUrl = canvas.toDataURL(mime, q);
      }
      if (estimateBase64Bytes(dataUrl) <= policy.maxCompressedBytes) {
        return {
          dataUrl,
          sizeBytes: estimateBase64Bytes(dataUrl),
          width: w,
          height: h,
          kind: policy.kind,
          expiresAt: Date.now() + policy.ttlMs
        };
      }
    }
    w = Math.max(240, Math.round(w * 0.78));
    h = Math.max(160, Math.round(h * 0.78));
  }

  if (estimateBase64Bytes(dataUrl) > policy.maxCompressedBytes) {
    throw new Error('Could not compress image under the size limit. Try a smaller photo.');
  }
  return {
    dataUrl,
    sizeBytes: estimateBase64Bytes(dataUrl),
    width: w,
    height: h,
    kind: policy.kind,
    expiresAt: Date.now() + policy.ttlMs
  };
}

export async function compressImageFile(file, policyKey = 'standard') {
  const policy = MEDIA_POLICIES[policyKey] || MEDIA_POLICIES.standard;
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (JPG, PNG, WebP).');
  }
  if (file.size > policy.maxInputBytes) {
    const mb = (policy.maxInputBytes / (1024 * 1024)).toFixed(0);
    throw new Error(`Image file is too large. Maximum allowed upload size is ${mb} MB.`);
  }
  const img = await loadFileToImage(file);
  return compressLoadedImage(img, policy);
}

/**
 * Compress a Tournament Poster (up to 5 MB, 10-day TTL) into both full poster + <35KB homepage thumbnail.
 */
export async function compressPosterBundle(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Please select a valid image file.');
  if (file.size > MEDIA_POLICIES.poster.maxInputBytes) throw new Error('Poster file must be 5 MB or smaller.');
  const img = await loadFileToImage(file);
  const [poster, thumb] = await Promise.all([
    compressLoadedImage(img, MEDIA_POLICIES.poster),
    compressLoadedImage(img, MEDIA_POLICIES.thumb)
  ]);
  return { poster, thumb };
}

export async function uploadTempMedia(tid, file, policyKey = 'standard') {
  if (policyKey === 'poster') {
    const { poster, thumb } = await compressPosterBundle(file);
    const posterId = randomId('pst');
    const thumbId = randomId('thb');
    const now = Date.now();
    await dbUpdate({
      [`pub/${tid}/media/${posterId}`]: { dataUrl: poster.dataUrl, kind: 'poster', sizeBytes: poster.sizeBytes, expiresAt: poster.expiresAt, createdAt: now },
      [`pub/${tid}/media/${thumbId}`]: { dataUrl: thumb.dataUrl, kind: 'thumb', sizeBytes: thumb.sizeBytes, expiresAt: thumb.expiresAt, createdAt: now }
    });
    invalidateColdCache(`pub/${tid}/media`);
    return {
      ref: `media:${posterId}`,
      thumbRef: `media:${thumbId}`,
      dataUrl: poster.dataUrl,
      sizeBytes: poster.sizeBytes,
      expiresAt: poster.expiresAt
    };
  }

  const compressed = await compressImageFile(file, policyKey);
  const mediaId = randomId('img');
  await dbSet(`pub/${tid}/media/${mediaId}`, {
    dataUrl: compressed.dataUrl,
    kind: compressed.kind,
    sizeBytes: compressed.sizeBytes,
    expiresAt: compressed.expiresAt,
    createdAt: Date.now()
  });
  invalidateColdCache(`pub/${tid}/media`);
  return {
    ref: `media:${mediaId}`,
    thumbRef: '',
    dataUrl: compressed.dataUrl,
    sizeBytes: compressed.sizeBytes,
    expiresAt: compressed.expiresAt
  };
}

async function readBrowserMediaCache(cacheKey) {
  if (!('caches' in window)) return null;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const res = await cache.match(cacheKey);
    if (!res) return null;
    const obj = await res.json();
    if (Number(obj.expiresAt || 0) <= Date.now()) {
      await cache.delete(cacheKey);
      return null;
    }
    return obj.dataUrl || '';
  } catch {
    return null;
  }
}

async function writeBrowserMediaCache(cacheKey, dataUrl, expiresAt) {
  if (!('caches' in window) || !dataUrl) return;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    await cache.put(cacheKey, new Response(JSON.stringify({ dataUrl, expiresAt }), {
      headers: { 'Content-Type': 'application/json' }
    }));
  } catch { /* ignore */ }
}

export async function resolveImageRef(tid, refStr, { baseDbUrl = null } = {}) {
  const raw = String(refStr || '').trim();
  if (!raw) return '';
  if (raw.startsWith('media:')) {
    const mediaId = raw.slice(6);
    if (!tid || !mediaId) return '';
    const cacheKey = `https://vz-media.local/${tid}/${mediaId}`;
    const cached = await readBrowserMediaCache(cacheKey);
    if (cached) return cached;
    try {
      const rec = await fetchColdNode(`pub/${tid}/media/${mediaId}`, { ttlMs: 300000, baseDbUrl });
      if (!rec || !rec.dataUrl) return '';
      if (Number(rec.expiresAt || 0) <= Date.now()) return '';
      writeBrowserMediaCache(cacheKey, rec.dataUrl, rec.expiresAt);
      return rec.dataUrl;
    } catch {
      return '';
    }
  }
  return safeUrl(raw);
}

export async function purgeExpiredMedia(tid, { includePosters = false } = {}) {
  if (!tid) return 0;
  try {
    const all = await dbGet(`pub/${tid}/media`);
    if (!all || typeof all !== 'object') return 0;
    const now = Date.now();
    const updates = {};
    let count = 0;
    for (const [id, rec] of Object.entries(all)) {
      if (!rec || Number(rec.expiresAt || 0) <= now) {
        if (!includePosters && (rec?.kind === 'poster' || rec?.kind === 'thumb')) continue;
        updates[`pub/${tid}/media/${id}`] = null;
        count += 1;
      }
    }
    if (count > 0) {
      await dbUpdate(updates);
      invalidateColdCache(`pub/${tid}/media`);
    }
    return count;
  } catch {
    return 0;
  }
}
