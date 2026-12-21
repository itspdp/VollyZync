/**
 * Single source of truth for pinned Firebase modular SDK CDN URLs.
 */
export const FIREBASE_SDK_VERSION = '11.0.2';
const CDN_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

export const SDK_URLS = Object.freeze({
  app: `${CDN_BASE}/firebase-app.js`,
  auth: `${CDN_BASE}/firebase-auth.js`,
  database: `${CDN_BASE}/firebase-database.js`
});
