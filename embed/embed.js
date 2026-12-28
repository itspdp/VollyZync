/**
 * VollyZync v2 — Blogger Shadow-DOM Embed Widget (Section 6.7)
 * Loaded by a 2-line snippet:
 *   <div class="vz-embed" data-tournament="amla-cup" data-base="https://user.github.io/repo"></div>
 *   <script type="module" src="https://user.github.io/repo/embed/embed.js?v=2"></script>
 *
 * - Injects Plus Jakarta Sans + Noto Sans Devanagari fonts cleanly for crisp Hindi rendering
 * - Full Shadow DOM CSS isolation from any Blogger theme (zero horizontal scroll)
 * - Uses shared pure engine.js (zero duplicated scoring/standings code)
 * - Supports dynamic contrast text, No-Group & Group-Wise standings, individual Match URLs,
 *   auto-expiring temporary media (24h promo / 10-day poster), break banner takeover inside
 *   scoreboard card, EN/HI toggle, adaptive REST polling, and in-place 4-button Footer Contact Card.
 */
import { deriveMatch, computeStandings } from '../js/engine/engine.js';

const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';

function ensureDevanagariFonts() {
  if (document.querySelector('link[data-vz-fonts="1"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONT_HREF;
  link.dataset.vzFonts = '1';
  document.head.appendChild(link);
}

function contrastOn(hex) {
  const m = String(hex || '').match(/^#?([0-9a-f]{6})$/i);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.34 ? '#0e1411' : '#ffffff';
}

const SHADOW_CSS = `
  :host { display: block; width: 100%; max-width: 100%; overflow-x: clip; font-family: 'Plus Jakarta Sans', 'Noto Sans Devanagari', system-ui, sans-serif; color: #151c18; }
  *, *::before, *::after { box-sizing: border-box; }
  .wrap { --p: var(--vz-accent, #1B6B52); --on-p: var(--vz-on-accent, #ffffff); display: flex; flex-direction: column; gap: 18px; width: 100%; max-width: 960px; margin: 0 auto; padding: 12px 0; font-size: 16px; line-height: 1.58; }
  .card { background: #ffffff; border: 1px solid #ced8d2; border-radius: 24px; padding: 18px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); }
  .tonal { background: #eef5f1; border-color: transparent; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .between { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  h2 { margin: 0 0 10px; font-size: clamp(1.35rem, 1.2rem + 0.6vw, 1.75rem); font-weight: 800; line-height: 1.32; }
  h3 { margin: 0 0 6px; font-size: 1.15rem; font-weight: 800; line-height: 1.32; }
  p { margin: 0; }
  .muted { color: #46524c; font-size: 0.92rem; }
  .badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 999px; font-size: 0.875rem; font-weight: 700; background: #dce5df; color: #151c18; }
  .badge.live { background: #d92d20; color: #fff; }
  .badge.warn { background: #ffddb3; color: #3a1f00; }
  .badge.ok { background: #c4eed0; color: #072711; }
  .btn { min-height: 46px; padding: 0 16px; border-radius: 999px; border: 1.5px solid transparent; background: var(--p); color: var(--on-p); font: inherit; font-weight: 700; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
  .btn.tonal { background: #d6eae1; color: #0b3326; }
  .btn.out { background: transparent; border-color: #7c8b83; color: #151c18; }
  .poster { width: 100%; max-height: 320px; object-fit: cover; border-radius: 18px; display: block; margin-bottom: 12px; }
  .ticker { overflow: hidden; border-radius: 999px; background: #d6eae1; color: #0b3326; padding: 10px 16px; font-weight: 700; white-space: nowrap; }
  .ticker-in { display: inline-block; padding-left: 100%; animation: vzTick 24s linear infinite; }
  @keyframes vzTick { 0% { transform: translateX(0); } 100% { transform: translateX(-100%); } }
  .hero-grid { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; }
  @media (max-width: 560px) { .hero-grid { grid-template-columns: 1fr; } .vs { display: none; } }
  .team-box { text-align: center; padding: 16px 12px; border-radius: 20px; background: #f4f9f6; border-top: 6px solid var(--tc, var(--p)); }
  .score { font-size: clamp(3.5rem, 11vw, 6.2rem); font-weight: 900; line-height: 1; font-variant-numeric: tabular-nums; margin: 6px 0; }
  .compact-strip { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 14px; border-radius: 16px; background: #151c18; color: #fff; font-weight: 800; }
  .break-box { margin-top: 12px; border-radius: 18px; overflow: hidden; background: #ffdbcb; color: #351000; border: 2px solid #8d431e; }
  .break-box img { width: 100%; aspect-ratio: 16/9; max-height: 280px; object-fit: cover; display: block; }
  .break-body { padding: 14px 18px; }
  .celebrate { border-radius: 22px; padding: 22px; text-align: center; background: linear-gradient(135deg, #0d543c, #163b69); color: #fff; margin-bottom: 14px; }
  .cel-kicker { font-size: clamp(2rem, 5vw, 3rem); font-weight: 900; color: #fff275; }
  .cel-score { font-size: clamp(2.8rem, 7vw, 4.5rem); font-weight: 900; }
  .pills { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }
  .pill { padding: 5px 12px; border-radius: 999px; background: #e3ebe6; font-weight: 700; font-size: 0.875rem; }
  .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
  .tbl-wrap { width: 100%; overflow-x: auto; border-radius: 16px; border: 1px solid #ced8d2; }
  table { width: 100%; border-collapse: collapse; font-size: 0.95rem; }
  th, td { padding: 10px 10px; border-bottom: 1px solid #e1e8e4; text-align: left; white-space: nowrap; }
  th { background: #f2f7f4; font-size: 0.85rem; color: #46524c; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .footer { position: relative; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px; border-radius: 20px; background: #eef5f1; }
  .contact-wrap { position: relative; display: inline-flex; align-items: center; }
  .contact-card { position: absolute; bottom: calc(100% + 12px); right: 0; z-index: 40; background: #fff; border: 2px solid var(--p); border-radius: 18px; padding: 14px; box-shadow: 0 12px 28px rgba(0,0,0,0.18); width: min(310px, calc(100vw - 32px)); }
  .contact-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
`;

function safeHttps(u, allowMailto = false) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (allowMailto && /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(s)) return s;
  if (allowMailto && /^tel:[+0-9\s()-]{6,20}$/i.test(s)) return s.replace(/\s+/g, '');
  try {
    const p = new URL(s);
    if (p.protocol === 'https:') return p.href;
    if (allowMailto && (p.protocol === 'mailto:' || p.protocol === 'tel:')) return p.href;
  } catch { /* ignore */ }
  return '';
}

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
    else n.setAttribute(k, String(v));
  }
  for (const c of kids.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    n.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
}

function safeImageNode(src, alt = '', cls = '') {
  const raw = String(src || '').trim();
  const isData = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(raw);
  const href = isData ? raw : safeHttps(raw);
  if (!href) return null;
  const img = h('img', { src: href, alt, class: cls, loading: 'lazy' });
  img.addEventListener('error', () => img.remove());
  return img;
}

async function mountEmbed(hostEl) {
  ensureDevanagariFonts();
  const slug = hostEl.dataset.tournament || '';
  const base = (hostEl.dataset.base || new URL('..', import.meta.url).href).replace(/\/+$/, '');
  if (!slug) return;

  const shadow = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
  shadow.addEventListener('click', (e) => {
    if (contactOpen && !e.target.closest?.('.contact-wrap')) { contactOpen = false; render(); }
  });
  const style = h('style', {}, SHADOW_CSS);
  const root = h('div', { class: 'wrap' }, h('div', { class: 'card' }, 'Loading live volleyball scoreboard...'));
  shadow.replaceChildren(style, root);

  let lang = localStorage.getItem('vz_lang_v2') === 'hi' ? 'hi' : 'en';
  let fbCfg = null;
  let tid = null;
  let siteSettings = {};
  let cold = { meta: null, teams: [], groups: [], fixtures: [], results: [], adjustments: [], promo: null, layout: null };
  let mediaCache = new Map();
  let liveMap = {};
  let activeCourt = '1';
  let userPickedCourt = false;
  let bannerIdx = 0;
  let contactOpen = false;
  let lastColdVer = null;
  let lastLiveSig = '';
  let lastPromoTs = 0;
  let pollCount = 0;
  let pollTimer = null;

  const restGet = async (path) => {
    const db = fbCfg.databaseURL.replace(/\/+$/, '');
    const res = await fetch(`${db}/${path}.json`, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  async function resolveMedia(refStr) {
    const raw = String(refStr || '').trim();
    if (!raw) return '';
    if (!raw.startsWith('media:')) return safeHttps(raw);
    if (mediaCache.has(raw)) return mediaCache.get(raw);
    const id = raw.slice(6);
    try {
      const rec = await restGet(`pub/${tid}/media/${id}`);
      const valid = rec && rec.dataUrl && Number(rec.expiresAt || 0) > Date.now() ? rec.dataUrl : '';
      mediaCache.set(raw, valid);
      return valid;
    } catch {
      mediaCache.set(raw, '');
      return '';
    }
  }

  function asyncImgSlot(refStr, alt = '', cls = '', styleObj = null) {
    const slot = h('div');
    if (refStr) {
      resolveMedia(refStr).then((src) => {
        const img = safeImageNode(src, alt, cls);
        if (img) {
          if (styleObj) Object.assign(img.style, styleObj);
          slot.replaceChildren(img);
        }
      });
    }
    return slot;
  }

  async function loadCold() {
    const [site, meta, teams, groups, fixtures, results, adj, promo, layout] = await Promise.all([
      restGet('site/settings').catch(() => ({})),
      restGet(`pub/${tid}/meta`),
      restGet(`pub/${tid}/teams`),
      restGet(`pub/${tid}/groups`),
      restGet(`pub/${tid}/fixtures`),
      restGet(`pub/${tid}/results`),
      restGet(`pub/${tid}/adjustments`),
      restGet(`pub/${tid}/promo`),
      restGet(`pub/${tid}/layout`)
    ]);
    siteSettings = site || {};
    cold = {
      meta: meta || {},
      teams: teams ? Object.entries(teams).map(([id, v]) => ({ id, ...v })) : [],
      groups: groups ? Object.entries(groups).map(([id, v]) => ({ id, ...v })) : [],
      fixtures: fixtures ? Object.entries(fixtures).map(([id, v]) => ({ id, ...v })) : [],
      results: results ? Object.entries(results).map(([id, v]) => ({ id, ...v })) : [],
      adjustments: adj ? Object.entries(adj).map(([id, v]) => ({ id, ...v })) : [],
      promo: promo || {},
      layout: layout || { sections: [] }
    };
    const courts = Array.isArray(cold.meta.courts) && cold.meta.courts.length ? cold.meta.courts.map(String) : ['1'];
    if (!courts.includes(activeCourt)) activeCourt = courts[0];
    if (cold.meta.accentColor) {
      root.style.setProperty('--vz-accent', cold.meta.accentColor);
      root.style.setProperty('--vz-on-accent', contrastOn(cold.meta.accentColor));
    }
  }

  const label = (en, hi) => (lang === 'hi' ? (hi || en) : (en || hi));
  const teamName = (id) => cold.teams.find((t) => t.id === id)?.name || id;

  function renderScoreboardSection(sec) {
    const courts = Array.isArray(cold.meta.courts) && cold.meta.courts.length ? cold.meta.courts.map(String) : ['1'];
    const st = liveMap?.[activeCourt] || null;
    const card = h('section', { class: 'card' });

    const head = h('div', { class: 'between', style: { marginBottom: '12px' } },
      h('h2', { style: { margin: 0 } }, label(sec.titleEn || 'Live Scoreboard', sec.titleHi || 'लाइव स्कोरबोर्ड')),
      h('div', { class: 'row' },
        ...(courts.length > 1 ? courts.map((c) => h('button', {
          type: 'button',
          class: `btn ${c === activeCourt ? '' : 'tonal'}`,
          onClick: () => { userPickedCourt = true; activeCourt = c; render(); }
        }, `${label('Court', 'कोर्ट')} ${c}`)) : []),
        st && st.st !== 'idle' ? h('span', { class: 'badge live' }, label('LIVE (~5s)', 'लाइव (~5 सेकंड)')) : null
      )
    );
    card.appendChild(head);

    if (!st || st.st === 'idle') {
      card.appendChild(h('p', { class: 'muted' }, label('No match live right now.', 'अभी कोई मैच लाइव नहीं है।')));
      return card;
    }

    const d = deriveMatch(st);
    const showSetWin = st.lastSetWin && st.winBannerAt && (Date.now() - st.winBannerAt < 7500);

    if (d.matchWinner) {
      card.appendChild(h('div', { class: 'celebrate' },
        h('div', { class: 'cel-kicker' }, label('MATCH WON!', 'मैच जीता!')),
        h('div', { style: { fontSize: '1.5rem', fontWeight: 800 } }, d.matchWinner === 'A' ? st.aName : st.bName),
        h('div', { class: 'cel-score' }, `${d.setsA} – ${d.setsB}`)
      ));
    } else if (d.setWinner || showSetWin) {
      const info = d.setWinner
        ? { setNo: d.currentSet, winnerName: d.setWinner === 'A' ? st.aName : st.bName, a: st.aPts, b: st.bPts }
        : st.lastSetWin;
      card.appendChild(h('div', { class: 'celebrate' },
        h('div', { class: 'cel-kicker' }, label(`SET ${info.setNo} WON!`, `सेट ${info.setNo} जीता!`)),
        h('div', { style: { fontSize: '1.5rem', fontWeight: 800 } }, info.winnerName),
        h('div', { class: 'cel-score' }, `${info.a} – ${info.b}`)
      ));
    }

    // Break Banner Takeover inside Scoreboard Card (keeps compact score strip visible)
    const banners = (!cold.promo?.hiddenByAdmin?.banners && cold.promo?.banners)
      ? (Array.isArray(cold.promo.banners) ? cold.promo.banners : Object.values(cold.promo.banners)).filter((b) => b && b.enabled)
      : [];
    const allowBreakTakeover = (cold.layout?.sections || []).some((s) => s.type === 'breakBanners' && s.enabled);

    if (st.st === 'paused' && allowBreakTakeover && banners.length) {
      const b = banners[bannerIdx % banners.length];
      card.appendChild(h('div', { class: 'compact-strip' },
        h('span', {}, `${st.aName} ${st.aPts} (${d.setsA})  vs  ${st.bName} ${st.bPts} (${d.setsB})`),
        h('span', { class: 'badge warn' }, `${st.pause?.reason || label('Paused', 'रुका हुआ')}`)
      ));
      const box = h('div', { class: 'break-box' },
        asyncImgSlot(b.imageUrl, b.headline || 'Break'),
        h('div', { class: 'break-body' },
          h('h3', {}, b.headline || st.pause?.reason || 'Break'),
          b.text ? h('p', {}, b.text) : null
        )
      );
      card.appendChild(box);
      return card;
    }

    card.appendChild(h('div', { class: 'row', style: { justifyContent: 'center', marginBottom: '12px' } },
      h('span', { class: 'badge' }, `${label('Set', 'सेट')} ${d.currentSet}/${d.rules.totalSets}`),
      d.matchPoint ? h('span', { class: 'badge live' }, label('MATCH POINT', 'मैच पॉइंट')) : null,
      !d.matchPoint && d.setPoint ? h('span', { class: 'badge warn' }, label('SET POINT', 'सेट पॉइंट')) : null,
      d.isDeuce ? h('span', { class: 'badge warn' }, label('DEUCE', 'ड्यूस')) : null
    ));

    card.appendChild(h('div', { class: 'hero-grid' },
      h('div', { class: 'team-box', style: { '--tc': st.aCol || '#1B6B52' } },
        h('h3', {}, st.aName, st.srv === 'A' ? ' •' : ''),
        h('div', { class: 'score' }, String(st.aPts)),
        h('span', { class: 'badge ok' }, `${label('Sets', 'सेट')}: ${d.setsA}`)
      ),
      h('strong', { class: 'vs muted' }, 'VS'),
      h('div', { class: 'team-box', style: { '--tc': st.bCol || '#1D4ED8' } },
        h('h3', {}, st.bName, st.srv === 'B' ? ' •' : ''),
        h('div', { class: 'score' }, String(st.bPts)),
        h('span', { class: 'badge ok' }, `${label('Sets', 'सेट')}: ${d.setsB}`)
      )
    ));

    if (st.matchNote && String(st.matchNote).trim()) {
      card.appendChild(h('div', { class: 'card tonal', style: { marginTop: '10px', padding: '10px 14px', textAlign: 'center', fontWeight: 700 } }, st.matchNote));
    }
    if (Array.isArray(st.hist) && st.hist.length) {
      card.appendChild(h('div', { class: 'pills' }, ...st.hist.map((s, i) => h('span', { class: 'pill' }, `S${i + 1}: ${s.a}–${s.b}`))));
    }
    return card;
  }

  function renderFooter() {
    const credit = siteSettings.creditText || 'Powered by VollyZync';
    const fs = Math.max(10, Math.min(20, Number(siteSettings.creditFontSize || 13)));
    const btns = Array.isArray(siteSettings.contactButtons) && siteSettings.contactButtons.length
      ? siteSettings.contactButtons.slice(0, 4)
      : [{ label: 'Contact', url: 'https://github.com' }];

    const anchor = h('div', { class: 'contact-wrap' });
    if (!contactOpen) {
      anchor.appendChild(h('button', {
        type: 'button', class: 'btn tonal',
        onClick: (e) => { e.stopPropagation(); contactOpen = true; render(); }
      }, label('Contact', 'संपर्क')));
    } else {
      const card = h('div', { class: 'contact-card' },
        h('div', { class: 'between' },
          h('strong', {}, label('Contact', 'संपर्क')),
          h('button', { type: 'button', class: 'btn out', style: { minHeight: '38px', padding: '0 10px' }, onClick: () => { contactOpen = false; render(); } }, '✕')
        ),
        h('div', { class: 'contact-grid' }, ...btns.map((b) => {
          const href = safeHttps(b.url, true);
          return href
            ? h('a', { class: 'btn tonal', href, target: (href.startsWith('mailto:') || href.startsWith('tel:')) ? null : '_blank', rel: (href.startsWith('mailto:') || href.startsWith('tel:')) ? null : 'noopener noreferrer' }, b.label || 'Link')
            : h('span', { class: 'badge' }, b.label || 'Link');
        }))
      );
      card.addEventListener('keydown', (e) => { if (e.key === 'Escape') { contactOpen = false; render(); } });
      anchor.appendChild(card);
    }

    return h('footer', { class: 'footer' },
      h('span', { class: 'badge', style: { fontSize: `${fs}px` } }, credit),
      anchor
    );
  }

  function render() {
    root.replaceChildren();
    const sections = Array.isArray(cold.layout?.sections) && cold.layout.sections.length
      ? cold.layout.sections
      : [{ type: 'hero', enabled: true }, { type: 'live', enabled: true }, { type: 'results', enabled: true }, { type: 'table', enabled: true }, { type: 'fixtures', enabled: true }];

    root.appendChild(h('div', { class: 'between' },
      h('strong', {}, cold.meta?.name || slug),
      h('button', {
        type: 'button', class: 'btn out',
        onClick: () => {
          lang = lang === 'en' ? 'hi' : 'en';
          localStorage.setItem('vz_lang_v2', lang);
          render();
        }
      }, lang === 'en' ? 'हिंदी में देखें' : 'View in English')
    ));

    for (const sec of sections) {
      if (!sec.enabled) continue;
      if (sec.type === 'hero') {
        root.appendChild(h('section', { class: 'card tonal' },
          cold.meta?.posterRef ? asyncImgSlot(cold.meta.posterRef, cold.meta.name || slug, 'poster') : null,
          h('h2', {}, cold.meta?.name || slug),
          cold.meta?.venue ? h('p', { class: 'muted' }, cold.meta.venue) : null,
          (cold.meta?.startDate || cold.meta?.endDate) ? h('p', { class: 'muted' }, `${cold.meta.startDate || ''} ${cold.meta.endDate ? '— ' + cold.meta.endDate : ''}`) : null
        ));
      } else if (sec.type === 'ticker' && !cold.promo?.hiddenByAdmin?.ticker) {
        const lines = (Array.isArray(cold.promo?.ticker) ? cold.promo.ticker : Object.values(cold.promo?.ticker || {}))
          .filter((x) => x && x.enabled && x.text).map((x) => x.text);
        if (lines.length) root.appendChild(h('div', { class: 'ticker' }, h('div', { class: 'ticker-in' }, lines.join('   •   '))));
      } else if (sec.type === 'live') {
        root.appendChild(renderScoreboardSection(sec));
      } else if (sec.type === 'message' && !cold.promo?.hiddenByAdmin?.message && (cold.promo?.message?.title || cold.promo?.message?.body)) {
        const m = cold.promo.message;
        const href = safeHttps(m.btnUrl);
        root.appendChild(h('section', { class: 'card tonal' },
          h('h3', {}, m.title || label(sec.titleEn, sec.titleHi)),
          m.body ? h('p', {}, m.body) : null,
          href ? h('div', { style: { marginTop: '10px' } }, h('a', { class: 'btn', href, target: '_blank', rel: 'noopener noreferrer' }, m.btnLabel || 'Open')) : null
        ));
      } else if (sec.type === 'results') {
        const sorted = [...cold.results].sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0)).slice(0, 12);
        root.appendChild(h('section', { class: 'card' },
          h('h2', {}, label(sec.titleEn || 'Results', sec.titleHi || 'रिज़ल्ट')),
          sorted.length
            ? h('div', { class: 'grid2' }, ...sorted.map((r) => h('div', { class: 'card tonal' },
                h('div', { class: 'between' }, h('span', { class: 'muted' }, r.round || r.label || ''), h('strong', {}, `${r.setsA} – ${r.setsB}`)),
                h('div', {}, `${teamName(r.aId)} vs ${teamName(r.bId)}`),
                h('div', { class: 'muted' }, (r.sets || []).map((s) => `${s.a}–${s.b}`).join(', '))
              )))
            : h('p', { class: 'muted' }, label('No results yet.', 'अभी कोई रिज़ल्ट नहीं है।'))
        ));
      } else if (sec.type === 'table') {
        const useGroups = cold.meta?.useGroups !== false && cold.groups.length > 0;
        const grps = useGroups ? cold.groups : [{ id: null, name: '' }];
        const card = h('section', { class: 'card' }, h('h2', {}, label(sec.titleEn || 'Standings Table', sec.titleHi || 'अंक तालिका')));
        for (const g of grps) {
          const rows = computeStandings({
            teams: cold.teams, results: cold.results, adjustments: cold.adjustments,
            pointsSystem: cold.meta?.pointsSystem, tieBreakers: cold.meta?.tieBreakers, groupId: g.id
          });
          if (g.id && !rows.length) continue;
          if (g.name) card.appendChild(h('h3', { style: { marginTop: '8px' } }, g.name));
          card.appendChild(h('div', { class: 'tbl-wrap' },
            h('table', {},
              h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Team'), h('th', { class: 'num' }, 'P'), h('th', { class: 'num' }, 'W'), h('th', { class: 'num' }, 'L'), h('th', { class: 'num' }, 'Sets'), h('th', { class: 'num' }, 'Pts'))),
              h('tbody', {}, ...rows.map((r) => h('tr', {},
                h('td', {}, String(r.rank)), h('td', {}, h('strong', {}, r.name)),
                h('td', { class: 'num' }, String(r.played)), h('td', { class: 'num' }, String(r.won)),
                h('td', { class: 'num' }, String(r.lost)), h('td', { class: 'num' }, `${r.setsWon}:${r.setsLost}`),
                h('td', { class: 'num' }, h('strong', {}, String(r.points)))
              )))
            )
          ));
        }
        root.appendChild(card);
      } else if (sec.type === 'fixtures') {
        const upcoming = cold.fixtures.filter((f) => f.status !== 'done').sort((a, b) => (a.order || 0) - (b.order || 0));
        root.appendChild(h('section', { class: 'card' },
          h('h2', {}, label(sec.titleEn || 'Upcoming Fixtures', sec.titleHi || 'आगामी मैच')),
          upcoming.length
            ? h('div', { class: 'grid2' }, ...upcoming.map((f) => {
                const sched = [f.scheduledDate, f.scheduledTime].filter(Boolean).join(' · ') || label('Date & Time TBD', 'तारीख़ और समय बाद में');
                const matchLink = `${base}/index.html#/t/${encodeURIComponent(slug)}/match/${encodeURIComponent(f.id)}`;
                return h('div', { class: 'card tonal' },
                  h('span', { class: `badge ${f.status === 'live' ? 'live' : ''}` }, f.round || f.status),
                  h('h3', { style: { marginTop: '6px' } }, `${teamName(f.aId)} vs ${teamName(f.bId)}`),
                  h('div', { class: 'muted', style: { marginBottom: '8px' } }, `${label('Court', 'कोर्ट')} ${f.court || '1'} · ${sched}`),
                  h('a', { class: 'btn out', href: matchLink, target: '_blank', rel: 'noopener noreferrer', style: { minHeight: '38px', fontSize: '0.875rem' } }, label('Open Match', 'मैच खोलें'))
                );
              }))
            : h('p', { class: 'muted' }, label('No upcoming fixtures.', 'कोई आगामी मैच नहीं।'))
        ));
      } else if (sec.type === 'prizes' && !cold.promo?.hiddenByAdmin?.prizes) {
        const prizes = Array.isArray(cold.promo?.prizes) ? cold.promo.prizes : Object.values(cold.promo?.prizes || {});
        if (prizes.length) {
          root.appendChild(h('section', { class: 'card' },
            h('h2', {}, label(sec.titleEn || 'Prizes', sec.titleHi || 'इनाम')),
            h('div', { class: 'grid2' }, ...prizes.map((pz) => h('div', { class: 'card tonal' },
              asyncImgSlot(pz.imageUrl, pz.rank || 'Prize', '', { width: '100%', aspectRatio: '16/9', objectFit: 'cover', borderRadius: '12px', marginBottom: '8px' }),
              h('span', { class: 'badge' }, pz.rank || ''),
              h('h3', { style: { marginTop: '6px' } }, pz.prize || ''),
              pz.sponsor ? h('p', { class: 'muted' }, pz.sponsor) : null
            )))
          ));
        }
      } else if (sec.type === 'sponsors' && Array.isArray(sec.items) && sec.items.length) {
        const row = h('div', { class: 'row', style: { justifyContent: 'center', gap: '16px' } });
        for (const sp of sec.items) {
          const img = safeImageNode(sp.logoUrl, sp.name || 'Sponsor');
          if (img) { img.style.maxHeight = '48px'; row.appendChild(img); }
          else if (sp.name) row.appendChild(h('span', { class: 'badge' }, sp.name));
        }
        root.appendChild(h('section', { class: 'card tonal' }, h('h3', { style: { textAlign: 'center' } }, label(sec.titleEn, sec.titleHi)), row));
      } else if (sec.type === 'about') {
        const txt = label(cold.meta?.aboutEn, cold.meta?.aboutHi);
        if (txt) root.appendChild(h('section', { class: 'card' }, h('h2', {}, label(sec.titleEn, sec.titleHi)), h('p', { style: { whiteSpace: 'pre-line' } }, txt)));
      } else if (sec.type === 'venue' && (cold.meta?.venue || cold.meta?.mapUrl)) {
        const mapHref = safeHttps(cold.meta.mapUrl);
        root.appendChild(h('section', { class: 'card' },
          h('h2', {}, label(sec.titleEn || 'Venue', sec.titleHi || 'स्थान')),
          cold.meta.venue ? h('p', {}, cold.meta.venue) : null,
          mapHref ? h('div', { style: { marginTop: '10px' } }, h('a', { class: 'btn tonal', href: mapHref, target: '_blank', rel: 'noopener noreferrer' }, label('Open in Maps', 'मैप में खोलें'))) : null
        ));
      } else if (sec.type === 'social' && Array.isArray(sec.links) && sec.links.length) {
        root.appendChild(h('section', { class: 'card' },
          h('h2', {}, label(sec.titleEn, sec.titleHi)),
          h('div', { class: 'row' }, ...sec.links.map((lk) => {
            const href = safeHttps(lk.url);
            return href ? h('a', { class: 'btn tonal', href, target: '_blank', rel: 'noopener noreferrer' }, lk.label) : null;
          }))
        ));
      } else if (sec.type === 'cta' && Array.isArray(sec.buttons) && sec.buttons.length) {
        root.appendChild(h('section', { class: 'card tonal' },
          h('h2', {}, label(sec.titleEn, sec.titleHi)),
          h('div', { class: 'row' }, ...sec.buttons.map((b) => {
            const href = safeHttps(b.url);
            return href ? h('a', { class: 'btn', href, target: '_blank', rel: 'noopener noreferrer' }, b.label) : null;
          }))
        ));
      } else if (sec.type === 'custom' && (sec.bodyEn || sec.bodyHi || sec.imageUrl)) {
        const box = h('section', { class: 'card' }, h('h2', {}, label(sec.titleEn, sec.titleHi)));
        const img = safeImageNode(sec.imageUrl, sec.titleEn || '');
        if (img) { img.style.width = '100%'; img.style.borderRadius = '16px'; img.style.marginBottom = '10px'; box.appendChild(img); }
        const body = label(sec.bodyEn, sec.bodyHi);
        if (body) box.appendChild(h('p', { style: { whiteSpace: 'pre-line' } }, body));
        root.appendChild(box);
      }
    }

    root.appendChild(h('section', { class: 'card tonal between', style: { border: '1.5px solid #9ab5a8' } },
      h('div', {},
        h('span', { class: 'badge ok' }, label('100% FREE', '100% फ्री')),
        h('h3', { style: { marginTop: '6px' } }, label('Organising a Volleyball Tournament? Create Yours FREE!', 'अपना वॉलीबॉल टूर्नामेंट बिल्कुल फ्री बनाएं!')),
        h('p', { class: 'muted' }, label('Free live scores, auto standings & match links.', 'मुफ्त लाइव स्कोर, अंक तालिका और मैच लिंक।'))
      ),
      h('a', { class: 'btn', href: `${base}/index.html#/create`, target: '_blank', rel: 'noopener noreferrer' }, label('Create Free Tournament', 'फ्री टूर्नामेंट बनाएं'))
    ));
    root.appendChild(renderFooter());
  }

  async function pollLoop() {
    if (document.visibilityState === 'hidden') return;
    try {
      const data = await restGet(`pub/${tid}/live`);
      liveMap = data || {};
      if (!userPickedCourt) {
        const cur = liveMap?.[activeCourt];
        if (!cur || cur.st === 'idle') {
          const firstLive = Object.keys(liveMap).find((c) => liveMap[c] && liveMap[c].st !== 'idle');
          if (firstLive) activeCourt = firstLive;
        }
      }
      let coldReloaded = false;
      const maxVer = Object.values(liveMap).reduce((m, c) => Math.max(m, Number(c?.coldVer || 0)), 0);
      if (lastColdVer !== null && maxVer > lastColdVer) {
        lastColdVer = maxVer;
        await loadCold();
        coldReloaded = true;
      } else if (lastColdVer === null) {
        lastColdVer = maxVer;
        lastPromoTs = Number(cold.promo?.updatedAt || 0);
      }

      // Every 5th poll (~25s live), check tiny promo/updatedAt for mid-match ticker or break banner changes
      pollCount += 1;
      if (pollCount % 5 === 0) {
        try {
          const pts = Number((await restGet(`pub/${tid}/promo/updatedAt`)) || 0);
          if (pts > lastPromoTs) {
            lastPromoTs = pts;
            cold.promo = (await restGet(`pub/${tid}/promo`)) || {};
            coldReloaded = true;
          }
        } catch { /* ignore */ }
      }

      const activeSt = liveMap?.[activeCourt];
      const winActive = Boolean(activeSt?.winBannerAt && Date.now() - activeSt.winBannerAt < 7500);
      const nextSig = `${JSON.stringify(liveMap)}|${winActive}|${bannerIdx}`;
      if (coldReloaded || nextSig !== lastLiveSig) {
        lastLiveSig = nextSig;
        render();
      }

      const hasLive = Object.values(liveMap).some((c) => c?.st === 'live' || c?.st === 'pendingSet');
      const hasPause = Object.values(liveMap).some((c) => c?.st === 'paused');
      const delay = hasLive ? 5000 : (hasPause ? 15000 : 60000);
      pollTimer = setTimeout(pollLoop, Math.round(delay * (0.85 + Math.random() * 0.3)));
    } catch {
      pollTimer = setTimeout(pollLoop, 12000);
    }
  }

  try {
    fbCfg = await fetch(`${base}/firebase-config.json`).then((r) => r.json());
    tid = await restGet(`pub/slugs/${slug}`);
    if (!tid) {
      root.replaceChildren(h('div', { class: 'card' }, `Tournament "${slug}" not found.`));
      return;
    }
    await loadCold();
    render();
    pollLoop();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { clearTimeout(pollTimer); pollLoop(); }
      else clearTimeout(pollTimer);
    });
    setInterval(() => { bannerIdx += 1; if (liveMap?.[activeCourt]?.st === 'paused') render(); }, 8000);
  } catch (err) {
    root.replaceChildren(h('div', { class: 'card' }, `Could not load scoreboard: ${err?.message || 'Network error'}`));
  }
}

for (const node of document.querySelectorAll('.vz-embed[data-tournament]')) {
  mountEmbed(node);
}
