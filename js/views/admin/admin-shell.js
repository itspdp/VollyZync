/**
 * Super Admin Workspace Shell (v2.2)
 * - Clean horizontal scrollable .tab-strip for all 8 Admin sections (works cleanly with stable bottom nav)
 * - Active tournament selector for tournament-scoped tabs + auto expired media purge
 */
import { el, clearNode } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { dbGet } from '../../core/firebase.js';
import { purgeExpiredMedia } from '../../core/media.js';
import { mountAdminTournaments } from './tournaments.js';
import { mountAdminTeams } from './teams.js';
import { mountAdminFixtures } from './fixtures.js';
import { mountAdminPeople } from './people.js';
import { mountAdminResults } from './results.js';
import { mountAdminLayoutBuilder } from './layout-builder.js';
import { mountAdminSettings } from './settings.js';
import { mountAdminHealth } from './health.js';
import { emptyState } from '../../core/ui.js';
import { navigate } from '../../core/router.js';

const SELECTED_TID_KEY = 'vz_admin_tid_v2';

export function mountAdminShell(container, { section = 'tournaments', subId = '', query = {}, siteSettings = {}, onSettingsChanged = null } = {}) {
  clearNode(container);
  let destroyed = false;
  let unmountSub = null;

  const adminTabs = [
    { id: 'tournaments', label: t('nav.tournaments') },
    { id: 'teams', label: t('nav.teams') },
    { id: 'fixtures', label: t('nav.fixtures') },
    { id: 'people', label: t('nav.people') },
    { id: 'results', label: t('nav.results') },
    { id: 'layout', label: t('nav.layout') },
    { id: 'settings', label: t('nav.settings') },
    { id: 'health', label: t('nav.health') }
  ];

  const tabStrip = el('div', { class: 'tab-strip', role: 'tablist' },
    ...adminTabs.map((tb) => el('button', {
      type: 'button',
      role: 'tab',
      'aria-selected': String(tb.id === section),
      onClick: () => navigate(`#/admin/${tb.id}`)
    }, tb.label))
  );

  const root = el('div', { class: 'stack' });
  const bar = el('div', { class: 'row-between' });
  const body = el('div', { class: 'stack' });
  root.append(bar, tabStrip, body);
  container.appendChild(root);

  const tournamentScoped = ['teams', 'fixtures', 'results', 'layout'].includes(section);

  async function init() {
    const idx = (await dbGet('pub/index')) || {};
    if (destroyed) return;
    const list = Object.entries(idx).map(([id, v]) => ({ id, ...v }));
    let activeTid = subId || localStorage.getItem(SELECTED_TID_KEY) || list[0]?.id || '';
    if (activeTid && !idx[activeTid]) activeTid = list[0]?.id || '';
    if (activeTid) {
      localStorage.setItem(SELECTED_TID_KEY, activeTid);
      purgeExpiredMedia(activeTid, { includePosters: true });
    }

    clearNode(bar);
    bar.appendChild(el('h1', {}, t('admin.title')));

    if (tournamentScoped && list.length) {
      const sel = el('select', {
        'aria-label': 'Active tournament',
        style: { maxWidth: '340px' },
        onChange: () => {
          localStorage.setItem(SELECTED_TID_KEY, sel.value);
          purgeExpiredMedia(sel.value, { includePosters: true });
          mountSection(sel.value, list);
        }
      }, ...list.map((x) => el('option', { value: x.id, selected: x.id === activeTid }, `${x.name} (${x.status})`)));
      bar.appendChild(sel);
    }

    mountSection(activeTid, list);
  }

  function mountSection(activeTid, list) {
    if (typeof unmountSub === 'function') { unmountSub(); unmountSub = null; }
    clearNode(body);

    if (tournamentScoped && !activeTid) {
      body.appendChild(emptyState({
        title: 'Create a tournament first',
        subtitle: 'Teams, fixtures, results, and page layout belong to a tournament.',
        actionLabel: t('admin.newTournament'),
        onAction: () => navigate('#/create')
      }));
      return;
    }

    if (section === 'tournaments') {
      unmountSub = mountAdminTournaments(body, {
        autoCreate: query?.create === '1',
        reviewTid: query?.review || '',
        siteSettings,
        onSelectTid: (id) => localStorage.setItem(SELECTED_TID_KEY, id)
      });
    } else if (section === 'teams') unmountSub = mountAdminTeams(body, { tid: activeTid });
    else if (section === 'fixtures') unmountSub = mountAdminFixtures(body, { tid: activeTid });
    else if (section === 'people') unmountSub = mountAdminPeople(body, { tournaments: list });
    else if (section === 'results') unmountSub = mountAdminResults(body, { tid: activeTid });
    else if (section === 'layout') unmountSub = mountAdminLayoutBuilder(body, { tid: activeTid });
    else if (section === 'settings') unmountSub = mountAdminSettings(body, { onSettingsChanged });
    else if (section === 'health') unmountSub = mountAdminHealth(body);
    else unmountSub = mountAdminTournaments(body, { siteSettings });
  }

  init();
  return () => {
    destroyed = true;
    if (typeof unmountSub === 'function') unmountSub();
  };
}
