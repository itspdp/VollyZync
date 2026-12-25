/**
 * Public Live Scoreboard Hero Component.
 * - Uses targeted DOM patching (patchText) on 1-second timer ticks so there is ZERO flicker or focus loss
 * - Displays Scorer's live `matchNote` strip immediately
 * - Dynamic WCAG contrast text colors, Set/Match Won celebration (>= 6s), rotating Break Banners
 */
import { el, clearNode, safeImg, formatTimeRemaining, getContrastColor, m3Icon, patchText } from '../../core/dom.js';
import { resolveImageRef } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { deriveMatch } from '../../engine/engine.js';
import { announceSR, showSnackbar } from '../../core/ui.js';

export function createLiveHero(container, { tid = '', slug = '', courts = ['1'], lockedCourt = null, onSelectCourt = null } = {}) {
  let currentCourt = lockedCourt || courts[0] || '1';
  let latestLiveMap = {};
  let latestPromo = null;
  let latestTransport = { transport: 'polling', delayLabel: false };
  let bannerIdx = 0;
  let lastScoreKey = '';
  let lastStructureKey = '';
  let destroyed = false;

  // Targeted 1-second timer patcher (does NOT wipe DOM unless win banner expires!)
  const tickTimer = setInterval(() => {
    const active = latestLiveMap?.[currentCourt];
    if (!active || active.st === 'idle') return;
    if (active.toTimer?.untilTs > Date.now()) {
      patchText(container, '[data-bind="to-rem"]', formatTimeRemaining(active.toTimer.untilTs));
    }
    if (active.pause?.untilTs > Date.now()) {
      patchText(container, '[data-bind="pause-rem"]', `${active.pause.reason || t('pub.paused')} · ${formatTimeRemaining(active.pause.untilTs)}`);
    }
    if (active.winBannerAt && Date.now() - active.winBannerAt >= 7000 && container.querySelector('.celebrate-banner') && !deriveMatch(active).setWinner && !deriveMatch(active).matchWinner) {
      lastStructureKey = '';
      render();
    }
  }, 1000);

  const bannerTimer = setInterval(() => {
    const active = latestLiveMap?.[currentCourt];
    const banners = getEnabledBanners();
    if (active?.st === 'paused' && banners.length > 1) {
      bannerIdx = (bannerIdx + 1) % banners.length;
      lastStructureKey = '';
      render();
    }
  }, 8000);

  function getEnabledBanners() {
    if (!latestPromo || latestPromo.hiddenByAdmin?.banners) return [];
    const arr = Array.isArray(latestPromo.banners) ? latestPromo.banners : Object.values(latestPromo.banners || {});
    return arr.filter((b) => b && b.enabled);
  }

  function renderTimeoutDots(used, max, timerObj, teamSide) {
    const dots = el('div', { class: 'to-dots', 'aria-label': t('pub.timeout') });
    for (let i = 0; i < max; i++) dots.appendChild(el('span', { class: `to-dot ${i < used ? 'used' : ''}` }));
    if (timerObj && timerObj.team === teamSide && timerObj.untilTs > Date.now()) {
      dots.appendChild(el('span', { class: 'badge warning', 'data-bind': 'to-rem' }, formatTimeRemaining(timerObj.untilTs)));
    }
    return dots;
  }

  function render() {
    if (destroyed) return;
    const courtKeys = lockedCourt ? [lockedCourt] : (courts.length ? courts : Object.keys(latestLiveMap || { '1': null }));
    if (!courtKeys.includes(currentCourt)) currentCourt = courtKeys[0] || '1';

    const state = latestLiveMap?.[currentCourt] || null;

    if (!state || state.st === 'idle') {
      lastStructureKey = 'idle';
      clearNode(container);
      const hero = el('section', { class: 'live-hero', 'aria-label': 'Live Scoreboard' });
      hero.appendChild(el('div', { class: 'hero-meta-row' }, el('span', { class: 'badge' }, `${t('pub.court')} ${currentCourt}`)));
      hero.appendChild(el('div', { style: { textAlign: 'center', padding: '24px 8px' } }, el('p', { class: 'muted' }, t('pub.noLiveMatch'))));
      container.appendChild(hero);
      return;
    }

    const d = deriveMatch(state);
    const showRecentSetWin = Boolean(state.lastSetWin && state.winBannerAt && (Date.now() - state.winBannerAt < 7000));
    const scoreKey = `${state.aPts}-${state.bPts}-${d.setsA}-${d.setsB}`;
    const popped = Boolean(lastScoreKey && lastScoreKey !== scoreKey);
    if (popped) announceSR(`${state.aName} ${state.aPts}, ${state.bName} ${state.bPts}. Sets ${d.setsA} to ${d.setsB}.`);

    // Fast in-place patch when only score/note changed (no DOM teardown, preserves focus & images!)
    const structKey = [
      currentCourt, courtKeys.join(','), state.st, state.aId, state.bId, state.srv,
      d.setsA, d.setsB, d.setWinner, d.matchWinner, showRecentSetWin,
      d.setPoint, d.matchPoint, d.isDeuce, d.courtSwitchNow,
      state.aTo, state.bTo, Boolean(state.toTimer?.untilTs > Date.now()),
      bannerIdx, latestTransport.delayLabel, Boolean(state.matchNote)
    ].join('|');

    if (structKey === lastStructureKey && container.querySelector('[data-bind="aPts"]')) {
      patchText(container, '[data-bind="aPts"]', state.aPts);
      patchText(container, '[data-bind="bPts"]', state.bPts);
      if (state.matchNote) patchText(container, '[data-bind="matchNote"]', state.matchNote);
      if (popped) {
        const scoreEl = container.querySelector(state.srv === 'A' ? '[data-bind="aPts"]' : '[data-bind="bPts"]');
        if (scoreEl) { scoreEl.classList.remove('pop'); void scoreEl.offsetWidth; scoreEl.classList.add('pop'); }
      }
      lastScoreKey = scoreKey;
      return;
    }

    lastStructureKey = structKey;
    lastScoreKey = scoreKey;
    clearNode(container);

    const hero = el('section', { class: 'live-hero', 'aria-label': 'Live Scoreboard' });

    const topLeft = el('div', { class: 'row' });
    if (courtKeys.length > 1) {
      const seg = el('div', { class: 'tab-strip', role: 'tablist', 'aria-label': 'Courts' });
      for (const cid of courtKeys) {
        seg.appendChild(el('button', {
          type: 'button', role: 'tab', 'aria-selected': String(cid === currentCourt),
          onClick: () => { currentCourt = cid; lastStructureKey = ''; onSelectCourt?.(cid); render(); }
        }, `${t('pub.court')} ${cid}`));
      }
      topLeft.appendChild(seg);
    } else {
      topLeft.appendChild(el('span', { class: 'badge' }, `${t('pub.court')} ${currentCourt}`));
    }

    const topRight = el('div', { class: 'row' });
    topRight.appendChild(el('span', { class: 'badge live' }, latestTransport.delayLabel ? t('app.liveDelay') : t('app.liveRealtime')));
    if (slug && !lockedCourt) {
      const matchKey = state.fixId || `court-${currentCourt}`;
      const matchUrl = `${window.location.origin}${window.location.pathname}#/t/${encodeURIComponent(slug)}/match/${encodeURIComponent(matchKey)}`;
      topRight.appendChild(el('button', {
        type: 'button', class: 'chip outlined', style: { minHeight: '40px', padding: '0 12px' },
        onClick: async () => { try { await navigator.clipboard.writeText(matchUrl); showSnackbar(t('app.copied')); } catch { showSnackbar(matchUrl); } }
      }, m3Icon('link'), t('app.copyMatchLink')));
    }
    hero.appendChild(el('div', { class: 'hero-meta-row' }, topLeft, topRight));

    const alerts = el('div', { class: 'row', style: { justifyContent: 'center', marginBottom: '12px' } });
    alerts.appendChild(el('span', { class: 'badge upcoming' }, `${t('pub.set')} ${d.currentSet}/${d.rules.totalSets} (${d.targetPoints})`));
    if (d.matchPoint) {
      const who = d.matchPoint === 'A' ? state.aShort : (d.matchPoint === 'B' ? state.bShort : '');
      alerts.appendChild(el('span', { class: 'badge live' }, `${t('pub.matchPoint')}${who ? ' · ' + who : ''}`));
    } else if (d.setPoint) {
      const who = d.setPoint === 'A' ? state.aShort : (d.setPoint === 'B' ? state.bShort : '');
      alerts.appendChild(el('span', { class: 'badge warning' }, `${t('pub.setPoint')}${who ? ' · ' + who : ''}`));
    }
    if (d.isDeuce) alerts.appendChild(el('span', { class: 'badge warning' }, t('pub.deuce')));
    if (d.courtSwitchNow) alerts.appendChild(el('span', { class: 'badge success' }, t('pub.courtSwitch')));
    if (state.st === 'paused') {
      const rem = state.pause?.untilTs > Date.now() ? ` · ${formatTimeRemaining(state.pause.untilTs)}` : '';
      alerts.appendChild(el('span', { class: 'badge error', 'data-bind': 'pause-rem' }, `${state.pause?.reason || t('pub.paused')}${rem}`));
    }
    hero.appendChild(alerts);

    if (d.matchWinner) {
      const winName = d.matchWinner === 'A' ? state.aName : state.bName;
      hero.appendChild(el('div', { class: 'celebrate-banner', style: { marginBottom: '14px' } },
        el('div', { class: 'celebrate-kicker' }, t('pub.matchWon')),
        el('div', { class: 'celebrate-team' }, winName),
        el('div', { class: 'celebrate-score' }, `${d.setsA} – ${d.setsB}`)
      ));
    } else if (d.setWinner || showRecentSetWin) {
      const info = d.setWinner
        ? { setNo: d.currentSet, winnerName: d.setWinner === 'A' ? state.aName : state.bName, a: state.aPts, b: state.bPts }
        : state.lastSetWin;
      hero.appendChild(el('div', { class: 'celebrate-banner', style: { marginBottom: '14px' } },
        el('div', { class: 'celebrate-kicker' }, t('pub.setWon', { n: info.setNo })),
        el('div', { class: 'celebrate-team' }, info.winnerName),
        el('div', { class: 'celebrate-score' }, `${info.a} – ${info.b}`)
      ));
    }

    const buildTeamCard = (side) => {
      const isA = side === 'A';
      const name = isA ? state.aName : state.bName;
      const short = isA ? state.aShort : state.bShort;
      const col = isA ? (state.aCol || '#1B6B52') : (state.bCol || '#1D4ED8');
      const onCol = getContrastColor(col);
      const logoRef = isA ? state.aLogo : state.bLogo;
      const pts = isA ? state.aPts : state.bPts;
      const sets = isA ? d.setsA : d.setsB;
      const toUsed = isA ? (state.aTo || 0) : (state.bTo || 0);
      const serving = state.srv === side && !d.matchWinner;

      const card = el('div', { class: 'hero-team', style: { '--team-col': col, '--on-team-col': onCol } });
      const logoSlot = el('div');
      if (logoRef) {
        resolveImageRef(tid, logoRef).then((src) => {
          if (destroyed || !src) return;
          const img = safeImg(src, { alt: name, className: 'team-logo' });
          if (img) logoSlot.appendChild(img);
        });
      }
      card.append(
        logoSlot,
        el('span', { class: 'team-chip-accent' }, short || name.slice(0, 4).toUpperCase()),
        el('div', { class: 'hero-team-name' }, name),
        serving ? el('span', { class: 'serve-badge' }, m3Icon('volleyball'), t('pub.serving')) : null,
        el('div', { class: `hero-score ${popped ? 'pop' : ''}`, 'data-bind': isA ? 'aPts' : 'bPts' }, String(pts)),
        el('div', { class: 'row', style: { justifyContent: 'center' } },
          el('span', { class: 'badge completed' }, `${t('pub.sets')}: ${sets}`),
          renderTimeoutDots(toUsed, d.rules.timeoutsPerSet, state.toTimer, side)
        )
      );
      return card;
    };

    hero.appendChild(el('div', { class: 'hero-board' },
      buildTeamCard('A'),
      el('div', { class: 'hero-vs headline-md muted' }, 'VS'),
      buildTeamCard('B')
    ));

    if (state.matchNote && String(state.matchNote).trim()) {
      hero.appendChild(el('div', { class: 'match-note-strip', 'data-bind': 'matchNote' }, state.matchNote));
    }

    if (Array.isArray(state.hist) && state.hist.length) {
      hero.appendChild(el('div', { class: 'set-pills' },
        ...state.hist.map((s, i) => el('span', { class: 'set-pill' }, `S${i + 1}: ${s.a}–${s.b}`))
      ));
    }

    if (state.st === 'paused') {
      const banners = getEnabledBanners();
      const b = banners.length ? banners[bannerIdx % banners.length] : null;
      if (b) {
        const box = el('div', { class: 'break-takeover' });
        const imgSlot = el('div');
        if (b.imageUrl) {
          resolveImageRef(tid, b.imageUrl).then((src) => {
            if (destroyed || !src) return;
            const img = safeImg(src, { alt: b.headline || 'Break banner' });
            if (img) imgSlot.appendChild(img);
          });
        }
        box.append(imgSlot, el('div', { class: 'break-takeover-body' },
          el('h3', {}, b.headline || state.pause?.reason || t('pub.paused')),
          b.text ? el('p', {}, b.text) : null
        ));
        hero.appendChild(box);
      }
    }

    container.appendChild(hero);
  }

  return {
    update({ tid: nextTid, liveMap, promo, transportInfo, courts: nextCourts }) {
      if (nextTid) tid = nextTid;
      if (nextCourts && nextCourts.length) courts = nextCourts;
      if (liveMap !== undefined) latestLiveMap = liveMap || {};
      if (promo !== undefined) latestPromo = promo;
      if (transportInfo) latestTransport = transportInfo;
      render();
    },
    destroy() {
      destroyed = true;
      clearInterval(tickTimer);
      clearInterval(bannerTimer);
    }
  };
}
