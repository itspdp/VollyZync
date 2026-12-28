/**
 * Scorer Home: Assigned Tournaments, Live Courts, Ready Fixtures (with Match URL copy) & Private Share Link (with QR).
 */
import { el, clearNode, safeUrl, m3Icon, copyText } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { session, getAssignedTournaments, dbGet } from '../../core/firebase.js';
import { emptyState, showSnackbar } from '../../core/ui.js';
import { createQrSvg } from '../../core/qr.js';
import { navigate } from '../../core/router.js';

export function mountScorerHome(container, { activeTid = '', section = 'matches' } = {}) {
  clearNode(container);
  let destroyed = false;

  const root = el('section', { class: 'stack' });
  container.appendChild(root);

  async function load() {
    clearNode(root);
    root.appendChild(el('div', { class: 'skeleton', style: { height: '140px' } }));

    let tids = [];
    if (session.isAdmin) {
      const idx = await dbGet('pub/index');
      tids = idx ? Object.keys(idx) : [];
    } else {
      tids = getAssignedTournaments('scorer');
    }
    if (destroyed) return;

    clearNode(root);
    if (!tids.length) {
      root.appendChild(emptyState({ title: t('scorer.title'), subtitle: t('scorer.noAssigned') }));
      return;
    }

    const metas = await Promise.all(tids.map(async (id) => ({ id, meta: await dbGet(`pub/${id}/meta`) })));
    const valid = metas.filter((x) => x.meta);
    if (!valid.length) {
      root.appendChild(emptyState({ title: t('scorer.noAssigned') }));
      return;
    }

    const currentTid = valid.some((x) => x.id === activeTid) ? activeTid : valid[0].id;
    const currentMeta = valid.find((x) => x.id === currentTid).meta;

    const tSelect = el('select', {
      'aria-label': 'Select tournament',
      onChange: () => navigate(`#/scorer/${encodeURIComponent(tSelect.value)}${section === 'share' ? '/share' : ''}`)
    }, ...valid.map((x) => el('option', { value: x.id, selected: x.id === currentTid }, x.meta.name)));

    const subTabs = el('div', { class: 'segmented' },
      el('button', {
        type: 'button',
        'aria-selected': String(section !== 'share'),
        onClick: () => navigate(`#/scorer/${encodeURIComponent(currentTid)}`)
      }, t('nav.myMatches')),
      el('button', {
        type: 'button',
        'aria-selected': String(section === 'share'),
        onClick: () => navigate(`#/scorer/${encodeURIComponent(currentTid)}/share`)
      }, t('nav.shareLink'))
    );

    root.append(
      el('div', { class: 'row-between' }, el('h1', {}, t('scorer.title')), subTabs),
      el('div', { style: { maxWidth: '420px' } }, tSelect)
    );

    if (section === 'share') {
      const shareObj = await dbGet(`private/${currentTid}/shareUrl`).catch(() => null);
      if (destroyed) return;
      const url = safeUrl(shareObj?.url);
      if (!url) {
        root.appendChild(emptyState({ title: t('scorer.shareTitle'), subtitle: t('scorer.noShareUrl') }));
        return;
      }
      root.appendChild(el('div', { class: 'card elevated stack', style: { maxWidth: '520px' } },
        el('h2', {}, t('scorer.shareTitle')),
        el('p', { style: { wordBreak: 'break-all' } }, el('strong', {}, url)),
        el('div', { class: 'qr-box', style: { alignSelf: 'center' } }, createQrSvg(url, 210)),
        el('div', { class: 'btn-row' },
          el('button', {
            type: 'button', class: 'btn filled',
            onClick: async () => { const ok = await copyText(url); showSnackbar(ok ? t('app.copied') : url); }
          }, t('app.copy')),
          el('button', {
            type: 'button', class: 'btn tonal',
            onClick: async () => {
              if (navigator.share) { try { await navigator.share({ title: currentMeta.name, url }); return; } catch { /* cancel */ } }
              const ok = await copyText(url);
              showSnackbar(ok ? t('app.copied') : url);
            }
          }, t('app.share'))
        )
      ));
      return;
    }

    const [teamsRaw, fixRaw, liveRaw] = await Promise.all([
      dbGet(`pub/${currentTid}/teams`),
      dbGet(`pub/${currentTid}/fixtures`),
      dbGet(`pub/${currentTid}/live`)
    ]);
    if (destroyed) return;

    const teams = teamsRaw || {};
    const liveMap = liveRaw || {};
    const courts = Array.isArray(currentMeta.courts) && currentMeta.courts.length ? currentMeta.courts.map(String) : ['1'];

    root.appendChild(el('div', { class: 'btn-row' },
      el('a', { class: 'btn filled lg', href: `#/scorer/${encodeURIComponent(currentTid)}/setup` }, m3Icon('plus'), t('scorer.startNew'))
    ));

    const activeCards = [];
    for (const cid of courts) {
      const st = liveMap[cid];
      if (st && st.st !== 'idle') {
        activeCards.push(el('div', { class: 'card elevated stack-sm' },
          el('div', { class: 'row-between' },
            el('span', { class: 'badge live' }, `${t('pub.court')} ${cid}`),
            el('strong', {}, `Sets ${st.aSets || 0}–${st.bSets || 0}`)
          ),
          el('h3', {}, `${st.aName} (${st.aPts}) vs ${st.bName} (${st.bPts})`),
          el('a', { class: 'btn filled', href: `#/scorer/${encodeURIComponent(currentTid)}/court/${encodeURIComponent(cid)}` }, t('scorer.resumeLive'))
        ));
      }
    }
    if (activeCards.length) {
      root.appendChild(el('div', { class: 'stack-sm' }, el('h2', {}, t('pub.liveNow')), el('div', { class: 'grid-2' }, ...activeCards)));
    }

    const fixtures = fixRaw
      ? Object.entries(fixRaw).map(([id, v]) => ({ id, ...v })).filter((f) => f.status !== 'done').sort((a, b) => (a.order || 0) - (b.order || 0))
      : [];
    const fixGrid = el('div', { class: 'grid-2' });
    for (const f of fixtures) {
      const nA = teams[f.aId]?.name || f.aId;
      const nB = teams[f.bId]?.name || f.bId;
      const matchUrl = `${window.location.origin}${window.location.pathname}#/t/${encodeURIComponent(currentMeta.slug)}/match/${encodeURIComponent(f.id)}`;
      fixGrid.appendChild(el('div', { class: 'card stack-sm' },
        el('div', { class: 'row-between' },
          el('span', { class: `badge ${f.status === 'live' ? 'live' : 'upcoming'}` }, f.round || f.label || 'Match'),
          el('span', { class: 'label muted' }, `${t('pub.court')} ${f.court || '1'}`)
        ),
        el('h3', {}, `${nA} vs ${nB}`),
        el('div', { class: 'btn-row' },
          f.status === 'live'
            ? el('a', {
                class: 'btn filled',
                href: `#/scorer/${encodeURIComponent(currentTid)}/court/${encodeURIComponent(f.court || '1')}`
              }, t('scorer.resumeLive'))
            : el('a', {
                class: 'btn tonal',
                href: `#/scorer/${encodeURIComponent(currentTid)}/setup?fix=${encodeURIComponent(f.id)}`
              }, t('scorer.startMatch')),
          el('button', {
            type: 'button',
            class: 'icon-btn tonal',
            'aria-label': t('app.copyMatchLink'),
            onClick: async () => { const ok = await copyText(matchUrl); showSnackbar(ok ? t('app.copied') : matchUrl); }
          }, m3Icon('link'))
        )
      ));
    }
    root.appendChild(el('div', { class: 'stack-sm' },
      el('h2', {}, t('scorer.readyFixtures')),
      fixtures.length ? fixGrid : emptyState({
        title: t('pub.noFixtures'),
        subtitle: 'You can still start an ad-hoc match from the Teams registry.',
        actionLabel: t('scorer.startNew'),
        onAction: () => navigate(`#/scorer/${encodeURIComponent(currentTid)}/setup`)
      })
    ));
  }

  load();
  return () => { destroyed = true; };
}
