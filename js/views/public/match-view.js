/**
 * Dedicated Individual Match URL Page (#/t/<slug>/match/<matchId>)
 * Works seamlessly whether <matchId> is:
 * - A fixture ID (fx_...) -> shows Upcoming card, Live Scoreboard, or Final Result automatically
 * - A result ID (res_...) -> shows full set-by-set official scorecard
 * - A court key (court-1) -> shows live scoreboard for that court
 * Includes direct Copy Link, Native Share, and scannable QR code.
 */
import { el, clearNode, m3Icon, getContrastColor, buildScoreShareUrl } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { fetchColdNode, subscribeLiveNode } from '../../core/transport.js';
import { emptyState, showSnackbar, openModal } from '../../core/ui.js';
import { createQrSvg } from '../../core/qr.js';
import { createLiveHero } from './live-hero.js';
import { buildFreePromoBanner } from './tournament.js';
import { navigate } from '../../core/router.js';

export function mountMatchView(container, { slug, matchId, siteSettings }) {
  clearNode(container);
  let destroyed = false;
  let unsubLive = null;
  let heroCtrl = null;

  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  (async () => {
    root.appendChild(el('div', { class: 'skeleton', style: { height: '240px' } }));
    const tid = await fetchColdNode(`pub/slugs/${slug}`, { ttlMs: 120000 }).catch(() => null);
    if (destroyed) return;
    if (!tid) {
      clearNode(root);
      root.appendChild(emptyState({ title: 'Tournament not found', actionLabel: t('nav.tournaments'), onAction: () => navigate('#/') }));
      return;
    }

    const [meta, teamsRaw, fixRaw, resRaw, promo] = await Promise.all([
      fetchColdNode(`pub/${tid}/meta`, { ttlMs: 60000 }),
      fetchColdNode(`pub/${tid}/teams`, { ttlMs: 60000 }),
      fetchColdNode(`pub/${tid}/fixtures`, { ttlMs: 60000 }),
      fetchColdNode(`pub/${tid}/results`, { ttlMs: 60000 }),
      fetchColdNode(`pub/${tid}/promo`, { ttlMs: 60000 })
    ]);
    if (destroyed) return;

    const teams = teamsRaw || {};
    const fixtures = fixRaw || {};
    const results = resRaw || {};

    const matchUrl = window.location.href;
    const waBtn = el('a', {
      class: 'btn whatsapp sm',
      href: `https://wa.me/?text=${encodeURIComponent(matchUrl)}`,
      target: '_blank',
      rel: 'noopener noreferrer'
    }, '💬 ', t('app.shareWa'));

    const shareBar = el('div', { class: 'row-between' },
      el('a', { class: 'btn tonal sm', href: `#/t/${encodeURIComponent(slug)}` }, '← ', t('pub.backToTournament')),
      el('div', { class: 'btn-row' },
        waBtn,
        el('button', {
          type: 'button', class: 'btn tonal sm',
          onClick: async () => {
            try { await navigator.clipboard.writeText(matchUrl); showSnackbar(t('app.copied')); } catch { showSnackbar(matchUrl); }
          }
        }, m3Icon('link'), t('app.copyMatchLink')),
        el('button', {
          type: 'button', class: 'btn outlined sm',
          onClick: () => {
            openModal({
              title: t('pub.matchPageTitle'),
              body: el('div', { class: 'stack', style: { alignItems: 'center', textAlign: 'center' } },
                el('div', { class: 'qr-box' }, createQrSvg(matchUrl, 220)),
                el('p', { class: 'label muted', style: { wordBreak: 'break-all' } }, matchUrl)
              )
            });
          }
        }, 'QR')
      )
    );

    clearNode(root);
    root.append(
      shareBar,
      el('div', {},
        el('h1', {}, meta?.name || slug),
        el('p', { class: 'muted' }, t('pub.matchPageTitle'))
      )
    );

    const bodyHost = el('div', { class: 'stack' });
    root.append(bodyHost, buildFreePromoBanner());

    // Case 1: Completed Result directly or linked from fixture
    const fixture = fixtures[matchId] || null;
    const linkedResult = results[matchId] || (fixture?.resultId ? results[fixture.resultId] : null);

    if (linkedResult) {
      const tA = teams[linkedResult.aId] || { name: linkedResult.aName || linkedResult.aId, color: '#1B6B52' };
      const tB = teams[linkedResult.bId] || { name: linkedResult.bName || linkedResult.bId, color: '#1D4ED8' };
      const winName = linkedResult.winnerId === linkedResult.aId ? tA.name : tB.name;
      waBtn.setAttribute('href', buildScoreShareUrl({
        tournamentName: meta?.name || slug,
        aName: tA.name, bName: tB.name, aPts: linkedResult.setsA, bPts: linkedResult.setsB,
        setsA: linkedResult.setsA, setsB: linkedResult.setsB, hist: linkedResult.sets || [],
        statusLabel: 'FINAL', matchUrl
      }));

      bodyHost.appendChild(el('section', { class: 'card elevated stack', style: { textAlign: 'center' } },
        el('div', { class: 'row', style: { justifyContent: 'center' } },
          el('span', { class: 'badge completed' }, linkedResult.round || linkedResult.label || t('pub.completed')),
          el('span', { class: 'badge success' }, `Winner: ${winName}`)
        ),
        el('div', { class: 'hero-board' },
          el('div', { class: 'hero-team', style: { '--team-col': tA.color, '--on-team-col': getContrastColor(tA.color) } },
            el('div', { class: 'hero-team-name' }, tA.name),
            el('div', { class: 'hero-score' }, String(linkedResult.setsA))
          ),
          el('div', { class: 'hero-vs headline-md muted' }, 'FINAL'),
          el('div', { class: 'hero-team', style: { '--team-col': tB.color, '--on-team-col': getContrastColor(tB.color) } },
            el('div', { class: 'hero-team-name' }, tB.name),
            el('div', { class: 'hero-score' }, String(linkedResult.setsB))
          )
        ),
        Array.isArray(linkedResult.sets) && linkedResult.sets.length
          ? el('div', { class: 'set-pills' }, ...linkedResult.sets.map((s, i) => el('span', { class: 'set-pill' }, `Set ${i + 1}: ${s.a} – ${s.b}`)))
          : null
      ));
      return;
    }

    // Case 2: Live Court or Fixture (subscribe to live node so scheduled fixture auto-transitions to live!)
    const targetCourt = matchId.startsWith('court-')
      ? matchId.slice(6)
      : (fixture?.court ? String(fixture.court) : null);

    const liveHost = el('div');
    const previewHost = el('div');
    bodyHost.append(liveHost, previewHost);

    if (fixture) {
      const tA = teams[fixture.aId] || { name: fixture.aId, color: '#1B6B52' };
      const tB = teams[fixture.bId] || { name: fixture.bId, color: '#1D4ED8' };
      const sched = [fixture.scheduledDate, fixture.scheduledTime].filter(Boolean).join(' · ') || t('pub.timeTbd');
      previewHost.appendChild(el('section', { class: 'card tonal stack', style: { textAlign: 'center' } },
        el('div', { class: 'row', style: { justifyContent: 'center' } },
          el('span', { class: `badge ${fixture.status === 'live' ? 'live' : 'upcoming'}` }, fixture.status.toUpperCase()),
          el('span', { class: 'badge' }, `${fixture.round || ''} · ${fixture.label || ''}`)
        ),
        el('h2', {}, `${tA.name}  vs  ${tB.name}`),
        el('p', { class: 'muted' }, `${t('pub.court')} ${fixture.court || '1'} · ${sched}`)
      ));
    } else if (!targetCourt) {
      bodyHost.appendChild(emptyState({
        title: 'Match not found',
        subtitle: 'This match link may have been removed or belongs to another tournament.',
        actionLabel: t('pub.backToTournament'),
        onAction: () => navigate(`#/t/${encodeURIComponent(slug)}`)
      }));
      return;
    }

    const mode = siteSettings?.transportMode === 'realtime-first' ? 'realtime-first' : 'spark-hybrid';
    unsubLive = subscribeLiveNode(`pub/${tid}/live`, {
      mode,
      pollLiveMs: siteSettings?.pollLiveMs || 5000,
      pollPausedMs: siteSettings?.pollPausedMs || 15000,
      pollIdleMs: siteSettings?.pollIdleMs || 60000,
      onData: (liveMap, transportInfo) => {
        if (destroyed) return;
        let matchedCourt = null;
        if (matchId.startsWith('court-')) {
          matchedCourt = matchId.slice(6);
        } else {
          for (const [cid, st] of Object.entries(liveMap || {})) {
            if (st && st.st !== 'idle' && st.fixId === matchId) {
              matchedCourt = cid;
              break;
            }
          }
        }
        if (matchedCourt && liveMap?.[matchedCourt] && liveMap[matchedCourt].st !== 'idle') {
          previewHost.hidden = true;
          if (!heroCtrl) heroCtrl = createLiveHero(liveHost, { tid, slug, tournamentName: meta?.name || slug, lockedCourt: matchedCourt });
          heroCtrl.update({ tid, tournamentName: meta?.name || slug, liveMap, promo, transportInfo });
          const st = liveMap[matchedCourt];
          waBtn.setAttribute('href', buildScoreShareUrl({
            tournamentName: meta?.name || slug,
            aName: st.aName, bName: st.bName, aPts: st.aPts, bPts: st.bPts,
            setsA: st.aSets || 0, setsB: st.bSets || 0, setNo: (st.hist?.length || 0) + 1,
            hist: st.hist || [], statusLabel: 'LIVE', matchUrl
          }));
        } else if (matchId.startsWith('court-')) {
          if (!heroCtrl) heroCtrl = createLiveHero(liveHost, { tid, slug, tournamentName: meta?.name || slug, lockedCourt: matchedCourt });
          heroCtrl.update({ tid, tournamentName: meta?.name || slug, liveMap, promo, transportInfo });
          const st = liveMap[matchedCourt];
          waBtn.setAttribute('href', buildScoreShareUrl({
            tournamentName: meta?.name || slug,
            aName: st.aName, bName: st.bName, aPts: st.aPts, bPts: st.bPts,
            setsA: st.aSets || 0, setsB: st.bSets || 0, setNo: (st.hist?.length || 0) + 1,
            hist: st.hist || [], statusLabel: 'LIVE', matchUrl
          }));
        } else {
          previewHost.hidden = false;
          clearNode(liveHost);
        }
      }
    });
  })();

  return () => {
    destroyed = true;
    if (unsubLive) unsubLive();
    if (heroCtrl) heroCtrl.destroy();
  };
}
