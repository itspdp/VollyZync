/**
 * Admin Blogger Page Layout Builder + 2-Line Snippet & OBS Overlay Generator (Section 6.7 & 6.8).
 */
import { el, clearNode, isValidHttpsUrl, copyText } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbUpdate } from '../../core/firebase.js';
import { showSnackbar, openModal } from '../../core/ui.js';
import { defaultLayoutSections } from './tournaments.js';
import { invalidateColdCache } from '../../core/transport.js';

export function mountAdminLayoutBuilder(container, { tid }) {
  clearNode(container);
  let destroyed = false;
  let meta = {};
  let sections = [];
  let hiddenByAdmin = {};

  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  function baseOriginPath() {
    const url = new URL('./', window.location.href);
    return url.href.replace(/\/+$/, '');
  }

  async function load() {
    const [m, lRaw, pRaw] = await Promise.all([
      dbGet(`pub/${tid}/meta`),
      dbGet(`pub/${tid}/layout`),
      dbGet(`pub/${tid}/promo/hiddenByAdmin`)
    ]);
    if (destroyed) return;
    meta = m || {};
    sections = Array.isArray(lRaw?.sections) && lRaw.sections.length ? lRaw.sections : defaultLayoutSections();
    hiddenByAdmin = pRaw || {};
    render();
  }

  function openSectionDetailModal(sec) {
    const enIn = el('input', { type: 'text', value: sec.titleEn || '' });
    const hiIn = el('input', { type: 'text', value: sec.titleHi || '' });
    const body = el('div', { class: 'stack-sm' },
      el('div', { class: 'field' }, el('label', {}, 'Section Title (English)'), enIn),
      el('div', { class: 'field' }, el('label', {}, 'Section Title (Hindi)'), hiIn)
    );

    let extraGetter = () => ({});

    if (sec.type === 'sponsors') {
      const area = el('textarea', {
        rows: 5,
        placeholder: 'One per line: Sponsor Name | https://logo-url.png',
        value: (sec.items || []).map((x) => `${x.name} | ${x.logoUrl || ''}`).join('\n')
      });
      body.appendChild(el('div', { class: 'field' }, el('label', {}, 'Sponsors (Name | https://logoUrl per line)'), area));
      extraGetter = () => ({
        items: area.value.split(/\r?\n/).map((line) => {
          const [name = '', logoUrl = ''] = line.split('|').map((s) => s.trim());
          return name || logoUrl ? { name, logoUrl } : null;
        }).filter(Boolean)
      });
    } else if (sec.type === 'custom') {
      const bEn = el('textarea', { rows: 3, value: sec.bodyEn || '' });
      const bHi = el('textarea', { rows: 3, value: sec.bodyHi || '' });
      const imgIn = el('input', { type: 'url', value: sec.imageUrl || '', placeholder: 'https://...' });
      body.append(
        el('div', { class: 'field' }, el('label', {}, 'Body Text (English)'), bEn),
        el('div', { class: 'field' }, el('label', {}, 'Body Text (Hindi)'), bHi),
        el('div', { class: 'field' }, el('label', {}, 'Optional Image URL (https://)'), imgIn)
      );
      extraGetter = () => ({ bodyEn: bEn.value, bodyHi: bHi.value, imageUrl: imgIn.value.trim() });
    } else if (sec.type === 'social' || sec.type === 'cta') {
      const key = sec.type === 'social' ? 'links' : 'buttons';
      const area = el('textarea', {
        rows: 5,
        placeholder: 'One per line: Label | https://url',
        value: (sec[key] || []).map((x) => `${x.label} | ${x.url}`).join('\n')
      });
      body.appendChild(el('div', { class: 'field' }, el('label', {}, 'Buttons / Links (Label | https://url per line)'), area));
      extraGetter = () => ({
        [key]: area.value.split(/\r?\n/).map((line) => {
          const [label = '', url = ''] = line.split('|').map((s) => s.trim());
          return label && isValidHttpsUrl(url) ? { label, url } : null;
        }).filter(Boolean)
      });
    }

    openModal({
      title: `Configure: ${sec.type}`,
      body,
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'),
          variant: 'filled',
          onClick: (d) => {
            sec.titleEn = enIn.value.trim();
            sec.titleHi = hiIn.value.trim();
            Object.assign(sec, extraGetter());
            d.close();
            render();
          }
        }
      ]
    });
  }

  async function saveAll() {
    try {
      await dbUpdate({
        [`pub/${tid}/layout`]: { sections },
        [`pub/${tid}/promo/hiddenByAdmin`]: hiddenByAdmin,
        [`pub/${tid}/promo/updatedAt`]: Date.now()
      });
      invalidateColdCache(`pub/${tid}`);
      showSnackbar('Page layout saved!');
    } catch (err) {
      showSnackbar(err?.message || 'Could not save layout.');
    }
  }

  function render() {
    clearNode(root);
    const base = baseOriginPath();
    const slug = meta.slug || 'slug';
    const snippet = `<div class="vz-embed" data-tournament="${slug}" data-base="${base}"></div>\n<script type="module" src="${base}/embed/embed.js?v=2"></script>`;
    const obsUrl = `${base}/index.html#/overlay?t=${encodeURIComponent(slug)}&court=1&s=1&lang=en`;

    root.appendChild(el('div', { class: 'grid-2' },
      el('div', { class: 'card tonal stack-sm' },
        el('h3', {}, t('admin.bloggerSnippet')),
        el('p', { class: 'label muted' }, 'Paste these 2 lines into Blogger HTML view once. Future layout edits update live automatically.'),
        el('textarea', { rows: 3, readOnly: true, value: snippet, style: { fontFamily: 'monospace', fontSize: '0.875rem' } }),
        el('button', { type: 'button', class: 'btn filled sm', onClick: async () => { const ok = await copyText(snippet); showSnackbar(ok ? t('app.copied') : 'Copy failed.'); } }, 'Copy Snippet')
      ),
      el('div', { class: 'card tonal stack-sm' },
        el('h3', {}, t('admin.obsUrl')),
        el('p', { class: 'label muted' }, '1920x1080 Browser Source. Supports &court=1, &s=1, &lang=hi, &bg=green.'),
        el('textarea', { rows: 3, readOnly: true, value: obsUrl, style: { fontFamily: 'monospace', fontSize: '0.875rem' } }),
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn filled sm', onClick: async () => { const ok = await copyText(obsUrl); showSnackbar(ok ? t('app.copied') : obsUrl); } }, 'Copy OBS URL'),
          el('a', { class: 'btn outlined sm', href: `#/overlay?t=${encodeURIComponent(slug)}&court=1&s=0.6&bg=green`, target: '_blank' }, 'Preview')
        )
      )
    ));

    const modBox = el('div', { class: 'card stack-sm' }, el('h3', {}, 'Organiser Content Moderation (Admin Override)'));
    const modRow = el('div', { class: 'row' });
    for (const key of ['message', 'ticker', 'prizes', 'banners']) {
      const hidden = Boolean(hiddenByAdmin[key]);
      modRow.appendChild(el('button', {
        type: 'button',
        class: `chip ${hidden ? 'selected' : 'outlined'}`,
        onClick: () => { hiddenByAdmin[key] = !hidden; render(); }
      }, hidden ? `${key}: Hidden` : `${key}: Visible`));
    }
    modBox.appendChild(modRow);
    root.appendChild(modBox);

    root.appendChild(el('div', { class: 'row-between' },
      el('h2', {}, 'Blogger Page Sections Order'),
      el('button', { type: 'button', class: 'btn filled', onClick: saveAll }, t('app.save'))
    ));

    const list = el('div', { class: 'stack-sm' });
    sections.forEach((sec, idx) => {
      const sw = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(sec.enabled), onChange: () => { sec.enabled = sw.checked; } });
      list.appendChild(el('div', { class: 'card row-between' },
        el('div', { class: 'row' },
          sw,
          el('div', {},
            el('strong', {}, `${sec.titleEn || sec.type} / ${sec.titleHi || ''}`),
            el('div', { class: 'label muted' }, `Type: ${sec.type}`)
          )
        ),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'icon-btn', disabled: idx === 0, onClick: () => { [sections[idx - 1], sections[idx]] = [sections[idx], sections[idx - 1]]; render(); } }, '↑'),
          el('button', { type: 'button', class: 'icon-btn', disabled: idx === sections.length - 1, onClick: () => { [sections[idx + 1], sections[idx]] = [sections[idx], sections[idx + 1]]; render(); } }, '↓'),
          el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openSectionDetailModal(sec) }, t('app.edit'))
        )
      ));
    });
    root.appendChild(list);
  }

  load();
  return () => { destroyed = true; };
}
