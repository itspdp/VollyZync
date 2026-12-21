/**
 * VollyZync v2.1 — Unified Single-HTML Portal Orchestrator
 * Fixes & Upgrades:
 * - Offline banner updates immediately on language toggle & hides cleanly via [hidden]
 * - Leak-free Account Menu click listener (AbortController)
 * - Smart Scorer & Organiser navigation even when <tid> is omitted in hash
 * - Self-service Free Tournament Creation route (#/create)
 */
import { el, clearNode, applySeedColor, safeImg, m3Icon } from './core/dom.js';
import { initI18n, t, toggleLang, onLangChange, getLang, setLang } from './core/i18n.js';
import { initFirebase, session, onSessionChange, getUserRoles, getAssignedTournaments, signOutUser, getSiteConfig } from './core/firebase.js';
import { fetchColdNode } from './core/transport.js';
import { startRouter, parseHash, navigate } from './core/router.js';
import { renderFooterCard, renderThemeButton, openModal, emptyState } from './core/ui.js';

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

let siteSettings = {};
let activeUnmount = null;
let lastRoute = parseHash(window.location.hash);
let deferredInstallPrompt = null;
let accountMenuAbort = null;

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
  refreshThemePicker();
}

function applyThemeColor(hex) {
  localStorage.setItem(THEME_COLOR_KEY, hex);
  applySeedColor(hex);
  refreshThemePicker();
}

function toggleOutdoorTheme() {
  applyThemeMode(getSavedMode() === 'outdoor' ? 'light' : 'outdoor');
}

function refreshThemePicker() {
  const slot = document.getElementById('theme-slot');
  if (!slot) return;
  const presets = getSiteConfig()?.themePresets || [
    { id: 'emerald', nameEn: 'Court Emerald', nameHi: 'कोर्ट एमरल्ड', hex: '#1B6B52' },
    { id: 'blue', nameEn: 'Championship Blue', nameHi: 'चैंपियनशिप ब्लू', hex: '#1D4ED8' },
    { id: 'terracotta', nameEn: 'Clay Terracotta', nameHi: 'क्ले टेराकोटा', hex: '#B44324' },
    { id: 'indigo', nameEn: 'Royal Indigo', nameHi: 'रॉयल इंडिगो', hex: '#4338CA' },
    { id: 'amber', nameEn: 'Sunset Amber', nameHi: 'सनसेट एम्बर', hex: '#B45309' },
    { id: 'crimson', nameEn: 'Crimson Rose', nameHi: 'क्रिमसन रोज़', hex: '#BE123C' }
  ];
  renderThemeButton(slot, {
    presets,
    activeMode: getSavedMode(),
    activeHex: getSavedColor(),
    onPickMode: applyThemeMode,
    onPickColor: applyThemeColor
  });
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
  refreshThemePicker();
}

function renderAccountSlot() {
  const slot = document.getElementById('account-slot');
  if (!slot) return;
  if (accountMenuAbort) accountMenuAbort.abort();
  accountMenuAbort = new AbortController();
  clearNode(slot);

  if (!session.user) {
    slot.appendChild(el('a', { class: 'btn filled sm', href: '#/register' }, t('auth.signIn')));
    return;
  }

  const roles = getUserRoles();
  const displayName = session.profile?.displayName || session.user.displayName || 'User';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'U';
  const avatar = el('span', { class: 'avatar-circle' });
  const photo = safeImg(session.user.photoURL, { alt: displayName });
  if (photo) avatar.appendChild(photo);
  else avatar.textContent = initial;

  const menu = el('div', { class: 'account-menu', hidden: true, role: 'menu' });
  const chip = el('button', {
    type: 'button',
    class: 'avatar-chip',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    onClick: (e) => {
      e.stopPropagation();
      const open = menu.hidden;
      menu.hidden = !open;
      chip.setAttribute('aria-expanded', String(open));
    }
  }, avatar, el('span', { style: { maxWidth: '90px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, displayName), '▾');

  const closeMenu = () => { menu.hidden = true; chip.setAttribute('aria-expanded', 'false'); };
  document.addEventListener('click', (e) => { if (!slot.contains(e.target)) closeMenu(); }, { signal: accountMenuAbort.signal });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); chip.focus(); } });

  menu.appendChild(el('div', { class: 'menu-header' },
    el('strong', {}, displayName),
    el('div', { class: 'label muted' }, roles.admin ? 'Super Admin' : (roles.organiser ? 'Organiser' : (roles.scorer ? 'Scorer' : 'Member')))
  ));

  menu.appendChild(el('div', { class: 'menu-section-label' }, t('auth.workspace')));
  menu.appendChild(el('a', { class: 'menu-item', href: '#/', onClick: closeMenu }, m3Icon('trophy'), t('nav.tournaments')));
  menu.appendChild(el('a', { class: 'menu-item', href: '#/create', onClick: closeMenu }, m3Icon('plus'), t('home.createTournament')));
  if (roles.scorer) menu.appendChild(el('a', { class: 'menu-item', href: '#/scorer', onClick: closeMenu }, m3Icon('score'), t('scorer.title')));
  if (roles.organiser) menu.appendChild(el('a', { class: 'menu-item', href: '#/organiser', onClick: closeMenu }, m3Icon('megaphone'), t('org.title')));
  if (roles.admin) menu.appendChild(el('a', { class: 'menu-item', href: '#/admin/tournaments', onClick: closeMenu }, m3Icon('settings'), t('admin.title')));
  menu.appendChild(el('a', { class: 'menu-item', href: '#/me', onClick: closeMenu }, m3Icon('users'), t('auth.profile')));

  menu.appendChild(el('button', {
    type: 'button',
    class: 'menu-item danger',
    onClick: async () => { closeMenu(); await signOutUser(); navigate('#/'); }
  }, t('auth.signOut')));

  slot.append(chip, menu);
}

const ORG_TABS = new Set(['details', 'teams', 'scorers', 'message', 'ticker', 'prizes', 'banners', 'share']);
const SCORER_SUBS = new Set(['setup', 'share']);

function getNavItems(route) {
  const [rootSeg, seg1] = route.segments;
  const roles = getUserRoles();

  if (rootSeg === 'admin' && roles.admin) {
    return [
      { href: '#/admin/tournaments', ico: 'trophy', label: t('nav.tournaments') },
      { href: '#/admin/teams', ico: 'users', label: t('nav.teams') },
      { href: '#/admin/fixtures', ico: 'calendar', label: t('nav.fixtures') },
      { href: '#/admin/people', ico: 'shield', label: t('nav.people') },
      { href: '#/admin/results', ico: 'table', label: t('nav.results') },
      { href: '#/admin/layout', ico: 'layout', label: t('nav.layout') },
      { href: '#/admin/settings', ico: 'settings', label: t('nav.settings') },
      { href: '#/admin/health', ico: 'health', label: t('nav.health') }
    ];
  }
  if (rootSeg === 'scorer' && roles.scorer) {
    const tid = (seg1 && !SCORER_SUBS.has(seg1)) ? seg1 : (getAssignedTournaments('scorer')[0] || '');
    const tidPart = tid ? `/${encodeURIComponent(tid)}` : '';
    return [
      { href: `#/scorer${tidPart}`, ico: 'volleyball', label: t('nav.myMatches') },
      { href: `#/scorer${tidPart}/setup`, ico: 'plus', label: t('nav.score') },
      { href: `#/scorer${tidPart}/share`, ico: 'share', label: t('nav.shareLink') }
    ];
  }
  if (rootSeg === 'organiser' && roles.organiser) {
    const tid = (seg1 && !ORG_TABS.has(seg1)) ? seg1 : (getAssignedTournaments('organiser')[0] || '');
    const tidPart = tid ? `/${encodeURIComponent(tid)}` : '';
    return [
      { href: `#/organiser${tidPart}/details`, ico: 'info', label: t('org.tabDetails') },
      { href: `#/organiser${tidPart}/teams`, ico: 'users', label: t('nav.teams') },
      { href: `#/organiser${tidPart}/scorers`, ico: 'shield', label: t('org.tabScorers') },
      { href: `#/organiser${tidPart}/message`, ico: 'megaphone', label: t('org.tabPromo') },
      { href: `#/organiser${tidPart}/share`, ico: 'share', label: t('nav.shareLink') }
    ];
  }
  if (rootSeg === 't' && seg1) {
    const base = `#/t/${encodeURIComponent(seg1)}`;
    return [
      { href: base, ico: 'live', label: t('nav.live') },
      { href: `${base}/table`, ico: 'table', label: t('nav.table') },
      { href: `${base}/fixtures`, ico: 'calendar', label: t('nav.fixtures') },
      { href: `${base}/info`, ico: 'info', label: t('nav.info') }
    ];
  }
  const items = [
    { href: '#/', ico: 'trophy', label: t('nav.tournaments') },
    { href: '#/create', ico: 'plus', label: t('home.createTournament') }
  ];
  if (roles.scorer) items.push({ href: '#/scorer', ico: 'score', label: t('scorer.title') });
  if (roles.organiser) items.push({ href: '#/organiser', ico: 'megaphone', label: t('org.title') });
  if (roles.admin) items.push({ href: '#/admin/tournaments', ico: 'settings', label: t('admin.title') });
  return items;
}

function renderNavigation(route) {
  const sideNav = document.getElementById('side-nav');
  const bottomNav = document.getElementById('bottom-nav');
  const items = getNavItems(route);
  const currentHash = window.location.hash || '#/';

  clearNode(sideNav);
  clearNode(bottomNav);

  if (items.length <= 1) { sideNav.hidden = true; bottomNav.hidden = true; return; }
  sideNav.hidden = false;
  bottomNav.hidden = false;

  for (const item of items) {
    const active = currentHash === item.href || (item.href !== '#/' && currentHash.startsWith(item.href + '/'));
    sideNav.appendChild(el('a', { href: item.href, class: 'side-nav-item', 'aria-current': active ? 'page' : null }, m3Icon(item.ico), el('span', {}, item.label)));
  }

  for (const item of items.slice(0, 5)) {
    const active = currentHash === item.href || (item.href !== '#/' && currentHash.startsWith(item.href + '/'));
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

async function renderRoute(route) {
  lastRoute = route;
  if (typeof activeUnmount === 'function') { activeUnmount(); activeUnmount = null; }

  const shellEl = document.getElementById('app-shell');
  const overlayRoot = document.getElementById('overlay-root');
  const mainEl = document.getElementById('main-content');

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

  renderAccountSlot();
  renderNavigation(route);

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
    // Handle missing <tid> cleanly when clicking bottom/side nav!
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
    // Handle missing <tid> cleanly when clicking bottom/side nav!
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

  const offlineBanner = document.getElementById('offline-banner');
  const syncOffline = () => {
    if (!offlineBanner) return;
    offlineBanner.hidden = navigator.onLine;
    offlineBanner.textContent = navigator.onLine ? '' : t('app.offline');
  };
  window.addEventListener('online', syncOffline);
  window.addEventListener('offline', syncOffline);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  const installBtn = document.getElementById('pwa-install-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn) { installBtn.hidden = false; installBtn.textContent = t('app.install'); }
  });
  installBtn?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt['prompt']();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.hidden = true;
  });

  await initFirebase('.');
  const remoteSettings = await fetchColdNode('site/settings', { ttlMs: 120000 }).catch(() => null);
  const defaultLang = remoteSettings?.defaultLang || getSiteConfig()?.defaults?.defaultLang || 'en';
  await initI18n(defaultLang, '.');
  applySiteBranding(remoteSettings);
  syncOffline();

  document.getElementById('lang-toggle-btn')?.addEventListener('click', () => toggleLang());
  document.getElementById('tournament-switcher-btn')?.addEventListener('click', openTournamentSwitcher);

  onLangChange(() => {
    applySiteBranding(siteSettings);
    syncOffline();
    renderRoute(lastRoute);
  });

  onSessionChange(() => {
    renderAccountSlot();
    renderRoute(lastRoute);
  });

  startRouter(renderRoute);
})();
