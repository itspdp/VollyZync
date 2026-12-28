/**
 * Super Admin Site Settings (v2.2)
 * - Auto-Approve New Tournaments ON/OFF
 * - Global Info Edit Limit ON/OFF + Default Max Edits + Bulk Apply / Remove / Reset for ALL Tournaments
 * - Admin WhatsApp Number, Branding, 6-Colour Seed, Spark Transport, Footer 4-Button Contact Card (mailto:/tel:/https:)
 */
import { el, clearNode, isValidHttpsUrl, safeUrl, safeImg, getContrastColor } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbSet, dbUpdate, getSiteConfig } from '../../core/firebase.js';
import { showSnackbar, confirmDialog } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';

const ICONS = ['mail', 'github', 'whatsapp', 'instagram', 'phone', 'web', 'youtube', 'telegram'];

export function mountAdminSettings(container, { onSettingsChanged = null } = {}) {
  clearNode(container);
  let destroyed = false;
  const root = el('div', { class: 'stack', style: { maxWidth: '780px' } });
  container.appendChild(root);

  async function bulkUpdateAllTournaments(mode, defaultMax) {
    const idx = (await dbGet('pub/index')) || {};
    const tids = Object.keys(idx);
    if (!tids.length) { showSnackbar('No tournaments found.'); return; }
    const msg = mode === 'reset'
      ? `Reset info edit count to 0 for all ${tids.length} tournament(s)?`
      : (mode === 'remove' ? `Remove info edit limit (make unlimited) for all ${tids.length} tournament(s)?` : `Apply ${defaultMax}-edit info limit to all ${tids.length} tournament(s)?`);
    const ok = await confirmDialog({ title: 'Update All Tournaments', message: msg, confirmLabel: 'Confirm', danger: false });
    if (!ok) return;

    const updates = {};
    for (const tid of tids) {
      if (mode === 'reset') updates[`pub/${tid}/meta/editCount`] = 0;
      else if (mode === 'remove') updates[`pub/${tid}/meta/editLimitDisabled`] = true;
      else {
        updates[`pub/${tid}/meta/editLimitDisabled`] = false;
        updates[`pub/${tid}/meta/maxEdits`] = defaultMax;
      }
    }
    await dbUpdate(updates);
    invalidateColdCache('pub/');
    showSnackbar(`Updated ${tids.length} tournament(s) successfully!`);
  }

  (async () => {
    const stCfg = getSiteConfig() || {};
    const defaults = stCfg.defaults || {};
    const presets = stCfg.themePresets || [];
    const remote = (await dbGet('site/settings')) || {};
    if (destroyed) return;
    const cfg = {
      ...defaults,
      ...remote,
      contactButtons: Array.isArray(remote.contactButtons) && remote.contactButtons.length === 4
        ? remote.contactButtons.map((b) => ({ ...b }))
        : (defaults.contactButtons || []).slice(0, 4).map((b) => ({ ...b }))
    };
    while (cfg.contactButtons.length < 4) cfg.contactButtons.push({ icon: 'web', label: 'Link', url: 'https://example.com' });

    const appName = el('input', { type: 'text', maxLength: 60, value: cfg.appName || 'VollyZync' });
    const tagEn = el('input', { type: 'text', value: cfg.taglineEn || '' });
    const tagHi = el('input', { type: 'text', value: cfg.taglineHi || '' });
    const logoPrev = el('div', { class: 'row', style: { gap: '12px', alignItems: 'center' } });
    const redrawLogoPrev = (url) => {
      clearNode(logoPrev);
      const img = safeImg(url, {
        alt: 'Site logo preview',
        onBroken: () => { clearNode(logoPrev); logoPrev.appendChild(el('span', { class: 'label muted' }, 'Logo image could not be loaded (check https:// URL).')); }
      });
      if (img) {
        img.style.width = '48px'; img.style.height = '48px'; img.style.borderRadius = '12px'; img.style.objectFit = 'cover';
        logoPrev.append(img, el('span', { class: 'label muted' }, 'Header logo preview'));
      } else {
        logoPrev.appendChild(el('span', { class: 'label muted' }, 'Using default volleyball emblem in header.'));
      }
    };
    const logoUrl = el('input', { type: 'url', value: cfg.logoUrl || '', placeholder: 'https://...', onInput: () => redrawLogoPrev(logoUrl.value.trim()) });
    redrawLogoPrev(cfg.logoUrl || '');
    const seedCol = el('input', { type: 'color', value: cfg.seedColor || '#1B6B52', style: { width: '58px', height: '42px', padding: '2px' } });
    const presetRow = el('div', { class: 'row' },
      ...presets.slice(0, 6).map((p) => el('button', {
        type: 'button', class: 'chip',
        style: { background: p.hex, color: getContrastColor(p.hex) },
        onClick: () => { seedCol.value = p.hex; }
      }, p.nameEn.split(' ')[0])),
      seedCol
    );

    const defLang = el('select', {},
      el('option', { value: 'en', selected: cfg.defaultLang !== 'hi' }, 'English (EN)'),
      el('option', { value: 'hi', selected: cfg.defaultLang === 'hi' }, 'Hindi (हिंदी)')
    );
    const autoApproveSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(cfg.autoApproveTournaments) });
    const editLimitGlobalSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: cfg.editLimitEnabled !== false });
    const defaultMaxIn = el('input', { type: 'number', min: '1', max: '99', value: String(cfg.defaultMaxEdits || 5) });
    const adminWaIn = el('input', { type: 'text', inputmode: 'tel', maxLength: 18, value: cfg.adminWhatsapp || '', placeholder: 'e.g. 919876543210' });

    const transMode = el('select', {},
      el('option', { value: 'spark-hybrid', selected: cfg.transportMode !== 'realtime-first' }, 'Spark-Safe Hybrid (Recommended for Free Spark Plan)'),
      el('option', { value: 'realtime-first', selected: cfg.transportMode === 'realtime-first' }, 'Realtime First (Only if <60 viewers or Blaze)')
    );
    const pollLive = el('input', { type: 'number', min: '2000', max: '30000', step: '1000', value: String(cfg.pollLiveMs || 5000) });
    const creditText = el('input', { type: 'text', maxLength: 120, value: cfg.creditText || 'Powered by VollyZync' });
    const fontLbl = el('span', { class: 'badge' }, `${cfg.creditFontSize || 13}px`);
    const fontSlider = el('input', {
      type: 'range', min: '10', max: '20', step: '1', value: String(cfg.creditFontSize || 13),
      onInput: () => { fontLbl.textContent = `${fontSlider.value}px`; }
    });

    const btnGrid = el('div', { class: 'grid-2' });
    const btnInputs = cfg.contactButtons.map((b, idx) => {
      const icSel = el('select', {}, ...ICONS.map((ic) => el('option', { value: ic, selected: b.icon === ic }, ic)));
      const lbIn = el('input', { type: 'text', maxLength: 24, value: b.label || '' });
      const urIn = el('input', { type: 'text', value: b.url || '', placeholder: 'https://..., mailto:..., or tel:...' });
      btnGrid.appendChild(el('div', { class: 'card tonal stack-sm' },
        el('strong', {}, `Contact Button #${idx + 1}`),
        el('div', { class: 'field' }, el('label', {}, 'Icon'), icSel),
        el('div', { class: 'field' }, el('label', {}, 'Label'), lbIn),
        el('div', { class: 'field' }, el('label', {}, 'URL (https://, mailto:, tel:)'), urIn)
      ));
      return { icSel, lbIn, urIn };
    });

    const saveBtn = el('button', {
      type: 'button', class: 'btn filled lg',
      onClick: async () => {
        if (!isValidHttpsUrl(logoUrl.value)) { showSnackbar('Logo URL must start with https://'); return; }
        const contactButtons = [];
        for (const { icSel, lbIn, urIn } of btnInputs) {
          const rawUrl = urIn.value.trim();
          if (rawUrl && !safeUrl(rawUrl, { allowMailto: true, allowTel: true })) {
            showSnackbar(`Invalid contact link "${rawUrl}". Use https://, mailto:, or tel:.`);
            return;
          }
          contactButtons.push({ icon: icSel.value, label: lbIn.value.trim() || 'Link', url: rawUrl });
        }
        const payload = {
          appName: appName.value.trim() || 'VollyZync',
          taglineEn: tagEn.value.trim(),
          taglineHi: tagHi.value.trim(),
          logoUrl: logoUrl.value.trim(),
          seedColor: seedCol.value,
          defaultLang: defLang.value,
          autoApproveTournaments: autoApproveSw.checked,
          editLimitEnabled: editLimitGlobalSw.checked,
          defaultMaxEdits: Math.max(1, parseInt(defaultMaxIn.value, 10) || 5),
          adminWhatsapp: adminWaIn.value.trim(),
          transportMode: transMode.value,
          pollLiveMs: Math.max(2000, parseInt(pollLive.value, 10) || 5000),
          pollPausedMs: 15000,
          pollIdleMs: 60000,
          creditText: creditText.value.trim() || 'Powered by VollyZync',
          creditFontSize: Math.max(10, Math.min(20, parseInt(fontSlider.value, 10) || 13)),
          contactButtons
        };
        try {
          await dbSet('site/settings', payload);
          invalidateColdCache('site/settings');
          onSettingsChanged?.(payload);
          showSnackbar('Site settings saved!');
        } catch (err) { showSnackbar(err?.message || 'Could not save site settings.'); }
      }
    }, t('app.save'));

    root.append(
      el('h2', {}, t('nav.settings')),
      el('div', { class: 'card stack-sm' },
        el('h3', {}, 'Tournament Approval, Edit Limit & Admin WhatsApp'),
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, t('admin.autoApproveLabel')), autoApproveSw),
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, t('admin.editLimitGlobal')), editLimitGlobalSw),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, t('admin.defaultMaxEdits')), defaultMaxIn),
          el('div', { class: 'field' }, el('label', {}, t('admin.adminWaLabel')), adminWaIn)
        ),
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn tonal sm', onClick: () => bulkUpdateAllTournaments('apply', Math.max(1, parseInt(defaultMaxIn.value, 10) || 5)) }, t('admin.applyLimitAll')),
          el('button', { type: 'button', class: 'btn outlined sm', onClick: () => bulkUpdateAllTournaments('remove', 5) }, t('admin.removeLimitAll')),
          el('button', { type: 'button', class: 'btn outlined sm', onClick: () => bulkUpdateAllTournaments('reset', 5) }, t('admin.resetEditsAll'))
        )
      ),
      el('div', { class: 'card stack-sm' },
        el('h3', {}, 'Branding & Language'),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Portal Name'), appName),
          el('div', { class: 'field' }, el('label', {}, 'Default Language'), defLang)
        ),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Tagline (English)'), tagEn),
          el('div', { class: 'field' }, el('label', {}, 'Tagline (Hindi)'), tagHi)
        ),
        el('div', { class: 'field' }, el('label', {}, 'Header Logo URL (https://)'), logoUrl),
        logoPrev,
        el('div', { class: 'label muted' }, 'Tip: WhatsApp & social link previews do not run JavaScript — they read the static og-image.png file in your GitHub repo root. Replace og-image.png (1200×630) to customize the shared home URL card.'),
        el('div', { class: 'field' }, el('label', {}, 'Default Seed Colour'), presetRow)
      ),
      el('div', { class: 'card stack-sm' },
        el('h3', {}, 'Spark Scale & Data-Saver Transport'),
        el('div', { class: 'field' }, el('label', {}, 'Viewer Transport Mode'), transMode),
        el('div', { class: 'field' }, el('label', {}, 'Polling Interval When Live (ms)'), pollLive)
      ),
      el('div', { class: 'card stack-sm' },
        el('h3', {}, 'Footer Credit & 4-Button In-Place Contact Card'),
        el('div', { class: 'field' }, el('label', {}, 'Credit Chip Text'), creditText),
        el('div', { class: 'row-between' }, el('label', {}, 'Credit Font Size (10–20px)'), fontLbl),
        fontSlider,
        btnGrid
      ),
      saveBtn
    );
  })();

  return () => { destroyed = true; };
}
