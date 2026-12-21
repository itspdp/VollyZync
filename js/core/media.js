/**
 * VollyZync v2 — Spark-Free Temporary Media Engine (Zero Firebase Storage)
 *
 * - Regular images (banners, prizes, team logos): compressed client-side to < 500 KB (480 KB target)
 *   and stored in isolated /pub/{tid}/media/{id} with automatic 24-hour expiry.
 * - Tournament Posters: accepts files up to 5 MB with 10-day expiry. Automatically optimizes
 *   resolution to WebP/JPEG (keeping crisp poster sharpness while staying Spark-bandwidth friendly).
 * - Expired images are hidden immediately on public views and purged automatically from RTDB
 *   when Admin or Organiser opens the tournament.
 */
import { randomId, safeUrl } from './dom.js';
import { dbSet, dbGet, dbUpdate } from './firebase.js';
import { fetchColdNode, invalidateColdCache } from './transport.js';

export const MEDIA_POLICIES = Object.freeze({
  standard: {
    kind: 'promo',
    maxInputBytes: 8 * 1024 * 1024,
    maxCompressedBytes: 480 * 1024, // < 500 KB strictly enforced
    maxWidth: 1280,
    maxHeight: 720,
    ttlMs: 24 * 60 * 60 * 1000      // 1 day (24 hours)
  },
  poster: {
    kind: 'poster',
    maxInputBytes: 5 * 1024 * 1024, // Up to 5 MB upload allowed
    maxCompressedBytes: 1200 * 1024, // Crisp high-res poster, Spark-safe RTDB footprint
    maxWidth: 1600,
    maxHeight: 1600,
    ttlMs: 10 * 24 * 60 * 60 * 1000 // 10 days expiry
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

/**
 * Compress an image File to WebP (or JPEG fallback) under target maxCompressedBytes.
 */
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
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  const scale = Math.min(1, policy.maxWidth / w, policy.maxHeight / h);
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let mime = 'image/webp';
  let dataUrl = '';

  // Iteratively step down quality (and dimensions if needed) until under maxCompressedBytes
  for (let pass = 0; pass < 6; pass++) {
    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    for (const q of [0.86, 0.76, 0.66, 0.54, 0.42]) {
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
    w = Math.max(320, Math.round(w * 0.78));
    h = Math.max(240, Math.round(h * 0.78));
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

/**
 * Compress and upload a temporary image to /pub/{tid}/media/{mediaId}.
 * Returns a reference string `media:<mediaId>` to store in promo/meta/teams.
 */
export async function uploadTempMedia(tid, file, policyKey = 'standard') {
  const compressed = await compressImageFile(file, policyKey);
  const mediaId = randomId(policyKey === 'poster' ? 'pst' : 'img');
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
    mediaId,
    dataUrl: compressed.dataUrl,
    sizeBytes: compressed.sizeBytes,
    expiresAt: compressed.expiresAt
  };
}

/**
 * Resolve either a standard `https://` URL OR a `media:<id>` temporary reference.
 * Automatically returns '' if the media entry has expired (expiresAt <= Date.now()).
 */
export async function resolveImageRef(tid, refStr, { baseDbUrl = null } = {}) {
  const raw = String(refStr || '').trim();
  if (!raw) return '';
  if (raw.startsWith('media:')) {
    const mediaId = raw.slice(6);
    if (!tid || !mediaId) return '';
    try {
      const rec = await fetchColdNode(`pub/${tid}/media/${mediaId}`, { ttlMs: 300000, baseDbUrl });
      if (!rec || !rec.dataUrl) return '';
      if (Number(rec.expiresAt || 0) <= Date.now()) return ''; // Auto-expired!
      return rec.dataUrl;
    } catch {
      return '';
    }
  }
  return safeUrl(raw);
}

/**
 * Auto-delete expired temporary images from /pub/{tid}/media (called by Admin/Organiser sessions).
 */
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
        if (!includePosters && rec?.kind === 'poster') continue;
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
