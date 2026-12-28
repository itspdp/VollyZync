/**
 * Public Homepage (#/)
 * - Advertises 100% FREE tournament creation with direct Create button for any user
 * - Displays Live Matches Happening Now (direct tap to individual match URLs)
 * - Displays Ongoing, Upcoming, and Completed approved tournaments using tiny <35KB thumbnails
 */
import { el, clearNode, safeImg, getContrastColor, m3Icon } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { fetchColdNode, fetchRestNode } from '../../core/transport.js';
import { resolveImageRef } from '../../core/media.js';
import { getUserRoles } from '../../core/firebase.js';
import { emptyState } from '../../core/ui.js';

export function mountDirectoryView(container) {
  clearNode(container);
  let destroyed = false;
  let allItems = [];
  let query = '';
  let liveMatches = [];

  const roles = getUserRoles();

  const heroActions = el('div', { class: 'btn-row' },
    el('a', { class: 'btn filled lg', href: '#/create' }, m3Icon('plus'), t('home.createTournament'))
  );
  if (roles.scorer) heroActions.appendChild(el('a', { class: 'btn tonal', href: '#/scorer' }, m3Icon('score'), t('home.openScorer')));
  if (roles.organiser) heroActions.appendChild(el('a', { class: 'btn tonal', href: '#/organiser' }, m3Icon('megaphone'), t('org.title')));
  if (roles.admin) heroActions.appendChild(el('a', { class: 'btn outlined', href: '#/admin/tournaments' }, m3Icon('settings'), t('admin.title')));

  const heroBanner = el('section', { class: 'home-hero' },
    el('div', { class: 'home-hero-copy' },
      el('div', {}, el('span', { class: 'badge success' }, t('home.freeBadge'))),
      el('h1', {}, t('home.heroTitle')),
      el('p', { class: 'muted' }, t('home.heroDesc'))
    ),
    heroActions
  );

  const liveMatchesHost = el('div', { class: 'stack-sm' });
  const searchInput = el('input', {
    type: 'search',
    placeholder: t('app.search'),
    'aria-label': t('app.search'),
    onInput: () => { query = searchInput.value.trim().toLowerCase(); renderList(); }
  });
  const listHost = el('div', { class: 'stack' });
  const dirHeader = el('div', { class: 'row-between' },
    el('h2', {}, t('pub.directoryTitle')),
    el('div', { style: { minWidth: 'min(300px, 100%)', flex: '0 1 340px' } }, searchInput)
  );

  container.append(el('section', { class: 'stack' }, heroBanner, liveMatchesHost, dirHeader, listHost));

  function renderLiveMatches() {
    clearNode(liveMatchesHost);
    if (!liveMatches.length) return;
    const grid = el('div', { class: 'grid-2' });
    for (const lm of liveMatches) {
      const matchKey = lm.fixId || `court-${lm.court}`;
      const href = `#/t/${encodeURIComponent(lm.slug)}/match/${encodeURIComponent(matchKey)}`;
      const bgA = lm.aCol || '#1B6B52';
      const bgB = lm.bCol || '#1D4ED8';

      grid.appendChild(el('a', { href, class: 'card interactive home-live-card' },
        el('div', { class: 'row-between' },
          el('span', { class: 'badge live' }, `${t('pub.liveNow')} · ${t('pub.court')} ${lm.court}`),
          el('span', { class: 'label muted' }, lm.tourneyName)
        ),
        el('div', { class: 'home-live-scoreline' },
          el('span', {}, lm.aName),
          el('span', { class: 'row' },
            el('span', { class: 'badge completed' }, `S:${lm.aSets || 0}`),
            el('span', { class: 'score-pill-dyn', style: { background: bgA, color: getContrastColor(bgA) } }, String(lm.aPts ?? 0))
          )
        ),
        el('div', { class: 'home-live-scoreline' },
          el('span', {}, lm.bName),
          el('span', { class: 'row' },
            el('span', { class: 'badge completed' }, `S:${lm.bSets || 0}`),
            el('span', { class: 'score-pill-dyn', style: { background: bgB, color: getContrastColor(bgB) } }, String(lm.bPts ?? 0))
          )
        )
      ));
    }
    liveMatchesHost.append(el('h2', {}, t('home.liveMatchesTitle')), grid);
  }

  function renderSkeletons() {
    clearNode(listHost);
    listHost.appendChild(el('div', { class: 'grid-3' },
      el('div', { class: 'skeleton', style: { height: '160px' } }),
      el('div', { class: 'skeleton', style: { height: '160px' } }),
      el('div', { class: 'skeleton', style: { height: '160px' } })
    ));
  }

  function renderSection(title, badgeClass, items) {
    if (!items.length) return null;
    const grid = el('div', { class: 'grid-3' });
    for (const item of items) {
      const posterSlot = el('div');
      // Always prefer tiny <35KB thumbRef on Homepage to protect Spark 10GB/mo bandwidth!
      const refToLoad = item.thumbRef || item.posterRef;
      if (refToLoad) {
        resolveImageRef(item.id, refToLoad).then((src) => {
          if (destroyed || !src) return;
          const img = safeImg(src, { alt: item.name, className: 'tourney-card-poster' });
          if (img) posterSlot.appendChild(img);
        });
      }
      grid.appendChild(el('a', {
        href: `#/t/${encodeURIComponent(item.slug)}`,
        class: 'card interactive tourney-card',
        style: { '--t-accent': item.accentColor || 'var(--md-primary)' }
      },
        posterSlot,
        el('div', { class: 'row-between' },
          el('span', { class: `badge ${badgeClass}` }, title),
          item.dates ? el('span', { class: 'label muted' }, item.dates) : null
        ),
        el('h3', {}, item.name),
        item.venue ? el('p', { class: 'muted' }, item.venue) : null
      ));
    }
    return el('div', { class: 'stack-sm' }, el('h3', {}, title), grid);
  }

  function renderList() {
    clearNode(listHost);
    const filtered = allItems.filter((item) => {
      if (!item) return false;
      // Hide unapproved, pending_approval, draft, and archived tournaments from public homepage
      if (item.status === 'pending_approval' || item.status === 'draft' || item.status === 'archived') return false;
      if (item.approved === false) return false;
      if (!query) return true;
      return `${item.name} ${item.venue || ''} ${item.slug}`.toLowerCase().includes(query);
    });

    if (!filtered.length) {
      listHost.appendChild(emptyState({
        title: t('pub.directoryEmpty'),
        subtitle: query ? 'Try clearing your search filter.' : 'Start your own local volleyball tournament page for free right now.',
        actionLabel: query ? '' : t('home.createTournament'),
        onAction: query ? null : () => { window.location.hash = '#/create'; }
      }));
      return;
    }

    const live = filtered.filter((i) => i.status === 'live');
    const upcoming = filtered.filter((i) => i.status === 'upcoming');
    const completed = filtered.filter((i) => i.status === 'completed');

    const s1 = renderSection(t('home.ongoingTournaments'), 'live', live);
    const s2 = renderSection(t('pub.upcoming'), 'upcoming', upcoming);
    const s3 = renderSection(t('pub.completed'), 'completed', completed);
    if (s1) listHost.appendChild(s1);
    if (s2) listHost.appendChild(s2);
    if (s3) listHost.appendChild(s3);
  }

  async function scanOngoingLiveMatches(liveTourneys) {
    const found = [];
    await Promise.all(liveTourneys.slice(0, 8).map(async (tr) => {
      try {
        const res = await fetchRestNode(`pub/${tr.id}/live`);
        const liveMap = res.data || {};
        for (const [courtId, st] of Object.entries(liveMap)) {
          if (st && st.st && st.st !== 'idle') {
            found.push({ tid: tr.id, slug: tr.slug, tourneyName: tr.name, court: courtId, ...st });
          }
        }
      } catch { /* ignore */ }
    }));
    if (destroyed) return;
    liveMatches = found;
    renderLiveMatches();
  }

  renderSkeletons();
  fetchColdNode('pub/index', { ttlMs: 30000 })
    .then((raw) => {
      if (destroyed) return;
      allItems = raw ? Object.entries(raw).map(([id, v]) => ({ id, ...v })) : [];
      renderList();
      const activeCandidates = allItems.filter((i) => i && (i.status === 'live' || i.status === 'upcoming') && i.approved !== false);
      if (activeCandidates.length) scanOngoingLiveMatches(activeCandidates);
    })
    .catch((err) => {
      if (destroyed) return;
      clearNode(listHost);
      listHost.appendChild(emptyState({
        title: 'Could not load tournaments',
        subtitle: err?.message || 'Check your internet connection.',
        actionLabel: t('app.retry'),
        onAction: () => mountDirectoryView(container)
      }));
    });

  return () => { destroyed = true; };
}
