/**
 * Admin Tournaments Manager:
 * - Guided 6-step Tournament Creation Stepper:
 *   1. Name, Slug, Colour & Tournament Poster (up to 5 MB upload with 10-day expiry OR https:// URL)
 *   2. Dates, Venue, Map & Courts
 *   3. Default Rules & Standings Points System
 *   4. Teams — supports BOTH "No Group (Single Open Table)" AND "Group-Wise (Pools)"
 *   5. Guarded Round-Robin Auto-Fixtures (blank date & time, anti-spam capped)
 *   6. Visibility Status & Private Share Link
 * - Edit modal (with 10-day Poster picker), Duplicate, and Typed-Slug Delete.
 */
import { el, clearNode, slugify, randomId, isValidHttpsUrl, isValidImageRef, getContrastColor, safeImg, m3Icon } from '../../core/dom.js';
import { compressImageFile, resolveImageRef } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbUpdate, getSiteConfig } from '../../core/firebase.js';
import {
  DEFAULT_RULES, DEFAULT_POINTS_SYSTEM, DEFAULT_TIE_BREAKERS, FIXTURE_LIMITS,
  normalizeRules, generateRoundRobinFixtures
} from '../../engine/engine.js';
import { openModal, confirmDialog, showSnackbar, emptyState, createNumberStepper, createImagePicker } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';

const PALETTE = ['#1B6B52', '#1D4ED8', '#B44324', '#4338CA', '#B45309', '#BE123C', '#0F766E', '#7C3AED'];

export function defaultLayoutSections() {
  return [
    { id: 'hero', type: 'hero', enabled: true, titleEn: 'Tournament Cover', titleHi: 'टूर्नामेंट परिचय' },
    { id: 'ticker', type: 'ticker', enabled: true, titleEn: 'Live Ticker', titleHi: 'लाइव टिकर' },
    { id: 'live', type: 'live', enabled: true, titleEn: 'Live Scoreboard', titleHi: 'लाइव स्कोरबोर्ड' },
    { id: 'breakBanners', type: 'breakBanners', enabled: true, titleEn: 'Break Banners', titleHi: 'ब्रेक बैनर' },
    { id: 'message', type: 'message', enabled: true, titleEn: 'Announcement', titleHi: 'अनाउंसमेंट' },
    { id: 'results', type: 'results', enabled: true, titleEn: 'Recent Results', titleHi: 'ताज़ा रिज़ल्ट' },
    { id: 'table', type: 'table', enabled: true, titleEn: 'Standings Table', titleHi: 'अंक तालिका' },
    { id: 'fixtures', type: 'fixtures', enabled: true, titleEn: 'Upcoming Fixtures', titleHi: 'आगामी मैच' },
    { id: 'prizes', type: 'prizes', enabled: true, titleEn: 'Prize Announcements', titleHi: 'इनाम घोषणाएं' },
    { id: 'sponsors', type: 'sponsors', enabled: false, titleEn: 'Sponsors', titleHi: 'स्पॉन्सर', items: [] },
    { id: 'about', type: 'about', enabled: true, titleEn: 'About & Rules', titleHi: 'जानकारी और नियम' },
    { id: 'venue', type: 'venue', enabled: true, titleEn: 'Venue & Map', titleHi: 'स्थान और मैप' },
    { id: 'social', type: 'social', enabled: false, titleEn: 'Follow Us', titleHi: 'हमसे जुड़ें', links: [] },
    { id: 'custom', type: 'custom', enabled: false, titleEn: 'Highlights', titleHi: 'विशेष जानकारी', bodyEn: '', bodyHi: '', imageUrl: '' },
    { id: 'cta', type: 'cta', enabled: false, titleEn: 'Quick Actions', titleHi: 'त्वरित लिंक', buttons: [] }
  ];
}

function parseGroupedTeams(rawText, useGroups, groupCount) {
  const lines = String(rawText || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return { groups: [], teams: [] };

  if (!useGroups) {
    return {
      groups: [],
      teams: lines.map((name) => ({ name, groupName: '' }))
    };
  }

  // Check if user entered explicit headers like "Pool A:" or "Group B:"
  const hasHeaders = lines.some((l) => /:$/.test(l));
  if (hasHeaders) {
    const groups = [];
    const teams = [];
    let currentGroup = 'Pool A';
    for (const line of lines) {
      if (/:$/.test(line)) {
        currentGroup = line.replace(/:+$/, '').trim() || 'Pool A';
        if (!groups.includes(currentGroup)) groups.push(currentGroup);
      } else {
        if (!groups.includes(currentGroup)) groups.push(currentGroup);
        teams.push({ name: line, groupName: currentGroup });
      }
    }
    return { groups, teams };
  }

  // Auto-split evenly across N groups (Pool A, Pool B, ...)
  const n = Math.max(1, Math.min(8, parseInt(groupCount, 10) || 2));
  const groups = Array.from({ length: n }, (_, i) => `Pool ${String.fromCharCode(65 + i)}`);
  const teams = lines.map((name, idx) => ({ name, groupName: groups[idx % n] }));
  return { groups, teams };
}

export function mountAdminTournaments(container, { autoCreate = false, onSelectTid = null } = {}) {
  clearNode(container);
  let destroyed = false;
  let items = [];
  let creating = Boolean(autoCreate);

  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  async function load() {
    clearNode(root);
    root.appendChild(el('div', { class: 'skeleton', style: { height: '140px' } }));
    const raw = (await dbGet('pub/index')) || {};
    if (destroyed) return;
    items = Object.entries(raw).map(([id, v]) => ({ id, ...v }));
    render();
  }

  function render() {
    clearNode(root);
    if (creating) {
      renderCreationStepper();
      return;
    }

    root.appendChild(el('div', { class: 'row-between' },
      el('h2', {}, t('nav.tournaments')),
      el('button', { type: 'button', class: 'btn filled', onClick: () => { creating = true; render(); } }, m3Icon('plus'), t('admin.newTournament'))
    ));

    if (!items.length) {
      root.appendChild(emptyState({
        title: 'No tournaments created yet',
        subtitle: 'Use the guided wizard to publish your first volleyball tournament in 2 minutes.',
        actionLabel: t('admin.newTournament'),
        onAction: () => { creating = true; render(); }
      }));
      return;
    }

    const grid = el('div', { class: 'grid-2' });
    for (const item of items) {
      const posterSlot = el('div');
      if (item.posterRef) {
        resolveImageRef(item.id, item.posterRef).then((src) => {
          if (destroyed || !src) return;
          const img = safeImg(src, { alt: item.name, className: 'tourney-card-poster' });
          if (img) posterSlot.appendChild(img);
        });
      }
      grid.appendChild(el('article', { class: 'card stack-sm', style: { borderTop: `5px solid ${item.accentColor || 'var(--md-primary)'}` } },
        posterSlot,
        el('div', { class: 'row-between' },
          el('span', { class: `badge ${item.status}` }, item.status.toUpperCase()),
          el('span', { class: 'label muted' }, `/${item.slug}`)
        ),
        el('h3', {}, item.name),
        item.venue ? el('p', { class: 'muted' }, item.venue) : null,
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openEditModal(item.id) }, t('app.edit')),
          el('button', { type: 'button', class: 'btn outlined sm', onClick: () => duplicateTournament(item.id) }, 'Duplicate'),
          el('a', { class: 'btn outlined sm', href: `#/t/${encodeURIComponent(item.slug)}` }, 'View'),
          el('button', { type: 'button', class: 'btn danger-tonal sm', onClick: () => deleteTournament(item) }, t('app.delete'))
        )
      ));
    }
    root.appendChild(grid);
  }

  // ==================== Guided 6-Step Creation Stepper ====================
  function renderCreationStepper() {
    let step = 1;
    let posterObjectUrl = '';
    const presets = getSiteConfig()?.themePresets || PALETTE.slice(0, 6).map((hex, i) => ({ nameEn: `Color ${i + 1}`, hex }));

    const draft = {
      name: '',
      slug: '',
      startDate: '',
      endDate: '',
      venue: '',
      mapUrl: '',
      accentColor: '#1B6B52',
      posterUrl: '',
      posterFile: null,
      courtsText: '1',
      rules: { ...DEFAULT_RULES },
      pointsMode: 'volleyball3210',
      useGroups: true,
      groupCount: 2,
      teamsText: '',
      autoRR: true,
      status: 'upcoming',
      shareUrl: ''
    };

    const host = el('div', { class: 'stack', style: { maxWidth: '780px' } });
    root.appendChild(host);

    const redraw = () => {
      clearNode(host);
      const stepLabels = ['1. Name & Poster', '2. Dates & Venue', '3. Rules', '4. Teams & Groups', '5. Fixtures', '6. Publish'];
      host.appendChild(el('div', { class: 'row-between' },
        el('h2', {}, t('admin.newTournament')),
        el('button', { type: 'button', class: 'btn text', onClick: () => { creating = false; render(); } }, t('app.cancel'))
      ));
      host.appendChild(el('div', { class: 'step-bar' },
        ...stepLabels.map((lbl, i) => el('span', { class: `step-pill ${i + 1 === step ? 'active' : (i + 1 < step ? 'done' : '')}` }, lbl))
      ));

      const card = el('div', { class: 'card elevated stack' });

      if (step === 1) {
        const nameIn = el('input', {
          type: 'text', value: draft.name, maxLength: 80, placeholder: 'e.g. Amla Cup Volleyball 2026',
          onInput: () => { draft.name = nameIn.value; if (!slugIn.dataset.edited) { draft.slug = slugify(draft.name); slugIn.value = draft.slug; } }
        });
        const slugIn = el('input', {
          type: 'text', value: draft.slug, maxLength: 50, placeholder: 'amla-cup-2026',
          onInput: () => { slugIn.dataset.edited = '1'; draft.slug = slugify(slugIn.value); }
        });
        const colIn = el('input', { type: 'color', value: draft.accentColor, style: { width: '64px', height: '48px' }, onInput: () => { draft.accentColor = colIn.value; } });
        const swatchRow = el('div', { class: 'row' },
          ...presets.slice(0, 6).map((p) => el('button', {
            type: 'button',
            class: 'chip',
            style: { background: p.hex, color: getContrastColor(p.hex), minHeight: '40px' },
            onClick: () => { draft.accentColor = p.hex; colIn.value = p.hex; }
          }, p.nameEn.split(' ')[0])),
          colIn
        );

        // Poster picker (up to 5 MB upload with 10-day expiry OR https:// URL)
        const posterUrlIn = el('input', {
          type: 'url', value: draft.posterUrl, placeholder: 'https://... or upload poster below (up to 5 MB, 10-day expiry)',
          onChange: () => { draft.posterUrl = posterUrlIn.value.trim(); draft.posterFile = null; redraw(); }
        });
        const posterFileIn = el('input', {
          type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true,
          onChange: () => {
            const f = posterFileIn.files?.[0];
            if (!f) return;
            if (f.size > 5 * 1024 * 1024) {
              showSnackbar('Poster must be 5 MB or smaller.');
              posterFileIn.value = '';
              return;
            }
            draft.posterFile = f;
            draft.posterUrl = '';
            if (posterObjectUrl) URL.revokeObjectURL(posterObjectUrl);
            posterObjectUrl = URL.createObjectURL(f);
            redraw();
          }
        });
        const prevBox = el('div', { class: 'preview-16x9' });
        if (draft.posterFile && posterObjectUrl) {
          prevBox.appendChild(el('img', { src: posterObjectUrl, alt: 'Poster preview' }));
        } else if (draft.posterUrl) {
          const img = safeImg(draft.posterUrl, { alt: 'Poster preview' });
          if (img) prevBox.appendChild(img);
          else prevBox.appendChild(el('span', { class: 'muted' }, 'Enter a valid https:// poster URL'));
        } else {
          prevBox.appendChild(el('span', { class: 'muted' }, 'Optional Tournament Poster (up to 5 MB · auto-expires after 10 days)'));
        }

        card.append(
          el('div', { class: 'field' }, el('label', {}, 'Tournament Name'), nameIn),
          el('div', { class: 'field' }, el('label', {}, 'URL Slug (lowercase letters, numbers, hyphens)'), slugIn),
          el('div', { class: 'field' }, el('label', {}, 'Accent Colour'), swatchRow),
          el('div', { class: 'stack-sm' },
            el('div', { class: 'field', style: { marginBottom: '4px' } }, el('label', {}, 'Tournament Poster (Optional · 5 MB max · 10-day expiry)'), posterUrlIn),
            el('div', { class: 'btn-row' },
              el('button', { type: 'button', class: 'btn tonal sm', onClick: () => posterFileIn.click() }, m3Icon('upload'), 'Choose Poster Photo (<= 5 MB)'),
              (draft.posterFile || draft.posterUrl) ? el('button', {
                type: 'button', class: 'btn text sm',
                onClick: () => { draft.posterFile = null; draft.posterUrl = ''; redraw(); }
              }, t('app.delete')) : null,
              posterFileIn
            ),
            draft.posterFile ? el('span', { class: 'label muted' }, `Selected: ${draft.posterFile.name} (${(draft.posterFile.size / (1024 * 1024)).toFixed(2)} MB) — 10-day expiry`) : null,
            prevBox
          ),
          el('div', { class: 'row-between' }, el('span'), el('button', {
            type: 'button', class: 'btn filled', onClick: () => {
              if (draft.name.trim().length < 2 || draft.slug.length < 2) { showSnackbar('Enter a valid name and slug.'); return; }
              if (!isValidHttpsUrl(draft.posterUrl)) { showSnackbar('Poster URL must start with https://'); return; }
              step = 2; redraw();
            }
          }, t('app.next'), ' →'))
        );
      } else if (step === 2) {
        const sDate = el('input', { type: 'date', value: draft.startDate, onInput: () => { draft.startDate = sDate.value; } });
        const eDate = el('input', { type: 'date', value: draft.endDate, onInput: () => { draft.endDate = eDate.value; } });
        const ven = el('input', { type: 'text', value: draft.venue, placeholder: 'School Ground, Amla', onInput: () => { draft.venue = ven.value; } });
        const map = el('input', { type: 'url', value: draft.mapUrl, placeholder: 'https://maps.google.com/...', onInput: () => { draft.mapUrl = map.value; } });
        const crts = el('input', { type: 'text', value: draft.courtsText, placeholder: '1, 2', onInput: () => { draft.courtsText = crts.value; } });
        card.append(
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, 'Start Date'), sDate),
            el('div', { class: 'field' }, el('label', {}, 'End Date'), eDate)
          ),
          el('div', { class: 'field' }, el('label', {}, 'Venue'), ven),
          el('div', { class: 'field' }, el('label', {}, 'Google Maps Link (optional https://)'), map),
          el('div', { class: 'field' }, el('label', {}, 'Courts (comma separated, e.g. 1, 2)'), crts),
          el('div', { class: 'row-between' },
            el('button', { type: 'button', class: 'btn text', onClick: () => { step = 1; redraw(); } }, '← ', t('app.back')),
            el('button', { type: 'button', class: 'btn filled', onClick: () => { step = 3; redraw(); } }, t('app.next'), ' →')
          )
        );
      } else if (step === 3) {
        const s1 = createNumberStepper({ label: t('scorer.totalSets'), value: draft.rules.totalSets, min: 1, max: 9, step: 2, onChange: (v) => { draft.rules.totalSets = v; } });
        const s2 = createNumberStepper({ label: t('scorer.regularPoints'), value: draft.rules.regularPoints, min: 1, max: 999, onChange: (v) => { draft.rules.regularPoints = v; } });
        const s3 = createNumberStepper({ label: t('scorer.decidingPoints'), value: draft.rules.decidingPoints, min: 1, max: 999, onChange: (v) => { draft.rules.decidingPoints = v; } });
        const psSel = el('select', { onChange: () => { draft.pointsMode = psSel.value; } },
          el('option', { value: 'volleyball3210', selected: draft.pointsMode === 'volleyball3210' }, 'Volleyball 3-2-1-0 (Clear win 3, Deciding win 2, Deciding loss 1)'),
          el('option', { value: 'simple2', selected: draft.pointsMode === 'simple2' }, 'Simple Win 2 / Loss 0')
        );
        card.append(
          s1.node, s2.node, s3.node,
          el('div', { class: 'field' }, el('label', {}, 'Standings Points System'), psSel),
          el('div', { class: 'row-between' },
            el('button', { type: 'button', class: 'btn text', onClick: () => { step = 2; redraw(); } }, '← ', t('app.back')),
            el('button', { type: 'button', class: 'btn filled', onClick: () => { step = 4; redraw(); } }, t('app.next'), ' →')
          )
        );
      } else if (step === 4) {
        // Group-Wise vs No-Group selector!
        const modeSeg = el('div', { class: 'segmented' },
          el('button', {
            type: 'button', 'aria-selected': String(!draft.useGroups),
            onClick: () => { draft.useGroups = false; redraw(); }
          }, t('admin.noGroupOption')),
          el('button', {
            type: 'button', 'aria-selected': String(draft.useGroups),
            onClick: () => { draft.useGroups = true; redraw(); }
          }, 'Group-Wise (Pools)')
        );

        const grpCountSt = draft.useGroups ? createNumberStepper({
          label: 'Auto-split into groups (if no "Pool A:" headers typed)',
          value: draft.groupCount, min: 1, max: 8, step: 1,
          onChange: (v) => { draft.groupCount = v; }
        }) : null;

        const area = el('textarea', {
          rows: 7,
          placeholder: draft.useGroups
            ? 'Type one team per line, OR use "Pool A:" headers:\nPool A:\nAmla Strikers\nBetul Eagles\nPool B:\nMultai Thunder\nChhindwara Kings'
            : 'Paste one team per line (all teams share one open table):\nAmla Strikers\nBetul Eagles\nMultai Thunder\nChhindwara Kings',
          value: draft.teamsText,
          onInput: () => { draft.teamsText = area.value; }
        });

        card.append(
          el('div', { class: 'field' }, el('label', {}, 'Tournament Format'), modeSeg),
          grpCountSt ? grpCountSt.node : null,
          el('div', { class: 'field' }, el('label', {}, 'Teams (one per line, optional — editable later)'), area),
          el('div', { class: 'row-between' },
            el('button', { type: 'button', class: 'btn text', onClick: () => { step = 3; redraw(); } }, '← ', t('app.back')),
            el('button', { type: 'button', class: 'btn filled', onClick: () => { step = 5; redraw(); } }, t('app.next'), ' →')
          )
        );
      } else if (step === 5) {
        const parsed = parseGroupedTeams(draft.teamsText, draft.useGroups, draft.groupCount);
        const rrSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: draft.autoRR, onChange: () => { draft.autoRR = rrSw.checked; } });

        // Compute exact safe fixture count preview
        let estFixtures = 0;
        let capWarning = '';
        if (parsed.teams.length >= 2) {
          if (!draft.useGroups) {
            const n = parsed.teams.length;
            if (n > FIXTURE_LIMITS.maxTeamsPerRoundRobin) capWarning = `More than ${FIXTURE_LIMITS.maxTeamsPerRoundRobin} teams in one open group — split into groups or add fixtures manually to prevent spam.`;
            else estFixtures = (n * (n - 1)) / 2;
          } else {
            for (const g of parsed.groups) {
              const cnt = parsed.teams.filter((x) => x.groupName === g).length;
              if (cnt > FIXTURE_LIMITS.maxTeamsPerRoundRobin) capWarning = `${g} exceeds ${FIXTURE_LIMITS.maxTeamsPerRoundRobin}-team auto-generation cap.`;
              else estFixtures += (cnt * (cnt - 1)) / 2;
            }
          }
        }

        card.append(
          el('p', {}, parsed.teams.length >= 2
            ? `Found ${parsed.teams.length} teams${draft.useGroups ? ` across ${parsed.groups.length} group(s): ${parsed.groups.join(', ')}` : ' (No Group — Single Open Table)'}.`
            : 'No teams entered yet — you can add teams and fixtures anytime.'),
          capWarning ? el('div', { class: 'status-banner warning', style: { borderRadius: 'var(--radius-md)' } }, capWarning) : null,
          parsed.teams.length >= 2 && !capWarning ? el('div', { class: 'switch-row' },
            el('span', { class: 'label' }, `Auto-generate ${estFixtures} Round-Robin fixtures (blank date & time)`),
            rrSw
          ) : null,
          el('div', { class: 'row-between' },
            el('button', { type: 'button', class: 'btn text', onClick: () => { step = 4; redraw(); } }, '← ', t('app.back')),
            el('button', { type: 'button', class: 'btn filled', onClick: () => { step = 6; redraw(); } }, t('app.next'), ' →')
          )
        );
      } else if (step === 6) {
        const stSel = el('select', { onChange: () => { draft.status = stSel.value; } },
          el('option', { value: 'upcoming', selected: draft.status === 'upcoming' }, 'Upcoming (Published)'),
          el('option', { value: 'live', selected: draft.status === 'live' }, 'Live Now (Published)'),
          el('option', { value: 'draft', selected: draft.status === 'draft' }, 'Draft (Hidden from Public)')
        );
        const shareIn = el('input', { type: 'url', placeholder: 'https://yourblog.blogspot.com/... (members-only share link)', value: draft.shareUrl, onInput: () => { draft.shareUrl = shareIn.value; } });
        const pubBtn = el('button', {
          type: 'button',
          class: 'btn filled lg',
          onClick: () => createNow(pubBtn)
        }, 'Publish Tournament');

        card.append(
          el('div', { class: 'field' }, el('label', {}, 'Initial Visibility Status'), stSel),
          el('div', { class: 'field' }, el('label', {}, 'Public Score Link (Blogger URL — visible only to assigned members & admin)'), shareIn),
          el('div', { class: 'row-between' },
            el('button', { type: 'button', class: 'btn text', onClick: () => { step = 5; redraw(); } }, '← ', t('app.back')),
            pubBtn
          )
        );
      }

      host.appendChild(card);
    };

    async function createNow(btn) {
      if (!isValidHttpsUrl(draft.mapUrl) || !isValidHttpsUrl(draft.shareUrl) || !isValidHttpsUrl(draft.posterUrl)) {
        showSnackbar('URLs must start with https://');
        return;
      }
      btn.disabled = true;
      try {
        const existingSlug = await dbGet(`pub/slugs/${draft.slug}`);
        if (existingSlug) {
          btn.disabled = false;
          showSnackbar(`Slug "${draft.slug}" is already used. Pick another slug.`);
          return;
        }
        const tid = randomId('t');
        const courts = draft.courtsText.split(',').map((s) => s.trim()).filter(Boolean);
        if (!courts.length) courts.push('1');
        const datesStr = [draft.startDate, draft.endDate].filter(Boolean).join(' – ');

        const updates = {};
        let posterRef = draft.posterUrl.trim();
        if (draft.posterFile) {
          const compressed = await compressImageFile(draft.posterFile, 'poster');
          const mediaId = randomId('pst');
          posterRef = `media:${mediaId}`;
          updates[`pub/${tid}/media/${mediaId}`] = {
            dataUrl: compressed.dataUrl,
            kind: 'poster',
            sizeBytes: compressed.sizeBytes,
            expiresAt: compressed.expiresAt,
            createdAt: Date.now()
          };
        }

        updates[`pub/slugs/${draft.slug}`] = tid;
        updates[`pub/index/${tid}`] = {
          slug: draft.slug,
          name: draft.name.trim(),
          dates: datesStr,
          venue: draft.venue.trim(),
          status: draft.status,
          accentColor: draft.accentColor,
          posterRef,
          activeCourts: courts.length
        };
        updates[`pub/${tid}/meta`] = {
          name: draft.name.trim(),
          slug: draft.slug,
          startDate: draft.startDate,
          endDate: draft.endDate,
          venue: draft.venue.trim(),
          mapUrl: draft.mapUrl.trim(),
          status: draft.status,
          accentColor: draft.accentColor,
          posterRef,
          useGroups: Boolean(draft.useGroups),
          courts,
          defaultRules: normalizeRules(draft.rules),
          pointsSystem: { ...DEFAULT_POINTS_SYSTEM, mode: draft.pointsMode },
          tieBreakers: [...DEFAULT_TIE_BREAKERS],
          aboutEn: '',
          aboutHi: ''
        };
        updates[`pub/${tid}/layout`] = { sections: defaultLayoutSections() };
        updates[`pub/${tid}/promo`] = {
          message: { title: '', body: '', btnLabel: '', btnUrl: '' },
          ticker: [],
          prizes: [],
          banners: []
        };

        if (draft.shareUrl.trim()) {
          updates[`private/${tid}/shareUrl`] = { url: draft.shareUrl.trim(), updatedAt: Date.now() };
        }

        const parsed = parseGroupedTeams(draft.teamsText, draft.useGroups, draft.groupCount);
        const groupMap = {};
        if (draft.useGroups && parsed.groups.length) {
          parsed.groups.forEach((gName, idx) => {
            const gid = `${randomId('grp')}${idx}`;
            groupMap[gName] = gid;
            updates[`pub/${tid}/groups/${gid}`] = { name: gName.slice(0, 40), order: idx + 1 };
          });
        }

        const createdTeams = [];
        parsed.teams.forEach((entry, i) => {
          const tmId = `${randomId('tm')}${i}`;
          const gid = draft.useGroups ? (groupMap[entry.groupName] || '') : '';
          createdTeams.push({ id: tmId, groupId: gid, groupName: entry.groupName });
          updates[`pub/${tid}/teams/${tmId}`] = {
            name: entry.name.slice(0, 50),
            short: entry.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || `T${i + 1}`,
            color: PALETTE[i % PALETTE.length],
            logoUrl: '',
            groupId: gid,
            order: i + 1
          };
        });

        if (draft.autoRR && createdTeams.length >= 2) {
          let orderCounter = 1;
          const allGenerated = [];
          if (!draft.useGroups) {
            const res = generateRoundRobinFixtures(createdTeams.map((x) => x.id), {
              groupId: '', court: courts[0], roundPrefix: 'League', startOrder: orderCounter
            });
            for (const fx of res.fixtures) { allGenerated.push(fx); orderCounter++; }
          } else {
            for (const [gName, gid] of Object.entries(groupMap)) {
              const ids = createdTeams.filter((x) => x.groupId === gid).map((x) => x.id);
              const res = generateRoundRobinFixtures(ids, {
                groupId: gid, court: courts[0], roundPrefix: gName, existingFixtures: allGenerated, startOrder: orderCounter
              });
              for (const fx of res.fixtures) { allGenerated.push(fx); orderCounter++; }
            }
          }
          allGenerated.forEach((fx, i) => {
            updates[`pub/${tid}/fixtures/${randomId('fx')}${i}`] = fx;
          });
        }

        await dbUpdate(updates);
        invalidateColdCache('pub/index');
        onSelectTid?.(tid);
        showSnackbar('Tournament published!');
        creating = false;
        load();
      } catch (err) {
        btn.disabled = false;
        showSnackbar(err?.message || 'Failed to create tournament.');
      }
    }

    redraw();
  }

  // ==================== Edit Tournament Modal ====================
  async function openEditModal(tid) {
    const [meta, shareObj] = await Promise.all([
      dbGet(`pub/${tid}/meta`),
      dbGet(`private/${tid}/shareUrl`).catch(() => null)
    ]);
    if (!meta) return;

    let nextPosterRef = meta.posterRef || '';
    const nameIn = el('input', { type: 'text', value: meta.name || '', maxLength: 80 });
    const statusSel = el('select', {}, ...['draft', 'upcoming', 'live', 'completed', 'archived'].map((st) =>
      el('option', { value: st, selected: meta.status === st }, st.toUpperCase())
    ));
    const useGroupsSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: meta.useGroups !== false });
    const venueIn = el('input', { type: 'text', value: meta.venue || '' });
    const mapIn = el('input', { type: 'url', value: meta.mapUrl || '', placeholder: 'https://maps.google.com/...' });
    const startIn = el('input', { type: 'date', value: meta.startDate || '' });
    const endIn = el('input', { type: 'date', value: meta.endDate || '' });
    const courtsIn = el('input', { type: 'text', value: (meta.courts || ['1']).join(', ') });
    const colIn = el('input', { type: 'color', value: meta.accentColor || '#1B6B52', style: { width: '70px', height: '48px' } });
    const shareIn = el('input', { type: 'url', value: shareObj?.url || '', placeholder: 'https://yourblog.blogspot.com/...' });
    const psSel = el('select', {},
      el('option', { value: 'volleyball3210', selected: meta.pointsSystem?.mode !== 'simple2' }, 'Volleyball 3-2-1-0'),
      el('option', { value: 'simple2', selected: meta.pointsSystem?.mode === 'simple2' }, 'Simple Win 2 / Loss 0')
    );
    const aboutEn = el('textarea', { value: meta.aboutEn || '' });
    const aboutHi = el('textarea', { value: meta.aboutHi || '' });
    const posterPicker = createImagePicker({
      tid,
      value: nextPosterRef,
      policyKey: 'poster',
      label: 'Tournament Poster (up to 5 MB · 10-day expiry)',
      onChange: (val) => { nextPosterRef = val; }
    });

    const body = el('div', { class: 'stack-sm' },
      el('div', { class: 'field' }, el('label', {}, 'Name'), nameIn),
      el('div', { class: 'field' }, el('label', {}, 'Status'), statusSel),
      el('div', { class: 'switch-row' }, el('span', { class: 'label' }, 'Use Groups / Pools (off = Single Open Table)'), useGroupsSw),
      el('div', { class: 'field' }, el('label', {}, 'Public Score Link (Blogger URL — members-only)'), shareIn),
      posterPicker.node,
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, 'Start Date'), startIn),
        el('div', { class: 'field' }, el('label', {}, 'End Date'), endIn)
      ),
      el('div', { class: 'field' }, el('label', {}, 'Venue'), venueIn),
      el('div', { class: 'field' }, el('label', {}, 'Map URL (https://)'), mapIn),
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, 'Courts (comma separated)'), courtsIn),
        el('div', { class: 'field' }, el('label', {}, 'Accent Colour'), colIn)
      ),
      el('div', { class: 'field' }, el('label', {}, 'Points System'), psSel),
      el('div', { class: 'field' }, el('label', {}, 'About & Rules (English)'), aboutEn),
      el('div', { class: 'field' }, el('label', {}, 'About & Rules (Hindi)'), aboutHi)
    );

    openModal({
      title: `Edit: ${meta.name}`,
      body,
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'),
          variant: 'filled',
          onClick: async (d) => {
            if (!isValidHttpsUrl(mapIn.value) || !isValidHttpsUrl(shareIn.value) || !isValidImageRef(nextPosterRef)) {
              showSnackbar('URLs must start with https://');
              return;
            }
            const courts = courtsIn.value.split(',').map((s) => s.trim()).filter(Boolean);
            if (!courts.length) courts.push('1');
            const updatedMeta = {
              ...meta,
              name: nameIn.value.trim(),
              status: statusSel.value,
              useGroups: useGroupsSw.checked,
              posterRef: nextPosterRef,
              startDate: startIn.value,
              endDate: endIn.value,
              venue: venueIn.value.trim(),
              mapUrl: mapIn.value.trim(),
              courts,
              accentColor: colIn.value,
              pointsSystem: { ...(meta.pointsSystem || DEFAULT_POINTS_SYSTEM), mode: psSel.value },
              aboutEn: aboutEn.value,
              aboutHi: aboutHi.value
            };
            const datesStr = [startIn.value, endIn.value].filter(Boolean).join(' – ');
            await dbUpdate({
              [`pub/${tid}/meta`]: updatedMeta,
              [`pub/index/${tid}`]: {
                slug: meta.slug,
                name: updatedMeta.name,
                dates: datesStr,
                venue: updatedMeta.venue,
                status: updatedMeta.status,
                accentColor: updatedMeta.accentColor,
                posterRef: nextPosterRef,
                activeCourts: courts.length
              },
              [`private/${tid}/shareUrl`]: { url: shareIn.value.trim(), updatedAt: Date.now() }
            });
            invalidateColdCache(`pub/${tid}`);
            invalidateColdCache('pub/index');
            showSnackbar(t('app.saved'));
            d.close();
            load();
          }
        }
      ]
    });
  }

  async function duplicateTournament(srcTid) {
    const [meta, layout] = await Promise.all([dbGet(`pub/${srcTid}/meta`), dbGet(`pub/${srcTid}/layout`)]);
    if (!meta) return;
    const newTid = randomId('t');
    const newSlug = `${meta.slug}-copy-${Math.random().toString(36).slice(2, 5)}`;
    const newName = `${meta.name} (Copy)`;
    const clonedMeta = { ...meta, name: newName, slug: newSlug, status: 'draft', posterRef: '' };
    await dbUpdate({
      [`pub/slugs/${newSlug}`]: newTid,
      [`pub/index/${newTid}`]: {
        slug: newSlug,
        name: newName,
        dates: '',
        venue: meta.venue || '',
        status: 'draft',
        accentColor: meta.accentColor || '#1B6B52',
        posterRef: '',
        activeCourts: (meta.courts || ['1']).length
      },
      [`pub/${newTid}/meta`]: clonedMeta,
      [`pub/${newTid}/layout`]: layout || { sections: defaultLayoutSections() }
    });
    showSnackbar('Tournament duplicated as Draft.');
    load();
  }

  async function deleteTournament(item) {
    const ok = await confirmDialog({
      title: `Delete "${item.name}"?`,
      message: t('admin.deleteConfirmPrompt', { slug: item.slug }),
      confirmLabel: t('app.delete'),
      danger: true,
      requireTypedText: item.slug
    });
    if (!ok) return;
    await dbUpdate({
      [`pub/index/${item.id}`]: null,
      [`pub/slugs/${item.slug}`]: null,
      [`pub/${item.id}`]: null,
      [`private/${item.id}`]: null,
      [`members/${item.id}`]: null
    });
    invalidateColdCache('pub/index');
    showSnackbar('Tournament deleted.');
    load();
  }

  load();
  return () => { destroyed = true; };
}
