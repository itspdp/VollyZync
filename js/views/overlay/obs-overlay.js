/**
 * VollyZync v2 — Widescreen Broadcast OBS Overlay (Section 6.8)
 * Mounted chromelessly inside index.html#/overlay?t=<slug>&court=1&s=1&lang=hi&bg=green
 * - Uses a SINGLE Realtime WebSocket connection to the hot live node only
 * - Resolves both https:// URLs and temporary 24h media:<id> refs
 * - Secondary chips/badges/pills >= 24px at 1920x1080, auto-fit team names with short-name fallback
 * - Giant Set Won / Match Won celebration banner, rotating sponsors, broken-image auto-removal
 */
import { el, clearNode, safeImg, formatTimeRemaining } from '../../core/dom.js';
import { resolveImageRef } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { deriveMatch } from '../../engine/engine.js';
import { fetchColdNode, fetchRestNode, subscribeLiveNode } from '../../core/transport.js';

export function mountObsOverlay(container, query = {}) {
  clearNode(container);
  let destroyed = false;
  let unsubLive = null;
  let tid = null;
  let liveState = null;
  let promo = null;
  let sponsors = [];
  let sponsorIdx = 0;
  let bannerIdx = 0;
  let lastPromoTs = 0;
  let promoSyncTimer = null;

  const slug = String(query.t || '').trim();
  const court = String(query.court || '1').trim();
  const customScale = parseFloat(query.s);

  const stage = el('div', { class: 'obs-stage' });
  container.appendChild(stage);

  function applyScale() {
    const scale = Number.isFinite(customScale) && customScale > 0
      ? customScale
      : Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.transform = `scale(${scale})`;
  }
  applyScale();
  window.addEventListener('resize', applyScale);

  const rotateTimer = setInterval(() => {
    if (destroyed) return;
    let dirty = false;
    if (sponsors.length > 1) { sponsorIdx = (sponsorIdx + 1) % sponsors.length; dirty = true; }
    const banners = getBanners();
    if (liveState?.st === 'paused' && banners.length > 1) { bannerIdx = (bannerIdx + 1) % banners.length; dirty = true; }
    if (liveState?.winBannerAt && Date.now() - liveState.winBannerAt < 8000) dirty = true;
    if (liveState?.pause?.untilTs > Date.now() || liveState?.toTimer?.untilTs > Date.now()) dirty = true;
    if (dirty) render();
  }, 5000);

  function getBanners() {
    if (!promo || promo.hiddenByAdmin?.banners) return [];
    const arr = Array.isArray(promo.banners) ? promo.banners : Object.values(promo.banners || {});
    return arr.filter((b) => b && b.enabled);
  }

  function getTickerLines() {
    if (!promo || promo.hiddenByAdmin?.ticker) return [];
    const arr = Array.isArray(promo.ticker) ? promo.ticker : Object.values(promo.ticker || {});
    return arr.filter((x) => x && x.enabled && x.text).map((x) => x.text);
  }

  function displayTeamName(full, short) {
    const name = String(full || '');
    if (name.length > 20 && short) return short;
    return name;
  }

  function render() {
    if (destroyed) return;
    clearNode(stage);

    // Top-right rotating sponsor logo (broken images remove themselves cleanly)
    if (sponsors.length) {
      const sp = sponsors[sponsorIdx % sponsors.length];
      const box = el('div', { class: 'obs-sponsor' });
      const img = safeImg(sp.logoUrl, {
        alt: sp.name || 'Sponsor',
        onBroken: () => {
          img.remove();
          if (!sp.name) box.remove();
        }
      });
      if (img) box.appendChild(img);
      if (sp.name) box.appendChild(el('span', { class: 'obs-sponsor-label' }, sp.name));
      if (box.childNodes.length) stage.appendChild(box);
    }

    if (!liveState || liveState.st === 'idle') return;
    const d = deriveMatch(liveState);

    // Giant Set Won / Match Won Banner (>= 6s)
    const showRecentSet = liveState.lastSetWin && liveState.winBannerAt && (Date.now() - liveState.winBannerAt < 7500);
    if (d.matchWinner) {
      const winName = d.matchWinner === 'A' ? liveState.aName : liveState.bName;
      stage.appendChild(el('div', { class: 'obs-win-banner' },
        el('div', { class: 'obs-win-kicker' }, t('pub.matchWon')),
        el('div', { class: 'obs-win-team' }, winName),
        el('div', { class: 'obs-win-score' }, `${d.setsA} – ${d.setsB}`)
      ));
    } else if (d.setWinner || showRecentSet) {
      const info = d.setWinner
        ? { setNo: d.currentSet, winnerName: d.setWinner === 'A' ? liveState.aName : liveState.bName, a: liveState.aPts, b: liveState.bPts }
        : liveState.lastSetWin;
      stage.appendChild(el('div', { class: 'obs-win-banner' },
        el('div', { class: 'obs-win-kicker' }, t('pub.setWon', { n: info.setNo })),
        el('div', { class: 'obs-win-team' }, info.winnerName),
        el('div', { class: 'obs-win-score' }, `${info.a} – ${info.b}`)
      ));
    }

    // Center Break Card during pause
    if (liveState.st === 'paused') {
      const banners = getBanners();
      const b = banners.length ? banners[bannerIdx % banners.length] : null;
      const rem = liveState.pause?.untilTs > Date.now() ? ` · ${formatTimeRemaining(liveState.pause.untilTs)}` : '';
      const card = el('div', { class: 'obs-break-card' });
      const imgSlot = el('div');
      if (b?.imageUrl) {
        resolveImageRef(tid, b.imageUrl).then((src) => {
          if (destroyed || !src) return;
          const img = safeImg(src, { alt: b.headline || 'Break' });
          if (img) imgSlot.appendChild(img);
        });
      }
      card.append(imgSlot, el('div', { class: 'obs-break-body' },
        el('h2', { class: 'obs-break-title' }, (b?.headline || liveState.pause?.reason || t('pub.paused')) + rem),
        b?.text ? el('p', { class: 'obs-break-sub' }, b.text) : null
      ));
      stage.appendChild(card);
    }

    // Lower Third: Alert Chips (>= 26px) + Score Bar + Ticker
    const lower = el('div', { class: 'obs-lower' });

    const alerts = el('div', { class: 'obs-alert-strip' });
    if (d.matchPoint) {
      const who = d.matchPoint === 'A' ? liveState.aShort : (d.matchPoint === 'B' ? liveState.bShort : '');
      alerts.appendChild(el('span', { class: 'obs-chip danger' }, `${t('pub.matchPoint')}${who ? ' · ' + who : ''}`));
    } else if (d.setPoint) {
      const who = d.setPoint === 'A' ? liveState.aShort : (d.setPoint === 'B' ? liveState.bShort : '');
      alerts.appendChild(el('span', { class: 'obs-chip highlight' }, `${t('pub.setPoint')}${who ? ' · ' + who : ''}`));
    }
    if (d.isDeuce) alerts.appendChild(el('span', { class: 'obs-chip highlight' }, t('pub.deuce')));
    if (d.courtSwitchNow) alerts.appendChild(el('span', { class: 'obs-chip highlight' }, t('pub.courtSwitch')));
    if (liveState.toTimer && liveState.toTimer.untilTs > Date.now()) {
      const tName = liveState.toTimer.team === 'A' ? liveState.aShort : liveState.bShort;
      alerts.appendChild(el('span', { class: 'obs-chip danger' }, `${t('pub.timeout')} ${tName} · ${formatTimeRemaining(liveState.toTimer.untilTs)}`));
    }
    if (liveState.matchNote && String(liveState.matchNote).trim()) alerts.appendChild(el('span', { class: 'obs-match-note' }, liveState.matchNote));
    if (alerts.childNodes.length) lower.appendChild(alerts);

    const nameA = displayTeamName(liveState.aName, liveState.aShort);
    const nameB = displayTeamName(liveState.bName, liveState.bShort);

    const histBox = el('div', { class: 'obs-hist' });
    for (const s of (liveState.hist || [])) {
      histBox.appendChild(el('span', { class: 'obs-hist-pill' }, `${s.a}-${s.b}`));
    }

    lower.appendChild(el('div', { class: 'obs-scorebar' },
      el('div', { class: 'obs-team', style: { '--team-col': liveState.aCol || '#1B6B52' } },
        el('div', { class: 'obs-team-info' },
          liveState.srv === 'A' ? el('span', { class: 'obs-serve-dot' }) : null,
          el('span', { class: `obs-team-name ${nameA.length > 14 ? 'compact' : ''}` }, nameA)
        ),
        el('div', { class: 'obs-nums' },
          el('span', { class: 'obs-sets' }, String(d.setsA)),
          el('span', { class: 'obs-pts' }, String(liveState.aPts))
        )
      ),
      el('div', { class: 'obs-center' },
        el('div', { class: 'obs-set-label' }, `${t('pub.set')} ${d.currentSet} · ${d.targetPoints}`),
        histBox
      ),
      el('div', { class: 'obs-team right', style: { '--team-col': liveState.bCol || '#1D4ED8' } },
        el('div', { class: 'obs-team-info' },
          liveState.srv === 'B' ? el('span', { class: 'obs-serve-dot' }) : null,
          el('span', { class: `obs-team-name ${nameB.length > 14 ? 'compact' : ''}` }, nameB)
        ),
        el('div', { class: 'obs-nums' },
          el('span', { class: 'obs-pts' }, String(liveState.bPts)),
          el('span', { class: 'obs-sets' }, String(d.setsB))
        )
      )
    ));

    const lines = getTickerLines();
    if (lines.length) {
      lower.appendChild(el('div', { class: 'obs-ticker' },
        el('div', { class: 'obs-ticker-track' }, lines.join('   •   '))
      ));
    }

    stage.appendChild(lower);
  }

  (async () => {
    if (!slug) return;
    tid = await fetchColdNode(`pub/slugs/${slug}`, { ttlMs: 300000 }).catch(() => null);
    if (!tid || destroyed) return;

    const [p, l] = await Promise.all([
      fetchColdNode(`pub/${tid}/promo`, { ttlMs: 120000 }).catch(() => null),
      fetchColdNode(`pub/${tid}/layout`, { ttlMs: 120000 }).catch(() => null)
    ]);
    if (destroyed) return;
    promo = p;
    lastPromoTs = Number(p?.updatedAt || 0);
    const spSec = (l?.sections || []).find((s) => s.type === 'sponsors');
    sponsors = Array.isArray(spSec?.items) ? spSec.items : [];

    // Lightweight 20s promo/updatedAt check so OBS picks up live ticker/banner/sponsor edits automatically!
    promoSyncTimer = setInterval(async () => {
      if (destroyed || !tid) return;
      try {
        const res = await fetchRestNode(`pub/${tid}/promo/updatedAt`);
        const ts = Number(res.data || 0);
        if (ts > lastPromoTs) {
          lastPromoTs = ts;
          const [np, nl] = await Promise.all([
            fetchColdNode(`pub/${tid}/promo`, { force: true }).catch(() => promo),
            fetchColdNode(`pub/${tid}/layout`, { force: true }).catch(() => null)
          ]);
          if (destroyed) return;
          promo = np;
          if (nl) {
            const sp2 = (nl.sections || []).find((s) => s.type === 'sponsors');
            sponsors = Array.isArray(sp2?.items) ? sp2.items : [];
          }
          render();
        }
      } catch { /* ignore */ }
    }, 20000);

    // OBS Overlay gets ONE dedicated Realtime WebSocket connection on the hot live node only
    unsubLive = subscribeLiveNode(`pub/${tid}/live/${court}`, {
      mode: 'realtime-only',
      onData: (val) => {
        if (destroyed) return;
        liveState = val;
        render();
      }
    });
  })();

  return () => {
    destroyed = true;
    window.removeEventListener('resize', applyScale);
    clearInterval(rotateTimer);
    clearInterval(promoSyncTimer);
    if (unsubLive) unsubLive();
  };
}
