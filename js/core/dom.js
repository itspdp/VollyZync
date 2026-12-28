/**
 * Central DOM utilities: strict HTML escaping, https:/mailto:/tel:/media: URL validation,
 * WCAG dynamic contrast text color, Material 3 vector icons, and WhatsApp/Phone helpers.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeUrl(raw, { allowMailto = false, allowTel = false } = {}) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // Allow bare email or mailto: when allowMailto is enabled
  if (allowMailto && /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(s)) return s;
  if (allowTel && /^tel:[+0-9\s()-]{6,20}$/i.test(s)) return s.replace(/\s+/g, '');
  try {
    const u = new URL(s);
    if (u.protocol === 'https:') return u.href;
    if (allowMailto && u.protocol === 'mailto:') return u.href;
    if (allowTel && u.protocol === 'tel:') return u.href;
  } catch {
    return '';
  }
  return '';
}

export function isValidHttpsUrl(raw) {
  const s = String(raw || '').trim();
  return s === '' || Boolean(safeUrl(s));
}

export function isValidImageRef(raw) {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (/^media:[a-zA-Z0-9_-]{4,64}$/.test(s)) return true;
  return Boolean(safeUrl(s));
}

export function sanitizePhoneDigits(raw) {
  return String(raw || '').replace(/[^0-9]/g, '');
}

export function buildWhatsappUrl(phoneRaw, messageText = '') {
  let digits = sanitizePhoneDigits(phoneRaw);
  if (digits.length === 10) digits = `91${digits}`; // Default India country code for 10-digit numbers
  const encoded = messageText ? `?text=${encodeURIComponent(messageText)}` : '';
  return digits ? `https://wa.me/${digits}${encoded}` : `https://wa.me/${encoded}`;
}

export function slugify(text, { fallbackPrefix = '' } = {}) {
  const clean = String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (clean.length >= 2) return clean;
  if (fallbackPrefix) return `${fallbackPrefix}-${Math.random().toString(36).slice(2, 6)}`;
  return clean;
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class' || k === 'className') node.className = String(v);
    else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = String(dv);
    } else if (k === 'style' && typeof v === 'object') {
      Object.assign(node.style, v);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden' || k === 'readOnly' || k === 'required') {
      node[k] = Boolean(v);
    } else if (k === 'value') {
      node.value = String(v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  }
  return node;
}

export function clearNode(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

export function safeImg(url, { alt = '', className = '', onBroken = null } = {}) {
  const raw = String(url || '').trim();
  const isSafeData = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(raw);
  const clean = isSafeData ? raw : safeUrl(raw);
  if (!clean) return null;
  const img = el('img', { src: clean, alt, class: className, loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => {
    img.hidden = true;
    if (typeof onBroken === 'function') onBroken(img);
    else img.remove();
  });
  return img;
}

export function patchText(root, selector, value) {
  const node = root?.querySelector(selector);
  if (!node) return;
  const str = String(value ?? '');
  if (node.textContent !== str) node.textContent = str;
}

export function hexToRgb(hex) {
  const m = String(hex || '').match(/^#?([0-9a-f]{6})$/i);
  if (!m) return { r: 27, g: 107, b: 82 };
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function getContrastColor(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.34 ? '#0e1411' : '#ffffff';
}

export function hexToHsl(hex) {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex);
  const r = r255 / 255, g = g255 / 255, b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function applySeedColor(hex, target = document.documentElement) {
  const { h, s } = hexToHsl(hex);
  target.style.setProperty('--seed-h', String(h));
  target.style.setProperty('--seed-s', `${Math.max(40, Math.min(82, s))}%`);
  target.style.setProperty('--on-seed-dynamic', getContrastColor(hex));
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme && /^#[0-9a-f]{6}$/i.test(hex || '')) metaTheme.setAttribute('content', hex);
}

const ICON_PATHS = {
  volleyball: '<circle cx="12" cy="12" r="9"/><path d="M4.5 9.5c5 1 9 4.5 11 10.5M19.5 9.5c-5 1-9 4.5-11 10.5M12 3c2.5 3.5 2.8 9 0 18"/>',
  palette: '<path d="M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H13a1.5 1.5 0 0 1 0-3h3.5A4.5 4.5 0 0 0 21 8.5 5.5 5.5 0 0 0 15.5 3Z"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"/>',
  live: '<circle cx="12" cy="12" r="3"/><path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  score: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16M7 10h2M15 10h2M7 14h2M15 14h2"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z"/><path d="M15 8a5 5 0 0 1 0 8M18 5a9 9 0 0 1 0 14"/>',
  ticker: '<rect x="2" y="6" width="20" height="12" rx="3"/><path d="M6 12h12"/>',
  award: '<circle cx="12" cy="9" r="5"/><path d="m8.5 13.5-1.5 7 5-2.5 5 2.5-1.5-7"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5-8 8"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1Z"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  health: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  arrowLeft: '<path d="m15 18-6-6 6-6"/>',
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>'
};

export function m3Icon(name, className = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `m3-icon ${className}`.trim());
  svg.innerHTML = ICON_PATHS[name] || ICON_PATHS.volleyball;
  return svg;
}

export function formatTimeRemaining(untilTs) {
  const rem = Math.max(0, Math.ceil((Number(untilTs || 0) - Date.now()) / 1000));
  const m = Math.floor(rem / 60);
  const s = rem % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`;
}

export function detectInAppBrowser(ua = navigator.userAgent || '') {
  return /(WhatsApp|Instagram|FBAN|FBAV|FB_IAB|Line\/|Snapchat|MicroMessenger|wv\))/i.test(ua);
}

export function randomId(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}


/**
 * Build a WhatsApp share URL with a clean formatted volleyball score card.
 */
export function buildScoreShareUrl({
  tournamentName = 'VollyZync',
  aName = 'Team A',
  bName = 'Team B',
  aPts = 0,
  bPts = 0,
  setsA = 0,
  setsB = 0,
  setNo = 1,
  hist = [],
  statusLabel = 'LIVE',
  matchUrl = ''
}) {
  const lines = [
    `🏐 *${tournamentName}* (${statusLabel})`,
    `*${aName}* ${aPts} – ${bPts} *${bName}*`,
    `Sets: ${setsA} – ${setsB}${statusLabel === 'LIVE' ? ` (Set ${setNo})` : ''}`
  ];
  if (Array.isArray(hist) && hist.length) {
    lines.push(`Set Scores: ${hist.map((s) => `${s.a}-${s.b}`).join(', ')}`);
  }
  if (matchUrl) lines.push(`Watch live: ${matchUrl}`);
  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}


/**
 * Reliable clipboard copy with hidden textarea fallback for iOS Safari / HTTP contexts.
 * Returns true on success, false if blocked.
 */
export async function copyText(str) {
  const text = String(str ?? '');
  if (!text) return false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* fall through */ }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}
