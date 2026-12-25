/**
 * VollyZync v2.2 — Unified Single-HTML Portal Orchestrator
 * - Minimal uncrowded Top Bar: [Back] [Logo + Full Brand Name] ... [Settings/Account/Theme/Install Menu]
 * - Slim Sub-Header Strip: Route Context + Compact Other-Language Switch Pill
 * - Gentle, dismissible PWA Install suggestion card (loaded ONLY after i18n is ready — never raw key!)
 * - Stable Global Bottom Nav / Rail (Home, Score, Manage, Admin) — never shifts or traps the user
 * - Smart onSessionChange guard: updates header/nav without wiping active forms or Create Success screen
 */
import { el, clearNode, applySeedColor, safeImg, m3Icon } from './core/dom.js';
import { initI18n, t, toggleLang, onLangChange, getLang, setLang } from './core/i18n.js';
import { initFirebase, session, onSessionChange, getUserRoles, getAssignedTournaments, signOutUser, getSiteConfig } from './core/firebase.js';
import { fetchColdNode } from './core/transport.js';
import { startRouter, parseHash, navigate, goBack } from './core/router.js';
import { renderFooterCard, renderSettingsMenu, openModal, emptyState } from './core/ui.js';

import { mountDirectoryView } from './views/public/directory.js';
import { mountTournamentView } from './views/public/tournament.js';
import { mountMatchView } from './views/public/match-view.js';
import { mountAuthView } from './views/auth/auth-view.js';
import { mountScorerHome } from './views/scorer/my-matches.js';
import { mountSetupStepper } from './views/scorer/setup-stepper.js';
import { mountScorerDeck } from './views/scorer/deck.js';
import { mountOrganiserWorkspace } from './views/organiser/workspace.js';
import { mountCreateTournamentView } from './views/organiser/create-tournament.js';

const THEME_MODE_KEY = 'vz_theme_mode_v2';
const THEME_COLOR_KEY = 'vz_theme_color_v2';
const INSTALL_DISMISSED_KEY = 'vz_install_dismissed_v2';

let siteSettings = {};
let activeUnmount = null;
let lastRoute = parseHash(window.location.hash);
let deferredInstallPrompt = null;
let i18nReady = false;
let lastAuthUid = '__init__';

function getSavedMode() {
  const m = localStorage.getItem(THEME_MODE_KEY);
  return ['light', 'dark', 'outdoor'].includes(m) ? m : 'light';
}

function getSavedColor() {
  return localStorage.getItem(THEME_COLOR_KEY) || siteSettings.seedColor || '#1B6B52';
}

function applyThemeMode(mode) {
  const valid = ['light', 'dark', 'outdoor'].includes(mode) ? mode : 'light';
  document.documentElement.dataset.theme = valid;
  localStorage.setItem(THEME_MODE_KEY, valid);
  refreshSettingsMenu();
}

function applyThemeColor(hex) {
  localStorage.setItem(THEME_COLOR_KEY, hex);
  applySeedColor(hex);
  refreshSettingsMenu();
}

function toggleOutdoorTheme() {
  applyThemeMode(getSavedMode() === 'outdoor' ? 'light' : 'outdoor');
}

async function triggerPwaInstall() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt['prompt']();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  renderInstallBanner();
  refreshSettingsMenu();
}

function renderInstallBanner() {
  const slot = document.getElementById('install-banner-slot');
  if (!slot || !i18nReady) return;
  clearNode(slot);
  const dismissed = sessionStorage.getItem(INSTALL_DISMISSED_KEY) === '1';
  if (!deferredInstallPrompt || dismissed || lastRoute.segments[0] === 'overlay') {
    slot.hidden = true;
    return;
  }
  slot.hidden = false;
  slot.appendChild(el('div', { class: 'install-suggest-card' },
    el('div', { class: 'stack-sm', style: { gap: '2px', flex: '1 1 220px' } },
      el('strong', {}, t('app.installTitle')),
      el('span', { class: 'label' }, t('app.installDesc'))
    ),
    el('div', { class: 'btn-row' },
      el('button', { type: 'button', class: 'btn filled sm', onClick: triggerPwaInstall }, m3Icon('download'), t('app.installNow')),
      el('button', {
        type: 'button', class: 'btn text sm',
        onClick: () => { sessionStorage.setItem(INSTALL_DISMISSED_KEY, '1'); slot.hidden = true; }
      }, t('app.notNow'))
    )
  ));
}

function refreshSettingsMenu() {
  const slot = document.getElementById('settings-menu-slot');
  if (!slot || !i18nReady) return;
  const presets = getSiteConfig()?.themePresets || [
    { id: 'emerald', nameEn: 'Emerald', nameHi: 'एमरल्ड', hex: '#1B6B52' },
    { id: 'blue', nameEn: 'Blue', nameHi: 'ब्लू', hex: '#1D4ED8' },
    { id: 'terracotta', nameEn: 'Clay', nameHi: 'टेराकोटा', hex: '#B44324' },
    { id: 'indigo', nameEn: 'Indigo', nameHi: 'इंडिगो', hex: '#4338CA' },
    { id: 'amber', nameEn: 'Amber', nameHi: 'एम्बर', hex: '#B45309' },
    { id: 'crimson', nameEn: 'Crimson', nameHi: 'क्रिमसन', hex: '#BE123C' }
  ];
  renderSettingsMenu(slot, {
    user: session.user,
    displayName: session.profile?.displayName || session.user?.displayName || '',
    roles: getUserRoles(),
    presets,
    activeMode: getSavedMode(),
    activeHex: getSavedColor(),
    canInstall: Boolean(deferredInstallPrompt),
    onPickMode: applyThemeMode,
    onPickColor: applyThemeColor,
    onInstall: triggerPwaInstall,
    onSignOut: async () => { await signOutUser(); navigate('#/'); }
  });
}

function syncSubHeader(route) {
  const langBtn = document.getElementById('lang-toggle-btn');
  if (langBtn && i18nReady) langBtn.textContent = t('app.switchToOtherLang');

  const crumb = document.getElementById('route-crumb');
  if (!crumb || !i18nReady) return;
  const [s0] = route.segments;
  const map = {
    '': t('nav.tournaments'),
    create: t('create.title'),
    t: t('nav.live'),
    scorer: t('scorer.title'),
    organiser: t('org.title'),
    admin: t('admin.title'),
    me: t('auth.profile'),
    register: t('auth.signIn')
  };
  crumb.textContent = map[s0 || ''] || '';
}

function applySiteBranding(settings) {
  siteSettings = { ...(getSiteConfig()?.defaults || {}), ...(settings || {}) };
  applySeedColor(getSavedColor());

  const brandName = document.getElementById('brand-name');
  const brandSub = document.getElementById('brand-sub');
  const brandMark = document.getElementById('brand-mark');
  if (brandName) brandName.textContent = siteSettings.appName || 'VollyZync';
  if (brandSub) brandSub.textContent = getLang() === 'hi' ? (siteSettings.taglineHi || '') : (siteSettings.taglineEn || '');
  if (brandMark) {
    clearNode(brandMark);
    const img = safeImg(siteSettings.logoUrl, { alt: siteSettings.appName || 'Logo' });
    if (img) brandMark.appendChild(img);
    else brandMark.appendChild(m3Icon('volleyball', 'lg'));
  }
  const footer = document.getElementById('app-footer');
  if (footer) renderFooterCard(footer, siteSettings);
  refreshSettingsMenu();
  syncSubHeader(lastRoute);
  renderInstallBanner();
}

// Stable Global Navigation (NEVER shifts randomly or removes Home!)
function renderGlobalNavigation(route) {
  const sideNav = document.getElementById('side-nav');
  const bottomNav = document.getElementById('bottom-nav');
  if (!sideNav || !bottomNav) return;

  const roles = getUserRoles();
  const items = [{ key: 'home', href: '#/', ico: 'home', label: t('nav.home') }];
  if (roles.scorer) items.push({ key: 'scorer', href: '#/scorer', ico: 'score', label: t('nav.score') });
  if (roles.organiser) items.push({ key: 'organiser', href: '#/organiser', ico: 'megaphone', label: t('nav.manage') });
  if (roles.admin) items.push({ key: 'admin', href: '#/admin/tournaments', ico: 'shield', label: t('nav.admin') });

  clearNode(sideNav);
  clearNode(bottomNav);

  // If public viewer with only Home, hide redundant single-item bar cleanly
  if (items.length <= 1) {
    sideNav.hidden = true;
    bottomNav.hidden = true;
    return;
  }

  sideNav.hidden = false;
  bottomNav.hidden = false;

  const seg0 = route.segments[0] || '';
  const isActive = (key) => {
    if (key === 'home') return seg0 === '' || seg0 === 't' || seg0 === 'create';
    return seg0 === key;
  };

  for (const item of items) {
    const active = isActive(item.key);
    sideNav.appendChild(el('a', { href: item.href, class: 'side-nav-item', 'aria-current': active ? 'page' : null }, m3Icon(item.ico), el('span', {}, item.label)));
    bottomNav.appendChild(el('a', { href: item.href, class: 'bottom-nav-item', 'aria-current': active ? 'page' : null }, el('span', { class: 'nav-pill' }, m3Icon(item.ico)), el('span', {}, item.label)));
  }
}

async function openTournamentSwitcher() {
  const idx = await fetchColdNode('pub/index', { ttlMs: 30000 }).catch(() => null);
  const items = idx ? Object.values(idx).filter((x) => x && x.approved !== false && x.status !== 'pending_approval' && x.status !== 'draft' && x.status !== 'archived') : [];
  const list = el('div', { class: 'stack-sm' });
  for (const item of items) {
    list.appendChild(el('button', {
      type: 'button', class: 'btn tonal', style: { justifyContent: 'space-between', width: '100%' },
      onClick: () => { document.getElementById('app-dialog')?.close(); navigate(`#/t/${encodeURIComponent(item.slug)}`); }
    }, el('span', {}, item.name), el('span', { class: `badge ${item.status}` }, item.status)));
  }
  if (!items.length) list.appendChild(el('p', { class: 'muted' }, t('pub.directoryEmpty')));
  openModal({ title: t('nav.tournaments'), body: list });
}

const ORG_TABS = new Set(['details', 'teams', 'schedule', 'scorers', 'promo', 'message', 'ticker', 'prizes', 'banners', 'share']);
const SCORER_SUBS = new Set(['setup', 'share']);

async function renderRoute(route) {
  lastRoute = route;
  if (typeof activeUnmount === 'function') { activeUnmount(); activeUnmount = null; }

  const shellEl = document.getElementById('app-shell');
  const overlayRoot = document.getElementById('overlay-root');
  const mainEl = document.getElementById('main-content');
  const backBtn = document.getElementById('back-nav-btn');

  if (route.segments[0] === 'overlay') {
    document.documentElement.dataset.mode = 'overlay';
    document.documentElement.dataset.bg = route.query.bg === 'green' ? 'green' : 'transparent';
    shellEl.hidden = true;
    overlayRoot.hidden = false;
    if (route.query.lang === 'hi' || route.query.lang === 'en') setLang(route.query.lang);
    try {
      const mod = await import('./views/overlay/obs-overlay.js');
      activeUnmount = mod.mountObsOverlay(overlayRoot, route.query);
    } catch {
      clearNode(overlayRoot);
      overlayRoot.appendChild(el('div', { style: { padding: '24px', color: '#fff', background: 'rgba(0,0,0,0.8)', borderRadius: '16px', margin: '24px' } }, 'Overlay module missing.'));
    }
    return;
  }

  delete document.documentElement.dataset.mode;
  delete document.documentElement.dataset.bg;
  shellEl.hidden = false;
  overlayRoot.hidden = true;

  // Contextual Back Button on every non-home route
  if (backBtn) {
    backBtn.hidden = route.segments.length === 0;
    backBtn.setAttribute('aria-label', t('app.goBack'));
  }

  refreshSettingsMenu();
  renderGlobalNavigation(route);
  syncSubHeader(route);
  renderInstallBanner();

  const switcherBtn = document.getElementById('tournament-switcher-btn');
  if (switcherBtn) switcherBtn.hidden = false;

  const [seg0, seg1, seg2, seg3] = route.segments;
  const roles = getUserRoles();

  if (!seg0) { activeUnmount = mountDirectoryView(mainEl); return; }

  if (seg0 === 'create') {
    activeUnmount = mountCreateTournamentView(mainEl, { siteSettings });
    return;
  }

  if (seg0 === 't' && seg1) {
    if (seg2 === 'match' && seg3) activeUnmount = mountMatchView(mainEl, { slug: seg1, matchId: seg3, siteSettings });
    else activeUnmount = mountTournamentView(mainEl, { slug: seg1, tab: seg2 || 'live', siteSettings });
    return;
  }

  if (seg0 === 'register' || seg0 === 'me') { activeUnmount = mountAuthView(mainEl); return; }

  if (seg0 === 'scorer') {
    if (!session.user || !roles.scorer) { activeUnmount = mountAuthView(mainEl); return; }
    const fallbackTid = getAssignedTournaments('scorer')[0] || '';
    if (seg1 === 'setup') {
      activeUnmount = fallbackTid
        ? mountSetupStepper(mainEl, { tid: fallbackTid, fixId: route.query.fix || '' })
        : mountScorerHome(mainEl, { activeTid: '', section: 'matches' });
    } else if (seg1 === 'share') {
      activeUnmount = mountScorerHome(mainEl, { activeTid: fallbackTid, section: 'share' });
    } else if (seg1 && seg2 === 'setup') {
      activeUnmount = mountSetupStepper(mainEl, { tid: seg1, fixId: route.query.fix || '' });
    } else if (seg1 && seg2 === 'court' && seg3) {
      activeUnmount = mountScorerDeck(mainEl, { tid: seg1, court: seg3, onToggleOutdoor: toggleOutdoorTheme });
    } else if (seg1 && seg2 === 'share') {
      activeUnmount = mountScorerHome(mainEl, { activeTid: seg1, section: 'share' });
    } else {
      activeUnmount = mountScorerHome(mainEl, { activeTid: seg1 || '', section: 'matches' });
    }
    return;
  }

  if (seg0 === 'organiser') {
    if (!session.user || !roles.organiser) { activeUnmount = mountAuthView(mainEl); return; }
    if (seg1 && ORG_TABS.has(seg1)) {
      activeUnmount = mountOrganiserWorkspace(mainEl, { activeTid: '', tab: seg1, siteSettings });
    } else {
      activeUnmount = mountOrganiserWorkspace(mainEl, { activeTid: seg1 || '', tab: seg2 || 'details', siteSettings });
    }
    return;
  }

  if (seg0 === 'admin') {
    if (!session.user || !roles.admin) { activeUnmount = mountAuthView(mainEl); return; }
    try {
      const mod = await import('./views/admin/admin-shell.js');
      activeUnmount = mod.mountAdminShell(mainEl, {
        section: seg1 || 'tournaments',
        subId: seg2 || '',
        query: route.query,
        siteSettings,
        onSettingsChanged: applySiteBranding
      });
    } catch {
      clearNode(mainEl);
      mainEl.appendChild(emptyState({ title: 'Admin Workspace', subtitle: 'Extract Part 3 ZIP to load Admin modules.' }));
    }
    return;
  }

  navigate('#/');
}

(async function boot() {
  applyThemeMode(getSavedMode());

  const backBtn = document.getElementById('back-nav-btn');
  if (backBtn) {
    backBtn.appendChild(m3Icon('arrowLeft', 'lg'));
    backBtn.addEventListener('click', () => goBack());
  }

  const offlineBanner = document.getElementById('offline-banner');
  const syncOffline = () => {
    if (!offlineBanner) return;
    offlineBanner.hidden = navigator.onLine;
    offlineBanner.textContent = (!navigator.onLine && i18nReady) ? t('app.offline') : '';
  };
  window.addEventListener('online', syncOffline);
  window.addEventListener('offline', syncOffline);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Capture PWA install event safely (renders ONLY after i18n is loaded!)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (i18nReady) {
      renderInstallBanner();
      refreshSettingsMenu();
    }
  });

  await initFirebase('.');
  const remoteSettings = await fetchColdNode('site/settings', { ttlMs: 120000 }).catch(() => null);
  const defaultLang = remoteSettings?.defaultLang || getSiteConfig()?.defaults?.defaultLang || 'en';
  await initI18n(defaultLang, '.');
  i18nReady = true;

  applySiteBranding(remoteSettings);
  syncOffline();

  document.getElementById('lang-toggle-btn')?.addEventListener('click', () => toggleLang());
  document.getElementById('tournament-switcher-btn')?.addEventListener('click', openTournamentSwitcher);

  onLangChange(() => {
    applySiteBranding(siteSettings);
    syncOffline();
    renderRoute(lastRoute);
  });

  // CRITICAL FIX: Never remount #/create when userMemberships updates mid-submission (preserves Success + WhatsApp Admin screen!)
  onSessionChange(() => {
    const uid = session.user?.uid || '';
    const authChanged = uid !== lastAuthUid;
    lastAuthUid = uid;
    refreshSettingsMenu();
    renderGlobalNavigation(lastRoute);

    const seg0 = lastRoute.segments[0] || '';
    if (seg0 === 'create' && !authChanged) return; // Keep active Create form / Success screen intact!
    if (seg0 === 'scorer' && lastRoute.segments[2] === 'court' && !authChanged) return; // Never interrupt live scoring deck!
    if (authChanged || seg0 === 'register' || seg0 === 'me' || seg0 === '' || seg0 === 'admin') {
      renderRoute(lastRoute);
    }
  });

  lastAuthUid = session.user?.uid || '';
  startRouter(renderRoute);
})();
