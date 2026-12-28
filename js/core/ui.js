/**
 * Material 3 Expressive UI primitives — zero native browser dialogs.
 * - Unified Settings & Account Popover (Account + 6-Colour Theme + Light/Dark/Sunlight + Install App)
 * - Upward-Popping Footer Contact Card (never hidden behind bottom nav, closes on Escape or outside tap)
 * - Native <dialog> Modals & Bottom Sheets, Undo Snackbar, Dual Poster/Thumb Image Picker
 */
import { el, clearNode, safeUrl, safeImg, getContrastColor, m3Icon, copyText } from './dom.js';
import { t, getLang } from './i18n.js';
import { uploadTempMedia, resolveImageRef } from './media.js';

const dialogEl = () => document.getElementById('app-dialog');
const sheetEl = () => document.getElementById('app-sheet');
const snackHost = () => document.getElementById('snackbar-host');
const srLive = () => document.getElementById('sr-live');

let settingsMenuAbort = null;
let footerCardAbort = null;
let openFooterContactFn = null;

export function haptic(ms = 18) {
  if (navigator.vibrate) { try { navigator.vibrate(ms); } catch { /* ignore */ } }
}

let audioCtx = null;
export function playBeep(freq = 640, duration = 0.08) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.value = freq;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch { /* ignore */ }
}

let lastAnnounce = 0;
export function announceSR(text) {
  const now = Date.now();
  if (now - lastAnnounce < 1200) return;
  lastAnnounce = now;
  const host = srLive();
  if (host) host.textContent = String(text || '');
}

export function showSnackbar(message, { actionLabel = '', onAction = null, duration = 4200 } = {}) {
  const host = snackHost();
  if (!host) return;
  clearNode(host);

  const bar = el('div', { class: 'snackbar' }, el('span', {}, message));
  let timer = null;
  const dismiss = () => { clearTimeout(timer); bar.remove(); };

  if (actionLabel && typeof onAction === 'function') {
    bar.appendChild(el('button', {
      type: 'button',
      class: 'snackbar-action',
      onClick: () => { dismiss(); onAction(); }
    }, actionLabel));
  }
  host.appendChild(bar);
  timer = setTimeout(dismiss, duration);
  return dismiss;
}

export function openModal({ title, body, actions = [], onClose = null }) {
  const dlg = dialogEl();
  if (!dlg) return;
  clearNode(dlg);

  const closeBtn = el('button', { type: 'button', class: 'icon-btn', 'aria-label': t('app.close'), onClick: () => dlg.close('cancel') }, '✕');
  const head = el('div', { class: 'dialog-head' }, el('h3', {}, title), closeBtn);
  const content = el('div', { class: 'dialog-body' });
  if (body instanceof Node) content.appendChild(body);
  else content.appendChild(el('p', {}, body));

  dlg.append(head, content);
  if (actions.length) {
    const footer = el('div', { class: 'dialog-actions' });
    for (const a of actions) {
      footer.appendChild(el('button', { type: 'button', class: `btn ${a.variant || 'tonal'}`, onClick: () => a.onClick?.(dlg) }, a.label));
    }
    dlg.appendChild(footer);
  }

  const onBackdropClick = (e) => { if (e.target === dlg) dlg.close('cancel'); };
  dlg.addEventListener('click', onBackdropClick);
  const handleClose = () => {
    dlg.removeEventListener('click', onBackdropClick);
    dlg.removeEventListener('close', handleClose);
    if (typeof onClose === 'function') onClose(dlg.returnValue);
  };
  dlg.addEventListener('close', handleClose);
  if (!dlg.open) dlg.showModal();
  return dlg;
}

export function openSheet({ title, body, actions = [], onClose = null }) {
  const dlg = sheetEl();
  if (!dlg) return;
  clearNode(dlg);

  const closeBtn = el('button', { type: 'button', class: 'icon-btn', 'aria-label': t('app.close'), onClick: () => dlg.close('cancel') }, '✕');
  const handle = el('div', { class: 'sheet-handle', 'aria-hidden': 'true' });
  const head = el('div', { class: 'dialog-head' }, el('h3', {}, title), closeBtn);
  const content = el('div', { class: 'dialog-body' });
  if (body instanceof Node) content.appendChild(body);
  else content.appendChild(el('p', {}, body));

  dlg.append(handle, head, content);
  if (actions.length) {
    const footer = el('div', { class: 'dialog-actions' });
    for (const a of actions) {
      footer.appendChild(el('button', { type: 'button', class: `btn ${a.variant || 'tonal'}`, onClick: () => a.onClick?.(dlg) }, a.label));
    }
    dlg.appendChild(footer);
  }

  const onBackdropClick = (e) => { if (e.target === dlg) dlg.close('cancel'); };
  dlg.addEventListener('click', onBackdropClick);
  const handleClose = () => {
    dlg.removeEventListener('click', onBackdropClick);
    dlg.removeEventListener('close', handleClose);
    if (typeof onClose === 'function') onClose(dlg.returnValue);
  };
  dlg.addEventListener('close', handleClose);
  if (!dlg.open) dlg.showModal();
  return dlg;
}

export function confirmDialog({
  title,
  message,
  confirmLabel = t('app.delete'),
  cancelLabel = t('app.cancel'),
  danger = true,
  requireTypedText = ''
}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val, dlg) => {
      if (settled) return;
      settled = true;
      if (dlg?.open) dlg.close(val ? 'ok' : 'cancel');
      resolve(val);
    };

    const body = el('div', { class: 'stack-sm' }, el('p', {}, message));
    let confirmBtn = null;

    if (requireTypedText) {
      const input = el('input', {
        type: 'text', placeholder: requireTypedText, autocomplete: 'off',
        onInput: () => { if (confirmBtn) confirmBtn.disabled = input.value.trim() !== requireTypedText; }
      });
      body.appendChild(el('div', { class: 'field' }, input));
    }

    const dlg = openModal({
      title, body,
      actions: [
        { label: cancelLabel, variant: 'text', onClick: (d) => finish(false, d) },
        { label: confirmLabel, variant: danger ? 'danger' : 'filled', onClick: (d) => finish(true, d) }
      ],
      onClose: () => { if (!settled) { settled = true; resolve(false); } }
    });

    if (requireTypedText && dlg) {
      const btns = dlg.querySelectorAll('.dialog-actions button');
      confirmBtn = btns[btns.length - 1];
      if (confirmBtn) confirmBtn.disabled = true;
    }
  });
}

// ==================== Unified Settings + Account + Theme + Install Popover ====================
export function renderSettingsMenu(slot, {
  user = null,
  displayName = '',
  roles = {},
  presets = [],
  activeMode = 'light',
  activeHex = '#1B6B52',
  canInstall = false,
  onPickMode,
  onPickColor,
  onInstall,
  onSignOut
}) {
  if (settingsMenuAbort) settingsMenuAbort.abort();
  settingsMenuAbort = new AbortController();
  clearNode(slot);

  const lang = getLang();
  const popover = el('div', { class: 'settings-popover', hidden: true, role: 'dialog', 'aria-label': t('app.settingsMenu') });

  // Clean compact trigger: Avatar + Gear icon (or Gear + Sign-in icon when signed out)
  const triggerChildren = [];
  if (user) {
    const av = el('span', { class: 'avatar-circle' });
    const img = safeImg(user.photoURL, { alt: displayName || 'Account' });
    if (img) av.appendChild(img);
    else av.textContent = (displayName || 'U').trim().charAt(0).toUpperCase();
    triggerChildren.push(av);
  }
  triggerChildren.push(m3Icon('settings'));

  const trigger = el('button', {
    type: 'button',
    class: 'settings-trigger',
    'aria-label': t('app.settingsMenu'),
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
    onClick: (e) => {
      e.stopPropagation();
      const open = popover.hidden;
      popover.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
    }
  }, ...triggerChildren);

  const close = () => { popover.hidden = true; trigger.setAttribute('aria-expanded', 'false'); };
  document.addEventListener('click', (e) => { if (!slot.contains(e.target)) close(); }, { signal: settingsMenuAbort.signal });
  popover.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); trigger.focus(); } });

  // 1. Account Section
  if (user) {
    const roleLabel = roles.admin ? 'Super Admin' : (roles.organiser ? t('auth.roleOrganiser') : (roles.scorer ? t('auth.roleScorer') : t('auth.profile')));
    popover.appendChild(el('div', { class: 'menu-header' },
      el('div', {}, el('strong', {}, displayName || 'User'), el('div', { class: 'label muted' }, roleLabel)),
      el('a', { class: 'btn tonal sm', href: '#/me', onClick: close }, t('auth.profile'))
    ));
    popover.appendChild(el('a', { class: 'menu-item', href: '#/create', onClick: close }, m3Icon('plus'), t('home.createTournament')));
    if (roles.scorer) popover.appendChild(el('a', { class: 'menu-item', href: '#/scorer', onClick: close }, m3Icon('score'), t('scorer.title')));
    if (roles.organiser) popover.appendChild(el('a', { class: 'menu-item', href: '#/organiser', onClick: close }, m3Icon('megaphone'), t('org.title')));
    if (roles.admin) popover.appendChild(el('a', { class: 'menu-item', href: '#/admin/tournaments', onClick: close }, m3Icon('shield'), t('admin.title')));
  } else {
    popover.appendChild(el('div', { class: 'stack-sm', style: { marginBottom: '6px' } },
      el('a', { class: 'btn filled sm', href: '#/register', style: { width: '100%' }, onClick: close }, t('auth.signIn')),
      el('a', { class: 'btn tonal sm', href: '#/create', style: { width: '100%' }, onClick: close }, m3Icon('plus'), t('home.createTournament'))
    ));
  }

  popover.appendChild(el('div', { class: 'menu-divider' }));

  // 2. Theme Section (6 Colours + Light/Dark/Sunlight)
  popover.appendChild(el('div', { class: 'menu-section-label' }, t('app.themePalette')));
  const swatches = el('div', { class: 'swatch-grid' });
  for (const p of presets.slice(0, 6)) {
    const fg = getContrastColor(p.hex);
    const lbl = lang === 'hi' ? (p.nameHi || p.nameEn) : p.nameEn;
    swatches.appendChild(el('button', {
      type: 'button',
      class: 'swatch-btn',
      style: { background: p.hex, color: fg },
      'aria-pressed': String(p.hex.toLowerCase() === String(activeHex).toLowerCase()),
      onClick: () => { onPickColor?.(p.hex); }
    }, lbl.split(' ')[0]));
  }
  popover.appendChild(swatches);

  popover.appendChild(el('div', { class: 'menu-section-label' }, t('app.themeMode')));
  popover.appendChild(el('div', { class: 'mode-pills' },
    ...[['light', t('auth.themeLight')], ['dark', t('auth.themeDark')], ['outdoor', t('auth.themeOutdoor')]]
      .map(([m, lbl]) => el('button', {
        type: 'button',
        class: 'mode-pill-btn',
        'aria-pressed': String(activeMode === m),
        onClick: () => { onPickMode?.(m); }
      }, lbl))
  ));

  // 3. Install App Section (friendly explanation, only shown when browser supports install)
  if (canInstall) {
    popover.appendChild(el('div', { class: 'menu-divider' }));
    popover.appendChild(el('div', { class: 'stack-sm' },
      el('div', { class: 'label muted' }, t('app.installDesc')),
      el('button', {
        type: 'button',
        class: 'btn tonal sm',
        style: { width: '100%' },
        onClick: () => { close(); onInstall?.(); }
      }, m3Icon('download'), t('app.installNow'))
    ));
  }

  // 4. Sign Out (only inside Settings/Account menu)
  if (user) {
    popover.appendChild(el('div', { class: 'menu-divider' }));
    popover.appendChild(el('button', {
      type: 'button',
      class: 'menu-item danger',
      onClick: () => { close(); onSignOut?.(); }
    }, t('auth.signOut')));
  }

  slot.append(trigger, popover);
}

// ==================== Reusable Image URL + Auto-Expiring Upload Picker ====================
export function createImagePicker({ tid, value = '', policyKey = 'standard', label = 'Image', hint = '', onChange }) {
  let currentVal = value || '';
  const wrap = el('div', { class: 'stack-sm' });
  const prevBox = el('div', { class: 'preview-16x9' });
  const urlIn = el('input', {
    type: 'url', placeholder: 'https://... or upload photo below',
    value: currentVal.startsWith('media:') ? '' : currentVal,
    onChange: () => { currentVal = urlIn.value.trim(); onChange?.(currentVal, ''); refreshPreview(); }
  });

  const fileIn = el('input', {
    type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true,
    onChange: async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      uploadBtn.disabled = true;
      statusEl.textContent = 'Compressing & uploading...';
      try {
        const res = await uploadTempMedia(tid, f, policyKey);
        currentVal = res.ref;
        urlIn.value = '';
        onChange?.(currentVal, res.thumbRef || '');
        const kb = Math.round(res.sizeBytes / 1024);
        const expiryNote = policyKey === 'poster' ? '10 days' : '24 hours';
        statusEl.textContent = `Uploaded (${kb} KB) — auto-deletes in ${expiryNote}.`;
        refreshPreview(res.dataUrl);
      } catch (err) {
        statusEl.textContent = err?.message || 'Upload failed.';
      } finally {
        uploadBtn.disabled = false;
        fileIn.value = '';
      }
    }
  });

  const uploadBtn = el('button', { type: 'button', class: 'btn tonal sm', onClick: () => fileIn.click() }, m3Icon('upload'), policyKey === 'poster' ? t('create.uploadPoster') : t('org.uploadImage'));
  const clearBtn = el('button', { type: 'button', class: 'btn text sm', onClick: () => { currentVal = ''; urlIn.value = ''; statusEl.textContent = ''; onChange?.('', ''); refreshPreview(''); } }, t('app.delete'));
  const statusEl = el('div', { class: 'label muted' }, currentVal.startsWith('media:') ? (policyKey === 'poster' ? 'Temporary poster active (10-day expiry)' : t('org.expires24h')) : '');

  async function refreshPreview(directDataUrl = null) {
    clearNode(prevBox);
    const src = directDataUrl !== null ? directDataUrl : await resolveImageRef(tid, currentVal);
    const img = safeImg(src, { alt: label, onBroken: () => { clearNode(prevBox); prevBox.appendChild(el('span', { class: 'muted' }, 'Image unavailable or expired')); } });
    if (img) prevBox.appendChild(img);
    else prevBox.appendChild(el('span', { class: 'muted' }, hint || '16:9 Preview'));
  }

  refreshPreview();
  wrap.append(
    el('div', { class: 'field', style: { marginBottom: '4px' } }, el('label', {}, label), urlIn),
    el('div', { class: 'btn-row' }, uploadBtn, clearBtn, fileIn),
    statusEl, prevBox
  );
  return { node: wrap, getValue: () => currentVal };
}

export function emptyState({ title, subtitle = '', actionLabel = '', onAction = null }) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 96 96');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<circle cx="48" cy="48" r="38" fill="none" stroke="currentColor" stroke-width="5" opacity="0.3"/>
    <path d="M18 36c22 4 40 18 48 42M78 36c-22 4-40 18-48 42M48 10c10 14 12 36 0 76" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" opacity="0.55"/>`;

  const box = el('div', { class: 'empty-state' }, svg, el('h3', {}, title));
  if (subtitle) box.appendChild(el('p', { class: 'muted' }, subtitle));
  if (actionLabel && onAction) box.appendChild(el('button', { type: 'button', class: 'btn filled', onClick: onAction }, actionLabel));
  return box;
}

export function createSearchableTeamSelect({ teams = [], value = '', label = '', excludeId = '', onChange }) {
  const wrap = el('div', { class: 'field' });
  if (label) wrap.appendChild(el('label', {}, label));
  const search = el('input', { type: 'search', placeholder: 'Filter team...', 'aria-label': `${label} filter` });
  const select = el('select', { 'aria-label': label });

  const populate = (q = '') => {
    const query = q.trim().toLowerCase();
    clearNode(select);
    select.appendChild(el('option', { value: '' }, '— Select team —'));
    for (const tm of teams) {
      if (excludeId && tm.id === excludeId) continue;
      if (query && !tm.name.toLowerCase().includes(query) && !(tm.short || '').toLowerCase().includes(query)) continue;
      select.appendChild(el('option', { value: tm.id, selected: tm.id === value }, `${tm.name} (${tm.short})`));
    }
    if (value) select.value = value;
  };
  search.addEventListener('input', () => populate(search.value));
  select.addEventListener('change', () => onChange?.(select.value));
  populate();
  wrap.append(search, select);
  return { node: wrap, select, refresh: populate };
}

export function createNumberStepper({ label, value, min = 0, max = 999, step = 1, hint = '', onChange }) {
  let cur = Number(value ?? min);
  const input = el('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(cur), 'aria-label': label });
  const clampVal = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : cur; };
  const setVal = (v) => { cur = clampVal(v); input.value = String(cur); onChange?.(cur); };
  input.addEventListener('change', () => setVal(input.value));
  const minus = el('button', { type: 'button', 'aria-label': `Decrease ${label}`, onClick: () => setVal(cur - step) }, '−');
  const plus = el('button', { type: 'button', 'aria-label': `Increase ${label}`, onClick: () => setVal(cur + step) }, '+');
  const row = el('div', { class: 'row-between' },
    el('div', {}, el('div', { class: 'label' }, label), hint ? el('div', { class: 'hint' }, hint) : null),
    el('div', { class: 'stepper' }, minus, input, plus)
  );
  return { node: row, getValue: () => cur, setValue: setVal };
}

// ==================== Upward-Popping Footer Contact Card (NEVER cut off by bottom nav!) ====================
const ICON_GLYPHS = {
  mail: '✉️', github: '💻', whatsapp: '💬', instagram: '📸',
  phone: '📞', web: '🌐', youtube: '▶️', telegram: '✈️'
};

export function openSupportCard() {
  if (typeof openFooterContactFn === 'function') openFooterContactFn();
}

export function renderFooterCard(container, siteSettings = {}) {
  if (footerCardAbort) footerCardAbort.abort();
  footerCardAbort = new AbortController();
  clearNode(container);

  const creditText = siteSettings.creditText || 'Powered by VollyZync';
  const fontSize = Math.max(10, Math.min(20, Number(siteSettings.creditFontSize || 13)));
  const buttons = Array.isArray(siteSettings.contactButtons) && siteSettings.contactButtons.length
    ? siteSettings.contactButtons.slice(0, 4)
    : [
        { icon: 'mail', label: 'Email', url: 'https://example.com' },
        { icon: 'github', label: 'GitHub', url: 'https://github.com' },
        { icon: 'whatsapp', label: 'WhatsApp', url: 'https://wa.me/' },
        { icon: 'instagram', label: 'Instagram', url: 'https://instagram.com' }
      ];

  const creditChip = el('span', { class: 'credit-chip', style: { fontSize: `${fontSize}px` } }, creditText);
  const anchor = el('div', { class: 'contact-morph-anchor' });
  let expanded = false;

  const triggerBtn = el('button', {
    type: 'button',
    class: 'btn tonal sm',
    'aria-expanded': 'false',
    onClick: (e) => {
      e.stopPropagation();
      expanded = !expanded;
      syncPopup(false);
    }
  }, '💬 ', t('app.contact'));

  const popup = el('div', { class: 'contact-card-inplace', role: 'region', 'aria-label': t('app.contact'), hidden: true });
  const grid = el('div', { class: 'contact-card-grid' });
  for (const b of buttons) {
    const href = safeUrl(b.url, { allowMailto: true, allowTel: true });
    const glyph = ICON_GLYPHS[b.icon] || '🔗';
    if (href) {
      const isMail = href.startsWith('mailto:');
      const isTel = href.startsWith('tel:');
      grid.appendChild(el('a', {
        class: 'btn tonal sm',
        href,
        target: (isMail || isTel) ? null : '_blank',
        rel: (isMail || isTel) ? null : 'noopener noreferrer',
        onClick: () => {
          if (isMail) {
            const addr = href.slice(7).split('?')[0];
            copyText(addr).then((ok) => { if (ok) showSnackbar(`Opening mail app (copied ${addr})`); });
          }
        }
      }, glyph, ' ', b.label || 'Link'));
    } else {
      grid.appendChild(el('button', { type: 'button', class: 'btn outlined sm', disabled: true }, glyph, ' ', b.label || 'Link'));
    }
  }

  popup.append(
    el('div', { class: 'contact-card-head' },
      el('strong', {}, t('app.contact')),
      el('button', { type: 'button', class: 'icon-btn', 'aria-label': t('app.close'), onClick: () => { expanded = false; syncPopup(true); } }, '✕')
    ),
    grid
  );

  popup.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); expanded = false; syncPopup(true); }
  });

  document.addEventListener('click', (e) => {
    if (expanded && !anchor.contains(e.target)) { expanded = false; syncPopup(false); }
  }, { signal: footerCardAbort.signal });

  function syncPopup(restoreFocus) {
    popup.hidden = !expanded;
    triggerBtn.setAttribute('aria-expanded', String(expanded));
    if (expanded) popup.querySelector('a, button')?.focus();
    else if (restoreFocus) triggerBtn.focus();
  }

  openFooterContactFn = () => {
    expanded = true;
    syncPopup(false);
    container.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  anchor.append(triggerBtn, popup);
  container.appendChild(el('div', { class: 'footer-inner' }, creditChip, anchor));
}
