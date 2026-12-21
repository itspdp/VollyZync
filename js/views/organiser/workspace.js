/**
 * Organiser Workspace (Section 6.4)
 * Strictly manages ONLY: 1. Message, 2. Ticker, 3. Prizes, 4. Break Banners, 5. Share Link
 * Supports both https:// URLs and < 500 KB compressed uploads that auto-expire after 24 hours.
 */
import { el, clearNode, safeUrl, isValidHttpsUrl, isValidImageRef } from '../../core/dom.js';
import { purgeExpiredMedia } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { session, getAssignedTournaments, dbGet, dbSet } from '../../core/firebase.js';
import { emptyState, showSnackbar, createImagePicker } from '../../core/ui.js';
import { createQrSvg } from '../../core/qr.js';
import { navigate } from '../../core/router.js';

export function mountOrganiserWorkspace(container, { activeTid = '', tab = 'message' } = {}) {
  clearNode(container);
  let destroyed = false;
  let currentTid = activeTid;
  let currentTab = ['message', 'ticker', 'prizes', 'banners', 'share'].includes(tab) ? tab : 'message';
  let promo = { message: { title: '', body: '', btnLabel: '', btnUrl: '' }, ticker: [], prizes: [], banners: [] };
  let validTournaments = [];

  const root = el('section', { class: 'stack' });
  container.appendChild(root);

  function normalizePromo(raw) {
    const p = raw || {};
    return {
      message: { title: '', body: '', btnLabel: '', btnUrl: '', ...(p.message || {}) },
      ticker: Array.isArray(p.ticker) ? p.ticker : Object.values(p.ticker || {}),
      prizes: Array.isArray(p.prizes) ? p.prizes : Object.values(p.prizes || {}),
      banners: Array.isArray(p.banners) ? p.banners : Object.values(p.banners || {}),
      hiddenByAdmin: p.hiddenByAdmin || {}
    };
  }

  async function saveSubnode(sub, data) {
    try {
      await dbSet(`pub/${currentTid}/promo/${sub}`, data);
      showSnackbar(t('app.saved'));
    } catch (err) {
      showSnackbar(err?.message || 'Could not save (check https:// URLs or permissions).');
    }
  }

  function renderMessageTab(host) {
    const m = promo.message;
    const titleIn = el('input', { type: 'text', maxLength: 120, value: m.title, onInput: () => { m.title = titleIn.value; renderPreview(); } });
    const bodyIn = el('textarea', { maxLength: 800, value: m.body, onInput: () => { m.body = bodyIn.value; renderPreview(); } });
    const btnLblIn = el('input', { type: 'text', maxLength: 40, value: m.btnLabel, onInput: () => { m.btnLabel = btnLblIn.value; renderPreview(); } });
    const btnUrlIn = el('input', { type: 'url', placeholder: 'https://...', value: m.btnUrl, onInput: () => { m.btnUrl = btnUrlIn.value; renderPreview(); } });
    const preview = el('div');

    const renderPreview = () => {
      clearNode(preview);
      const href = safeUrl(m.btnUrl);
      preview.appendChild(el('div', { class: 'card tonal stack-sm' },
        el('span', { class: 'badge upcoming' }, t('org.livePreview')),
        el('h3', {}, m.title || 'Announcement Headline'),
        el('p', {}, m.body || 'Your tournament message appears here.'),
        href ? el('span', { class: 'btn filled sm', style: { width: 'fit-content' } }, m.btnLabel || 'Open') : null
      ));
    };
    renderPreview();

    host.appendChild(el('div', { class: 'grid-2' },
      el('div', { class: 'card stack-sm' },
        el('div', { class: 'field' }, el('label', {}, t('org.msgTitle')), titleIn),
        el('div', { class: 'field' }, el('label', {}, t('org.msgBody')), bodyIn),
        el('div', { class: 'field' }, el('label', {}, t('org.msgBtnLabel')), btnLblIn),
        el('div', { class: 'field' }, el('label', {}, t('org.msgBtnUrl')), btnUrlIn),
        el('button', {
          type: 'button', class: 'btn filled',
          onClick: () => {
            if (!isValidHttpsUrl(m.btnUrl)) { showSnackbar('Button link must start with https://'); return; }
            saveSubnode('message', { title: m.title.trim(), body: m.body.trim(), btnLabel: m.btnLabel.trim(), btnUrl: m.btnUrl.trim() });
          }
        }, t('app.save'))
      ),
      preview
    ));
  }

  function renderTickerTab(host) {
    const listWrap = el('div', { class: 'stack-sm' });
    const previewWrap = el('div');

    const redraw = () => {
      clearNode(listWrap);
      clearNode(previewWrap);
      const activeTexts = promo.ticker.filter((x) => x.enabled && x.text).map((x) => x.text);
      if (activeTexts.length) {
        previewWrap.appendChild(el('div', { class: 'ticker-bar' },
          el('div', { class: 'ticker-track' }, activeTexts.join('   •   '))
        ));
      }

      promo.ticker.forEach((item, idx) => {
        const textIn = el('input', { type: 'text', maxLength: 240, value: item.text || '', onInput: () => { item.text = textIn.value; } });
        const enSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(item.enabled), onChange: () => { item.enabled = enSw.checked; redraw(); } });
        listWrap.appendChild(el('div', { class: 'card stack-sm' },
          el('div', { class: 'row-between' },
            el('strong', {}, `#${idx + 1}`),
            el('div', { class: 'row' },
              enSw,
              el('button', { type: 'button', class: 'icon-btn', disabled: idx === 0, onClick: () => { [promo.ticker[idx - 1], promo.ticker[idx]] = [promo.ticker[idx], promo.ticker[idx - 1]]; redraw(); } }, '↑'),
              el('button', { type: 'button', class: 'icon-btn', disabled: idx === promo.ticker.length - 1, onClick: () => { [promo.ticker[idx + 1], promo.ticker[idx]] = [promo.ticker[idx], promo.ticker[idx + 1]]; redraw(); } }, '↓'),
              el('button', { type: 'button', class: 'icon-btn', onClick: () => { promo.ticker.splice(idx, 1); redraw(); } }, '✕')
            )
          ),
          textIn
        ));
      });
    };
    redraw();

    host.append(previewWrap, listWrap, el('div', { class: 'btn-row' },
      el('button', { type: 'button', class: 'btn tonal', onClick: () => { promo.ticker.push({ text: '', enabled: true }); redraw(); } }, t('org.addTicker')),
      el('button', { type: 'button', class: 'btn filled', onClick: () => saveSubnode('ticker', promo.ticker) }, t('app.save'))
    ));
  }

  function renderPrizesTab(host) {
    const listWrap = el('div', { class: 'stack' });
    const redraw = () => {
      clearNode(listWrap);
      promo.prizes.forEach((pz, idx) => {
        const rIn = el('input', { type: 'text', maxLength: 60, placeholder: '1st Prize / Best Spiker', value: pz.rank || '', onInput: () => { pz.rank = rIn.value; } });
        const pIn = el('input', { type: 'text', maxLength: 120, placeholder: 'Trophy + Cash Award', value: pz.prize || '', onInput: () => { pz.prize = pIn.value; } });
        const sIn = el('input', { type: 'text', maxLength: 80, placeholder: 'Sponsor name', value: pz.sponsor || '', onInput: () => { pz.sponsor = sIn.value; } });

        const imgPicker = createImagePicker({
          tid: currentTid,
          value: pz.imageUrl || '',
          policyKey: 'standard',
          label: 'Prize Image (URL or <500KB 24h Upload)',
          onChange: (val) => { pz.imageUrl = val; }
        });

        listWrap.appendChild(el('div', { class: 'card grid-2' },
          el('div', { class: 'stack-sm' },
            el('div', { class: 'row-between' },
              el('strong', {}, `Prize #${idx + 1}`),
              el('div', { class: 'row' },
                el('button', { type: 'button', class: 'icon-btn', disabled: idx === 0, onClick: () => { [promo.prizes[idx - 1], promo.prizes[idx]] = [promo.prizes[idx], promo.prizes[idx - 1]]; redraw(); } }, '↑'),
                el('button', { type: 'button', class: 'icon-btn', disabled: idx === promo.prizes.length - 1, onClick: () => { [promo.prizes[idx + 1], promo.prizes[idx]] = [promo.prizes[idx], promo.prizes[idx + 1]]; redraw(); } }, '↓'),
                el('button', { type: 'button', class: 'icon-btn', onClick: () => { promo.prizes.splice(idx, 1); redraw(); } }, '✕')
              )
            ),
            el('div', { class: 'field' }, el('label', {}, 'Rank / Category'), rIn),
            el('div', { class: 'field' }, el('label', {}, 'Prize'), pIn),
            el('div', { class: 'field' }, el('label', {}, 'Sponsor'), sIn)
          ),
          imgPicker.node
        ));
      });
    };
    redraw();

    host.append(listWrap, el('div', { class: 'btn-row' },
      el('button', { type: 'button', class: 'btn tonal', onClick: () => { promo.prizes.push({ rank: '', prize: '', sponsor: '', imageUrl: '' }); redraw(); } }, t('org.addPrize')),
      el('button', {
        type: 'button', class: 'btn filled',
        onClick: () => {
          if (promo.prizes.some((p) => !isValidImageRef(p.imageUrl))) { showSnackbar('Image URLs must use https://'); return; }
          saveSubnode('prizes', promo.prizes);
        }
      }, t('app.save'))
    ));
  }

  function renderBannersTab(host) {
    const listWrap = el('div', { class: 'stack' });
    const redraw = () => {
      clearNode(listWrap);
      promo.banners.forEach((b, idx) => {
        const hIn = el('input', { type: 'text', maxLength: 100, placeholder: 'Banner headline', value: b.headline || '', onInput: () => { b.headline = hIn.value; } });
        const tIn = el('textarea', { maxLength: 300, placeholder: 'Short break text', value: b.text || '', onInput: () => { b.text = tIn.value; } });
        const enSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: b.enabled !== false, onChange: () => { b.enabled = enSw.checked; } });

        const imgPicker = createImagePicker({
          tid: currentTid,
          value: b.imageUrl || '',
          policyKey: 'standard',
          label: 'Break Banner Image (16:9, <500KB 24h Upload or URL)',
          hint: t('org.bannerGuide'),
          onChange: (val) => { b.imageUrl = val; }
        });

        listWrap.appendChild(el('div', { class: 'card grid-2' },
          el('div', { class: 'stack-sm' },
            el('div', { class: 'row-between' },
              el('strong', {}, `Break Banner #${idx + 1}`),
              el('div', { class: 'row' }, enSw, el('button', { type: 'button', class: 'icon-btn', onClick: () => { promo.banners.splice(idx, 1); redraw(); } }, '✕'))
            ),
            el('div', { class: 'field' }, el('label', {}, 'Headline'), hIn),
            el('div', { class: 'field' }, el('label', {}, 'Text'), tIn)
          ),
          imgPicker.node
        ));
      });
    };
    redraw();

    host.append(el('p', { class: 'muted' }, t('org.bannerGuide')), listWrap, el('div', { class: 'btn-row' },
      el('button', { type: 'button', class: 'btn tonal', onClick: () => { promo.banners.push({ headline: '', text: '', imageUrl: '', enabled: true }); redraw(); } }, t('org.addBanner')),
      el('button', {
        type: 'button', class: 'btn filled',
        onClick: () => {
          if (promo.banners.some((b) => !isValidImageRef(b.imageUrl))) { showSnackbar('Image URLs must use https://'); return; }
          saveSubnode('banners', promo.banners);
        }
      }, t('app.save'))
    ));
  }

  async function renderShareTab(host) {
    const shareObj = await dbGet(`private/${currentTid}/shareUrl`).catch(() => null);
    if (destroyed) return;
    const url = safeUrl(shareObj?.url);
    if (!url) {
      host.appendChild(emptyState({ title: t('scorer.shareTitle'), subtitle: t('scorer.noShareUrl') }));
      return;
    }
    host.appendChild(el('div', { class: 'card elevated stack', style: { maxWidth: '520px' } },
      el('h2', {}, t('scorer.shareTitle')),
      el('p', { style: { wordBreak: 'break-all' } }, el('strong', {}, url)),
      el('div', { class: 'qr-box', style: { alignSelf: 'center' } }, createQrSvg(url, 210)),
      el('div', { class: 'btn-row' },
        el('button', { type: 'button', class: 'btn filled', onClick: async () => { await navigator.clipboard.writeText(url); showSnackbar(t('app.copied')); } }, t('app.copy')),
        el('button', {
          type: 'button', class: 'btn tonal',
          onClick: async () => {
            if (navigator.share) { try { await navigator.share({ url }); return; } catch { /* cancel */ } }
            await navigator.clipboard.writeText(url); showSnackbar(t('app.copied'));
          }
        }, t('app.share'))
      )
    ));
  }

  async function renderWorkspace() {
    clearNode(root);
    const tSelect = el('select', {
      'aria-label': 'Tournament',
      onChange: () => navigate(`#/organiser/${encodeURIComponent(tSelect.value)}/${currentTab}`)
    }, ...validTournaments.map((x) => el('option', { value: x.id, selected: x.id === currentTid }, x.meta.name)));

    const tabs = [
      { id: 'message', label: t('nav.message') },
      { id: 'ticker', label: t('nav.ticker') },
      { id: 'prizes', label: t('nav.prizes') },
      { id: 'banners', label: t('nav.banners') },
      { id: 'share', label: t('nav.shareLink') }
    ];
    const seg = el('div', { class: 'segmented' }, ...tabs.map((tb) => el('button', {
      type: 'button',
      'aria-selected': String(tb.id === currentTab),
      onClick: () => { currentTab = tb.id; renderWorkspace(); }
    }, tb.label)));

    const body = el('div', { class: 'stack' });
    root.append(
      el('div', { class: 'row-between' }, el('h1', {}, t('org.title')), el('div', { style: { minWidth: '240px' } }, tSelect)),
      seg,
      body
    );

    if (currentTab === 'message') renderMessageTab(body);
    else if (currentTab === 'ticker') renderTickerTab(body);
    else if (currentTab === 'prizes') renderPrizesTab(body);
    else if (currentTab === 'banners') renderBannersTab(body);
    else renderShareTab(body);
  }

  (async () => {
    const tids = session.isAdmin
      ? Object.keys((await dbGet('pub/index')) || {})
      : getAssignedTournaments('organiser');
    if (destroyed) return;
    if (!tids.length) {
      root.appendChild(emptyState({ title: t('org.title'), subtitle: t('org.noAssigned') }));
      return;
    }
    const metas = await Promise.all(tids.map(async (id) => ({ id, meta: await dbGet(`pub/${id}/meta`) })));
    validTournaments = metas.filter((x) => x.meta);
    if (!validTournaments.length) {
      root.appendChild(emptyState({ title: t('org.noAssigned') }));
      return;
    }
    currentTid = validTournaments.some((x) => x.id === activeTid) ? activeTid : validTournaments[0].id;
    // Silently purge expired 24h promo images for this tournament
    purgeExpiredMedia(currentTid, { includePosters: false });
    promo = normalizePromo(await dbGet(`pub/${currentTid}/promo`));
    if (!destroyed) renderWorkspace();
  })();

  return () => { destroyed = true; };
}
