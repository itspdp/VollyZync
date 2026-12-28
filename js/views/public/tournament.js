/**
 * Public Tournament Page (#/t/<slug>[/results|table|fixtures|info]).
 * - Preview banner if pending Admin approval (visible to owner/admin)
 * - Public 3 Committee Contacts (WhatsApp + Call buttons) & 1000-char Description
 * - Self-service "Apply as Scorer" card (approved by tournament Organiser or Admin)
 * - Bottom "Create Your Own Tournament FREE" promotional CTA card
 */
import { el, clearNode, safeImg, safeUrl, m3Icon, buildWhatsappUrl, sanitizePhoneDigits, copyText } from '../../core/dom.js';
import { resolveImageRef } from '../../core/media.js';
import { t, getLang } from '../../core/i18n.js';
import { fetchColdNode, fetchRestNode, subscribeLiveNode } from '../../core/transport.js';
import { session, dbSet, dbWatch, signInWithGoogle } from '../../core/firebase.js';
import { computeStandings } from '../../engine/engine.js';
import { emptyState, showSnackbar, openSupportCard, openModal } from '../../core/ui.js';
import { createLiveHero } from './live-hero.js';
import { navigate } from '../../core/router.js';

export function buildFreePromoBanner() {
  return el('section', { class: 'free-promo-banner', 'aria-label': 'Create your own free tournament' },
    el('div', { class: 'stack-sm', style: { maxWidth: '580px' } },
      el('div', {}, el('span', { class: 'badge success' }, t('home.freeBadge'))),
      el('h3', {}, t('pub.freePromoTitle')),
      el('p', {}, t('pub.freePromoDesc'))
    ),
    el('div', { class: 'btn-row' },
      el('a', { class: 'btn filled', href: '#/create' }, m3Icon('plus'), t('pub.freePromoCta')),
      el('button', { type: 'button', class: 'btn outlined', onClick: () => openSupportCard() }, t('pub.contactSupport'))
    )
  );
}

export function mountTournamentView(container, { slug, tab = 'live', siteSettings }) {
  clearNode(container);
  let destroyed = false;
  let unsubLive = null;
  let unsubReq = null;
  let heroCtrl = null;
  let tid = null;
  let lastColdVer = null;
  let lastPromoTs = 0;
  let promoCheckTimer = null;
  let showCompletedFixtures = false;
  let myScorerReq = null;

  const state = { meta: null, teams: [], groups: [], fixtures: [], results: [], adjustments: [], promo: null, layout: null };

  const root = el('div', { class: 'stack' });
  const pendingHost = el('div');
  const topHeader = el('div', { class: 'row-between' });
  const posterHost = el('div');
  const tickerHost = el('div');
  const msgHost = el('div');
  const heroHost = el('div');
  const tabBar = el('div', { class: 'tab-strip', role: 'tablist' });
  const tabContent = el('div', { class: 'stack' });
  const sponsorHost = el('div');
  const freePromoHost = el('div', {}, buildFreePromoBanner());

  root.append(pendingHost, topHeader, posterHost, tickerHost, msgHost, heroHost, tabBar, tabContent, sponsorHost, freePromoHost);
  container.appendChild(root);

  const tabs = [
    { id: 'live', label: t('nav.results') },
    { id: 'table', label: t('nav.table') },
    { id: 'fixtures', label: t('nav.fixtures') },
    { id: 'info', label: t('nav.info') }
  ];
  const explicitTab = ['results', 'table', 'fixtures', 'info'].includes(tab);
  let smartDefaultApplied = explicitTab;
  let activeTab = explicitTab ? (tab === 'results' ? 'live' : tab) : 'live';

  function renderTabs() {
    clearNode(tabBar);
    for (const item of tabs) {
      tabBar.appendChild(el('button', {
        type: 'button', role: 'tab', 'aria-selected': String(item.id === activeTab),
        onClick: () => {
          activeTab = item.id;
          const sub = item.id === 'live' ? '' : `/${item.id}`;
          window.history.replaceState(null, '', `#/t/${encodeURIComponent(slug)}${sub}`);
          renderTabs();
          renderTabContent();
          if (tid) loadColdBundle(false);
        }
      }, item.label));
    }
  }

  const teamName = (id) => state.teams.find((tm) => tm.id === id)?.name || id;
  const teamObj = (id) => state.teams.find((tm) => tm.id === id) || { name: id, color: '#1B6B52', short: '?' };

  const PENDING_APPLY_KEY = 'vz_pending_scorer_apply';

  function openApplyScorerModal() {
    if (!session.user) {
      try { sessionStorage.setItem(PENDING_APPLY_KEY, slug); } catch { /* ignore */ }
      signInWithGoogle().catch((err) => {
        try { sessionStorage.removeItem(PENDING_APPLY_KEY); } catch { /* ignore */ }
        showSnackbar(err?.message || 'Sign-in cancelled.');
      });
      return;
    }
    const nameIn = el('input', { type: 'text', maxLength: 40, value: (session.profile?.displayName || session.user.displayName || '').slice(0, 40), placeholder: 'Your full name' });
    const noteIn = el('input', { type: 'text', maxLength: 160, placeholder: 'Optional note (e.g. Court 1 scorer / Phone)' });

    openModal({
      title: t('pub.applyScorerTitle'),
      body: el('div', { class: 'stack-sm' },
        el('p', { class: 'muted' }, t('pub.applyScorerDesc')),
        el('div', { class: 'field' }, el('label', {}, t('auth.displayName')), nameIn),
        el('div', { class: 'field' }, el('label', {}, 'Short Note (optional)'), noteIn)
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('pub.applyScorerBtn'), variant: 'filled',
          onClick: async (d) => {
            const dn = nameIn.value.trim();
            if (dn.length < 2) { showSnackbar('Enter your name (at least 2 chars).'); return; }
            try {
              await dbSet(`scorerRequests/${tid}/${session.user.uid}`, {
                displayName: dn,
                note: noteIn.value.trim().slice(0, 160),
                status: 'pending',
                requestedAt: Date.now()
              });
              showSnackbar(t('pub.applyPending'));
              d.close();
            } catch (err) {
              showSnackbar(err?.message || 'Could not submit scorer application.');
            }
          }
        }
      ]
    });
  }

  function renderPromoHeader() {
    clearNode(tickerHost); clearNode(msgHost); clearNode(sponsorHost);
    const p = state.promo;
    if (!p) return;

    if (!p.hiddenByAdmin?.ticker) {
      const lines = (Array.isArray(p.ticker) ? p.ticker : Object.values(p.ticker || {})).filter((x) => x && x.enabled && x.text).map((x) => x.text);
      if (lines.length) tickerHost.appendChild(el('div', { class: 'ticker-bar' }, el('div', { class: 'ticker-track' }, lines.join('   •   '))));
    }

    if (!p.hiddenByAdmin?.message && p.message && (p.message.title || p.message.body)) {
      const btnHref = safeUrl(p.message.btnUrl);
      msgHost.appendChild(el('div', { class: 'card tonal stack-sm' },
        p.message.title ? el('h3', {}, p.message.title) : null,
        p.message.body ? el('p', {}, p.message.body) : null,
        btnHref ? el('div', {}, el('a', { class: 'btn filled sm', href: btnHref, target: '_blank', rel: 'noopener noreferrer' }, p.message.btnLabel || 'Open')) : null
      ));
    }

    const sections = Array.isArray(state.layout?.sections) ? state.layout.sections : [];
    const sponsorSec = sections.find((s) => s.type === 'sponsors' && s.enabled);
    if (sponsorSec && Array.isArray(sponsorSec.items) && sponsorSec.items.length) {
      const strip = el('div', { class: 'row', style: { justifyContent: 'center', gap: '18px' } });
      for (const sp of sponsorSec.items) {
        const img = safeImg(sp.logoUrl, { alt: sp.name || 'Sponsor' });
        if (img) { img.style.maxHeight = '52px'; img.style.objectFit = 'contain'; strip.appendChild(img); }
        else if (sp.name) strip.appendChild(el('span', { class: 'badge' }, sp.name));
      }
      sponsorHost.appendChild(el('section', { class: 'card tonal stack-sm' }, el('div', { class: 'label muted', style: { textAlign: 'center' } }, t('pub.sponsors')), strip));
    }
  }

  function renderResultsTab() {
    if (!state.results.length) {
      tabContent.appendChild(emptyState({ title: t('pub.noResults'), subtitle: 'Finished matches appear here immediately.' }));
      return;
    }
    const sorted = [...state.results].sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
    const grid = el('div', { class: 'grid-2' });
    for (const r of sorted) {
      const tA = teamObj(r.aId), tB = teamObj(r.bId);
      const setsStr = (r.sets || []).map((s) => `${s.a}–${s.b}`).join(', ');
      const matchHref = `#/t/${encodeURIComponent(slug)}/match/${encodeURIComponent(r.fixId || r.id)}`;
      grid.appendChild(el('a', { href: matchHref, class: 'card interactive stack-sm', style: { textDecoration: 'none', color: 'inherit' } },
        el('div', { class: 'row-between' }, el('span', { class: 'badge completed' }, r.round || r.label || `${t('pub.court')} ${r.court || '1'}`), el('strong', { style: { fontSize: '1.25rem' } }, `${r.setsA} – ${r.setsB}`)),
        el('div', { class: 'row-between' }, el('span', { class: 'row' }, el('span', { class: 'team-dot', style: { background: tA.color } }), el('strong', {}, tA.name)), r.winnerId === r.aId ? el('span', { class: 'badge success' }, 'WIN') : null),
        el('div', { class: 'row-between' }, el('span', { class: 'row' }, el('span', { class: 'team-dot', style: { background: tB.color } }), el('strong', {}, tB.name)), r.winnerId === r.bId ? el('span', { class: 'badge success' }, 'WIN') : null),
        setsStr ? el('div', { class: 'label muted' }, `${t('pub.sets')}: ${setsStr}`) : null
      ));
    }
    tabContent.appendChild(grid);
  }

  function renderStandingsTableCard(title, rows) {
    const tbody = el('tbody');
    const notes = [];
    for (const r of rows) {
      if (r.adjReasons.length) notes.push(`${r.name}: ${r.adjReasons.join('; ')}`);
      tbody.appendChild(el('tr', {},
        el('td', {}, String(r.rank)),
        el('td', {}, el('span', { class: 'row' }, el('span', { class: 'team-dot', style: { background: r.color } }), el('strong', {}, r.name))),
        el('td', { class: 'num' }, String(r.played)),
        el('td', { class: 'num' }, String(r.won)),
        el('td', { class: 'num' }, String(r.lost)),
        el('td', { class: 'num' }, `${r.setsWon}:${r.setsLost}`),
        el('td', { class: 'num' }, `${r.ptsFor}:${r.ptsAgainst}`),
        el('td', { class: 'num' }, el('strong', {}, String(r.points)))
      ));
    }
    return el('div', { class: 'stack-sm' },
      el('h2', {}, title),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'm3-table' },
          el('thead', {}, el('tr', {}, el('th', {}, '#'), el('th', {}, 'Team'), el('th', { class: 'num' }, 'P'), el('th', { class: 'num' }, 'W'), el('th', { class: 'num' }, 'L'), el('th', { class: 'num' }, 'Sets'), el('th', { class: 'num' }, 'Pts+/-'), el('th', { class: 'num' }, 'Pts'))),
          tbody
        )
      ),
      notes.length ? el('div', { class: 'label muted' }, `${t('pub.adjustmentsNote')}: ${notes.join(' | ')}`) : null
    );
  }

  function renderTableTab() {
    if (!state.teams.length) { tabContent.appendChild(emptyState({ title: 'No teams registered yet' })); return; }
    if (!state.groups.length || state.meta?.useGroups === false) {
      const rows = computeStandings({ teams: state.teams, results: state.results, adjustments: state.adjustments, pointsSystem: state.meta?.pointsSystem, tieBreakers: state.meta?.tieBreakers, groupId: null });
      tabContent.appendChild(renderStandingsTableCard(t('nav.table'), rows));
      return;
    }
    const sortedGroups = [...state.groups].sort((a, b) => (a.order || 0) - (b.order || 0));
    let any = false;
    for (const grp of sortedGroups) {
      const rows = computeStandings({ teams: state.teams, results: state.results, adjustments: state.adjustments, pointsSystem: state.meta?.pointsSystem, tieBreakers: state.meta?.tieBreakers, groupId: grp.id });
      if (!rows.length) continue;
      any = true;
      tabContent.appendChild(renderStandingsTableCard(grp.name, rows));
    }
    const unassigned = state.teams.filter((tm) => !tm.groupId);
    if (unassigned.length || !any) {
      const rows = computeStandings({ teams: unassigned.length ? unassigned : state.teams, results: state.results, adjustments: state.adjustments, pointsSystem: state.meta?.pointsSystem, tieBreakers: state.meta?.tieBreakers, groupId: null });
      tabContent.appendChild(renderStandingsTableCard(any ? 'Open / Unassigned' : t('nav.table'), rows));
    }
  }

  function renderFixturesTab() {
    const toggleBtn = el('button', { type: 'button', class: 'chip outlined', 'aria-pressed': String(showCompletedFixtures), onClick: () => { showCompletedFixtures = !showCompletedFixtures; renderTabContent(); } }, t('pub.showCompleted'));
    const list = [...state.fixtures].filter((f) => showCompletedFixtures || f.status !== 'done').sort((a, b) => (a.order || 0) - (b.order || 0));
    tabContent.appendChild(el('div', { class: 'row-between' }, el('h2', {}, t('nav.fixtures')), toggleBtn));
    if (!list.length) { tabContent.appendChild(emptyState({ title: t('pub.noFixtures') })); return; }

    const grid = el('div', { class: 'grid-2' });
    for (const f of list) {
      const badgeCls = f.status === 'live' ? 'live' : (f.status === 'done' ? 'completed' : 'upcoming');
      const matchHref = `#/t/${encodeURIComponent(slug)}/match/${encodeURIComponent(f.id)}`;
      const fullMatchUrl = `${window.location.origin}${window.location.pathname}${matchHref}`;
      const schedText = [f.scheduledDate, f.scheduledTime].filter(Boolean).join(' · ') || t('pub.timeTbd');
      grid.appendChild(el('article', { class: 'card stack-sm' },
        el('div', { class: 'row-between' }, el('span', { class: `badge ${badgeCls}` }, f.status.toUpperCase()), el('span', { class: 'label muted' }, `${f.round || ''} · ${schedText}`)),
        el('a', { href: matchHref, style: { textDecoration: 'none', color: 'inherit' } }, el('h3', {}, `${teamName(f.aId)}  vs  ${teamName(f.bId)}`)),
        el('div', { class: 'row-between' },
          el('span', { class: 'label muted' }, `${f.label || ''} · ${t('pub.court')} ${f.court || '1'}`),
          el('div', { class: 'row' },
            el('a', { class: 'btn tonal sm', href: matchHref }, t('app.openMatch')),
            el('button', { type: 'button', class: 'icon-btn tonal', 'aria-label': t('app.copyMatchLink'), onClick: async () => { const ok = await copyText(fullMatchUrl); showSnackbar(ok ? t('app.copied') : fullMatchUrl); } }, m3Icon('link'))
          )
        )
      ));
    }
    tabContent.appendChild(grid);
  }

  function renderInfoTab() {
    const m = state.meta || {};
    const lang = getLang();
    const desc = m.description || (lang === 'hi' ? (m.aboutHi || m.aboutEn || '') : (m.aboutEn || m.aboutHi || ''));
    const mapHref = safeUrl(m.mapUrl);

    tabContent.appendChild(el('section', { class: 'card stack-sm' },
      el('h2', {}, t('pub.aboutRules')),
      m.venue ? el('p', {}, el('strong', {}, `${t('pub.venue')}: `), m.venue) : null,
      (m.startDate || m.endDate) ? el('p', { class: 'muted' }, `${m.startDate || ''} ${m.endDate ? '— ' + m.endDate : ''}`) : null,
      mapHref ? el('div', {}, el('a', { class: 'btn tonal sm', href: mapHref, target: '_blank', rel: 'noopener noreferrer' }, t('pub.openMap'))) : null,
      desc ? el('p', { style: { whiteSpace: 'pre-line', marginTop: '8px' } }, desc) : null,
      m.defaultRules ? el('p', { class: 'label muted' }, `Best of ${m.defaultRules.totalSets} sets · ${m.defaultRules.regularPoints} pts (Deciding: ${m.defaultRules.decidingPoints})`) : null
    ));

    // Public 3 Committee Contacts (WhatsApp + Call buttons)
    const contacts = Array.isArray(m.contacts) ? m.contacts.filter((c) => c && (c.name || c.phone)) : [];
    if (contacts.length) {
      const cGrid = el('div', { class: 'grid-3' });
      contacts.forEach((c, idx) => {
        const digits = sanitizePhoneDigits(c.phone);
        const telHref = digits ? `tel:${digits.length === 10 ? '+91' + digits : '+' + digits}` : '';
        const waHref = (idx === 0 || c.role === 'whatsapp') && digits ? buildWhatsappUrl(digits, `Hello ${c.name}, enquiry regarding ${m.name}`) : '';
        cGrid.appendChild(el('div', { class: 'committee-card' },
          el('span', { class: `badge ${idx === 0 ? 'success' : 'upcoming'}` }, idx === 0 ? 'Primary WhatsApp' : `Committee #${idx + 1}`),
          el('strong', {}, c.name || 'Committee Member'),
          el('span', { class: 'label muted' }, c.phone || ''),
          el('div', { class: 'btn-row' },
            waHref ? el('a', { class: 'btn whatsapp sm', href: waHref, target: '_blank', rel: 'noopener noreferrer' }, t('pub.whatsapp')) : null,
            telHref ? el('a', { class: 'btn tonal sm', href: telHref }, m3Icon('phone'), t('pub.call')) : null
          )
        ));
      });
      tabContent.appendChild(el('section', { class: 'card stack-sm' }, el('h2', {}, t('pub.committeeTitle')), cGrid));
    }

    // Volunteer / Apply as Scorer Card
    const isAlreadyScorer = Boolean(session.isAdmin || (tid && (session.memberships?.[tid]?.scorer || session.memberships?.[tid]?.owner)));
    const scorerCard = el('section', { class: 'card tonal stack-sm' }, el('h3', {}, t('pub.applyScorerTitle')));
    if (isAlreadyScorer) {
      scorerCard.append(
        el('p', {}, t('pub.applyApproved')),
        el('div', {}, el('a', { class: 'btn filled sm', href: `#/scorer/${encodeURIComponent(tid)}` }, t('home.openScorer')))
      );
    } else if (myScorerReq?.status === 'pending') {
      scorerCard.append(el('span', { class: 'badge warning' }, 'PENDING'), el('p', {}, t('pub.applyPending')));
    } else if (myScorerReq?.status === 'rejected') {
      scorerCard.append(el('span', { class: 'badge error' }, 'REJECTED'), el('p', {}, t('pub.applyRejected')));
    } else {
      scorerCard.append(
        el('p', { class: 'muted' }, t('pub.applyScorerDesc')),
        el('div', {}, el('button', { type: 'button', class: 'btn filled sm', onClick: openApplyScorerModal }, t('pub.applyScorerBtn')))
      );
    }
    tabContent.appendChild(scorerCard);

    // Prizes
    const prizes = (!state.promo?.hiddenByAdmin?.prizes && state.promo?.prizes)
      ? (Array.isArray(state.promo.prizes) ? state.promo.prizes : Object.values(state.promo.prizes)) : [];
    if (prizes.length) {
      const grid = el('div', { class: 'grid-3' });
      for (const pz of prizes) {
        const card = el('div', { class: 'card tonal stack-sm' });
        const imgSlot = el('div');
        if (pz.imageUrl) {
          resolveImageRef(tid, pz.imageUrl).then((src) => {
            if (destroyed || !src) return;
            const img = safeImg(src, { alt: pz.rank || 'Prize' });
            if (img) { img.style.width = '100%'; img.style.aspectRatio = '16/9'; img.style.objectFit = 'cover'; img.style.borderRadius = '12px'; imgSlot.appendChild(img); }
          });
        }
        card.append(imgSlot, el('span', { class: 'badge upcoming' }, pz.rank || ''), el('h3', {}, pz.prize || ''), pz.sponsor ? el('p', { class: 'label muted' }, pz.sponsor) : null);
        grid.appendChild(card);
      }
      tabContent.appendChild(el('div', { class: 'stack-sm' }, el('h2', {}, t('pub.prizes')), grid));
    }
  }

  function renderTabContent() {
    clearNode(tabContent);
    if (activeTab === 'live') renderResultsTab();
    else if (activeTab === 'table') renderTableTab();
    else if (activeTab === 'fixtures') renderFixturesTab();
    else renderInfoTab();
  }

  async function loadColdBundle(force = false) {
    if (!tid || destroyed) return;
    const opts = { force, coldVer: lastColdVer, ttlMs: 90000 };
    const [meta, teams, groups, fixtures, results, adjustments, promo, layout] = await Promise.all([
      fetchColdNode(`pub/${tid}/meta`, opts),
      fetchColdNode(`pub/${tid}/teams`, opts),
      fetchColdNode(`pub/${tid}/groups`, opts),
      fetchColdNode(`pub/${tid}/fixtures`, opts),
      fetchColdNode(`pub/${tid}/results`, opts),
      fetchColdNode(`pub/${tid}/adjustments`, opts),
      fetchColdNode(`pub/${tid}/promo`, opts),
      fetchColdNode(`pub/${tid}/layout`, opts)
    ]);
    if (destroyed) return;

    state.meta = meta;
    state.teams = teams ? Object.entries(teams).map(([id, v]) => ({ id, ...v })) : [];
    state.groups = groups ? Object.entries(groups).map(([id, v]) => ({ id, ...v })) : [];
    state.fixtures = fixtures ? Object.entries(fixtures).map(([id, v]) => ({ id, ...v })) : [];
    state.results = results ? Object.entries(results).map(([id, v]) => ({ id, ...v })) : [];
    state.adjustments = adjustments ? Object.entries(adjustments).map(([id, v]) => ({ id, ...v })) : [];
    state.promo = promo;
    state.layout = layout;

    clearNode(pendingHost);
    if (meta && (meta.status === 'pending_approval' || meta.approved === false)) {
      pendingHost.appendChild(el('div', { class: 'status-banner warning', style: { borderRadius: 'var(--radius-lg)' } },
        el('span', {}, t('pub.pendingBanner')),
        session.isAdmin ? el('a', { class: 'btn filled sm', href: `#/admin/tournaments?review=${encodeURIComponent(tid)}` }, 'Review & Approve') : null
      ));
    }

    const isOwner = Boolean(session.user && meta?.ownerUid === session.user.uid);
    const isScorer = Boolean(session.isAdmin || isOwner || session.memberships?.[tid]?.scorer);

    clearNode(topHeader);
    topHeader.append(
      el('div', {},
        el('h1', {}, meta?.name || slug),
        meta?.venue ? el('p', { class: 'muted' }, meta.venue) : null
      ),
      el('div', { class: 'btn-row' },
        !isScorer ? el('button', { type: 'button', class: 'btn outlined sm', onClick: openApplyScorerModal }, t('pub.applyScorerBtn')) : null,
        isOwner ? el('a', { class: 'btn tonal sm', href: `#/organiser/${encodeURIComponent(tid)}/details` }, 'Manage') : null,
        el('button', {
          type: 'button', class: 'btn tonal sm',
          onClick: async () => {
            const url = window.location.href;
            if (navigator.share) { try { await navigator.share({ title: meta?.name || 'VollyZync', url }); return; } catch { /* cancel */ } }
            const ok = await copyText(url); showSnackbar(ok ? t('app.copied') : url);
          }
        }, m3Icon('share'), t('app.share'))
      )
    );

    clearNode(posterHost);
    if (meta?.posterRef) {
      resolveImageRef(tid, meta.posterRef).then((src) => {
        if (destroyed || !src) return;
        const img = safeImg(src, { alt: `${meta.name} poster`, className: 'poster-banner' });
        if (img) posterHost.appendChild(img);
      });
    }

    const courts = Array.isArray(meta?.courts) && meta.courts.length ? meta.courts.map(String) : ['1'];
    if (!smartDefaultApplied) {
      smartDefaultApplied = true;
      if (state.results.length === 0) {
        if (state.fixtures.some((f) => f.status !== 'done')) activeTab = 'fixtures';
        else if (state.teams.length > 0) activeTab = 'table';
      }
    }
    heroCtrl?.update({ tid, tournamentName: meta?.name || slug, promo, courts });
    renderPromoHeader();
    renderTabs();
    renderTabContent();
  }

  heroHost.appendChild(el('div', { class: 'skeleton', style: { height: '220px' } }));
  fetchColdNode(`pub/slugs/${slug}`, { ttlMs: 120000 })
    .then(async (resolvedTid) => {
      if (destroyed) return;
      if (!resolvedTid) {
        clearNode(root);
        root.appendChild(emptyState({ title: 'Tournament not found', subtitle: `No tournament exists for "${slug}".`, actionLabel: t('nav.tournaments'), onAction: () => navigate('#/') }));
        return;
      }
      tid = resolvedTid;
      heroCtrl = createLiveHero(heroHost, { tid, slug, courts: ['1'] });
      await loadColdBundle(false);

      if (session.user) {
        try {
          if (sessionStorage.getItem(PENDING_APPLY_KEY) === slug) {
            sessionStorage.removeItem(PENDING_APPLY_KEY);
            const alreadyScorer = Boolean(session.isAdmin || session.memberships?.[tid]?.scorer || session.memberships?.[tid]?.owner);
            if (!alreadyScorer) setTimeout(() => { if (!destroyed) openApplyScorerModal(); }, 150);
          }
        } catch { /* ignore */ }
        unsubReq = dbWatch(`scorerRequests/${tid}/${session.user.uid}`, (val) => {
          if (destroyed) return;
          myScorerReq = val;
          if (activeTab === 'info') renderTabContent();
        });
      }

      lastPromoTs = Number(state.promo?.updatedAt || 0);
      promoCheckTimer = setInterval(async () => {
        if (destroyed || document.visibilityState === 'hidden' || !tid) return;
        try {
          const r = await fetchRestNode(`pub/${tid}/promo/updatedAt`);
          const ts = Number(r.data || 0);
          if (ts > lastPromoTs) {
            lastPromoTs = ts;
            const nextPromo = await fetchColdNode(`pub/${tid}/promo`, { force: true });
            if (!destroyed) {
              state.promo = nextPromo;
              heroCtrl?.update({ promo: nextPromo });
              renderPromoHeader();
            }
          }
        } catch { /* ignore */ }
      }, 25000);

      const mode = siteSettings?.transportMode === 'realtime-first' ? 'realtime-first' : 'spark-hybrid';
      unsubLive = subscribeLiveNode(`pub/${tid}/live`, {
        mode,
        pollLiveMs: siteSettings?.pollLiveMs || 5000,
        pollPausedMs: siteSettings?.pollPausedMs || 15000,
        pollIdleMs: siteSettings?.pollIdleMs || 60000,
        onData: (liveMap, transportInfo) => {
          if (destroyed) return;
          heroCtrl?.update({ tid, liveMap, transportInfo });
          const maxVer = Object.values(liveMap || {}).reduce((m, c) => Math.max(m, Number(c?.coldVer || 0)), 0);
          if (lastColdVer !== null && maxVer > lastColdVer) { lastColdVer = maxVer; loadColdBundle(true); }
          else if (lastColdVer === null) lastColdVer = maxVer;
        }
      });
    })
    .catch((err) => {
      clearNode(root);
      root.appendChild(emptyState({ title: 'Unable to open tournament', subtitle: err?.message || 'Network error.', actionLabel: t('app.retry'), onAction: () => mountTournamentView(container, { slug, tab, siteSettings }) }));
    });

  return () => {
    destroyed = true;
    clearInterval(promoCheckTimer);
    if (unsubLive) unsubLive();
    if (unsubReq) unsubReq();
    if (heroCtrl) heroCtrl.destroy();
  };
}
