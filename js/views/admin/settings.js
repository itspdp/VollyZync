/**
 * Super Admin Site Settings (v2.1)
 * - Auto-Approve New Tournaments ON/OFF toggle
 * - Admin WhatsApp Number for Organiser approval messages
 * - 6-Colour seed presets, Spark-Safe Hybrid transport, Footer Credit + 4 editable Contact Buttons (supports mailto:, tel:, https://)
 */
import { el, clearNode, isValidHttpsUrl, safeUrl, getContrastColor } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbSet, getSiteConfig } from '../../core/firebase.js';
import { showSnackbar } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';

const ICONS = ['mail', 'github', 'whatsapp', 'instagram', 'phone', 'web', 'youtube', 'telegram'];

export function mountAdminSettings(container, { onSettingsChanged = null } = {}) {
  clearNode(container);
  let destroyed = false;
  const root = el('div', { class: 'stack', style: { maxWidth: '780px' } });
  container.appendChild(root);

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
    const logoUrl = el('input', { type: 'url', value: cfg.logoUrl || '', placeholder: 'https://...' });
    const seedCol = el('input', { type: 'color', value: cfg.seedColor || '#1B6B52', style: { width: '64px', height: '48px' } });
    const presetRow = el('div', { class: 'row' },
      ...presets.slice(0, 6).map((p) => el('button', {
        type: 'button', class: 'chip',
        style: { background: p.hex, color: getContrastColor(p.hex), minHeight: '40px' },
        onClick: () => { seedCol.value = p.hex; }
      }, p.nameEn.split(' ')[0])),
      seedCol
    );

    const defLang = el('select', {},
      el('option', { value: 'en', selected: cfg.defaultLang !== 'hi' }, 'English (EN)'),
      el('option', { value: 'hi', selected: cfg.defaultLang === 'hi' }, 'Hindi (हिंदी)')
    );
    const autoApproveSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(cfg.autoApproveTournaments) });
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
      // Use type="text" so mailto: and tel: links are never blocked by browser URL validation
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
          adminWhatsapp: adminWaIn.value.trim(),
          transportMode: transMode.value,
          pollLiveMs: Math.max(2000, parseInt(pollLive.value, 10) || 5000),
          pollPausedMs: 15000,
          pollIdleMs: 60000,
          creditText: creditText.value.trim() || 'Powered by VollyZync',
          creditFontSize: Math.max(10, Math.min(20, parseInt(fontSlider.value, 10) || 13)),
          contactButtons
        };
        await dbSet('site/settings', payload);
        invalidateColdCache('site/settings');
        onSettingsChanged?.(payload);
        showSnackbar('Site settings saved!');
      }
    }, t('app.save'));

    root.append(
      el('h2', {}, t('nav.settings')),
      el('div', { class: 'card stack-sm' },
        el('h3', {}, 'Tournament Approval & Admin WhatsApp'),
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, t('admin.autoApproveLabel')), autoApproveSw),
        el('div', { class: 'field' }, el('label', {}, t('admin.adminWaLabel')), adminWaIn)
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
        el('div', { class: 'field' }, el('label', {}, 'Logo URL (https://)'), logoUrl),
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
