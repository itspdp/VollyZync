/**
 * Self-Service FREE Tournament Creation Wizard (#/create)
 * - Available immediately to ANY signed-in Google user (no waiting for account approval first!)
 * - Includes:
 *   * 1000-character Description box with live counter
 *   * 3 Required Public Committee Contacts (Primary WhatsApp + 2 Committee Members with Name & Phone)
 *   * Poster Upload up to 5 MB (10-day expiry) generating both full poster & <35KB homepage thumbnail
 *   * Group-Wise (Pools) OR No-Group (Single Open Table) teams & guarded blank-time Round-Robin fixtures
 *   * Respects Admin's Auto-Approve ON/OFF setting & enforces in Firebase rules
 *   * Shows Unique Shareable URL + pre-populated "WhatsApp Admin to Approve" button
 */
import {
  el, clearNode, slugify, randomId, isValidHttpsUrl, getContrastColor,
  safeImg, m3Icon, sanitizePhoneDigits, buildWhatsappUrl
} from '../../core/dom.js';
import { compressPosterBundle } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { session, dbGet, dbUpdate, getSiteConfig, signInWithGoogle } from '../../core/firebase.js';
import {
  DEFAULT_RULES, DEFAULT_POINTS_SYSTEM, DEFAULT_TIE_BREAKERS, FIXTURE_LIMITS,
  normalizeRules, generateRoundRobinFixtures
} from '../../engine/engine.js';
import { showSnackbar, createNumberStepper } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';
import { createQrSvg } from '../../core/qr.js';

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

export function parseGroupedTeams(rawText, useGroups, groupCount) {
  const lines = String(rawText || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return { groups: [], teams: [] };
  if (!useGroups) return { groups: [], teams: lines.map((name) => ({ name, groupName: '' })) };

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

  const n = Math.max(1, Math.min(8, parseInt(groupCount, 10) || 2));
  const groups = Array.from({ length: n }, (_, i) => `Pool ${String.fromCharCode(65 + i)}`);
  const teams = lines.map((name, idx) => ({ name, groupName: groups[idx % n] }));
  return { groups, teams };
}

export function mountCreateTournamentView(container, { siteSettings = {}, onCreated = null } = {}) {
  clearNode(container);
  let destroyed = false;

  if (!session.user) {
    const signBtn = el('button', {
      type: 'button',
      class: 'btn filled lg',
      onClick: async () => {
        signBtn.disabled = true;
        try { await signInWithGoogle(); } catch (err) { signBtn.disabled = false; showSnackbar(err?.message || 'Sign-in cancelled.'); }
      }
    }, t('auth.signInGoogle'));

    container.appendChild(el('section', { class: 'card elevated stack', style: { maxWidth: '580px', margin: '24px auto', textAlign: 'center' } },
      el('div', { style: { display: 'flex', justifyContent: 'center' } }, el('span', { class: 'badge success' }, t('home.freeBadge'))),
      el('h1', {}, t('create.title')),
      el('p', { class: 'muted' }, t('create.subtitle')),
      el('div', { style: { display: 'flex', justifyContent: 'center', marginTop: '8px' } }, signBtn)
    ));
    return () => {};
  }

  let step = 1;
  let posterPreviewUrl = '';
  let createdInfo = null;
  const presets = getSiteConfig()?.themePresets || PALETTE.slice(0, 6).map((hex, i) => ({ nameEn: `Color ${i + 1}`, hex }));

  const draft = {
    name: '',
    slug: '',
    description: '',
    startDate: '',
    endDate: '',
    venue: '',
    mapUrl: '',
    accentColor: '#1B6B52',
    posterUrl: '',
    posterFile: null,
    courtsText: '1',
    // 3 Required Public Committee Contacts
    c1Name: (session.profile?.displayName || session.user.displayName || '').slice(0, 40),
    c1Phone: '',
    c2Name: '',
    c2Phone: '',
    c3Name: '',
    c3Phone: '',
    rules: { ...DEFAULT_RULES },
    pointsMode: 'volleyball3210',
    useGroups: true,
    groupCount: 2,
    teamsText: '',
    autoRR: true
  };

  const root = el('section', { class: 'stack', style: { maxWidth: '780px', margin: '0 auto' } });
  container.appendChild(root);

  function renderSuccess() {
    clearNode(root);
    const { tid, slug, name, approved, autoApproveSetting } = createdInfo;
    const base = `${window.location.origin}${window.location.pathname}`;
    const publicUrl = `${base}#/t/${encodeURIComponent(slug)}`;
    const adminReviewUrl = `${base}#/admin/tournaments?review=${encodeURIComponent(tid)}`;

    const adminWaNum = siteSettings.adminWhatsapp || getSiteConfig()?.defaults?.adminWhatsapp || '';
    const waMsg = `Hello Admin! Please review & approve our free volleyball tournament on VollyZync:%0A`
      + `Tournament: ${encodeURIComponent(name)}%0A`
      + `Organiser: ${encodeURIComponent(draft.c1Name)} (${encodeURIComponent(draft.c1Phone)})%0A`
      + `Tournament Link: ${encodeURIComponent(publicUrl)}%0A`
      + `Admin Approve Link: ${encodeURIComponent(adminReviewUrl)}`;
    const waDigits = sanitizePhoneDigits(adminWaNum);
    const waPrefix = waDigits.length === 10 ? `91${waDigits}` : waDigits;
    const waHref = waPrefix ? `https://wa.me/${waPrefix}?text=${waMsg}` : `https://wa.me/?text=${waMsg}`;

    const showWaApprovalBox = !approved || autoApproveSetting;

    root.appendChild(el('div', { class: 'card elevated stack', style: { textAlign: 'center' } },
      el('div', { style: { display: 'flex', justifyContent: 'center' } },
        el('span', { class: `badge ${approved ? 'success' : 'warning'}` }, approved ? 'PUBLISHED LIVE' : 'PENDING ADMIN APPROVAL')
      ),
      el('h1', {}, approved ? t('create.successApprovedTitle') : t('create.successPendingTitle')),
      el('p', { class: 'muted' }, approved
        ? 'Your tournament is live with 5 post-approval edits available. Share your unique link below!'
        : 'You can preview your unique tournament page right now. Once Admin approves it, it will appear on the public homepage with 5 edits.'),
      el('div', { class: 'card tonal stack-sm', style: { textAlign: 'left' } },
        el('strong', {}, 'Your Unique Tournament URL:'),
        el('p', { style: { wordBreak: 'break-all' } }, publicUrl),
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn filled sm', onClick: async () => { await navigator.clipboard.writeText(publicUrl); showSnackbar(t('app.copied')); } }, t('app.copy')),
          el('a', { class: 'btn tonal sm', href: `#/t/${encodeURIComponent(slug)}` }, 'Open Tournament Page'),
          el('a', { class: 'btn outlined sm', href: `#/organiser/${encodeURIComponent(tid)}/details` }, 'Manage Tournament')
        )
      ),
      el('div', { class: 'qr-box', style: { alignSelf: 'center' } }, createQrSvg(publicUrl, 190)),
      showWaApprovalBox ? el('div', { class: 'card tonal stack-sm', style: { border: '2px solid #128c4e' } },
        el('strong', {}, t('create.waAdminPrompt')),
        el('div', { style: { display: 'flex', justifyContent: 'center' } },
          el('a', { class: 'btn whatsapp lg', href: waHref, target: '_blank', rel: 'noopener noreferrer' }, '💬 ', t('create.waAdminBtn'))
        )
      ) : null
    ));
  }

  function render() {
    if (destroyed) return;
    if (createdInfo) { renderSuccess(); return; }
    clearNode(root);

    const stepLabels = ['1. Details & Poster', '2. Committee (3)', '3. Rules', '4. Teams & Fixtures'];
    root.append(
      el('div', { class: 'row-between' },
        el('div', {},
          el('span', { class: 'badge success' }, t('home.freeBadge')),
          el('h1', { style: { marginTop: '6px' } }, t('create.title')),
          el('p', { class: 'muted' }, t('create.subtitle'))
        )
      ),
      el('div', { class: 'step-bar' },
        ...stepLabels.map((lbl, i) => el('span', { class: `step-pill ${i + 1 === step ? 'active' : (i + 1 < step ? 'done' : '')}` }, lbl))
      )
    );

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
      const counter = el('div', { class: 'char-counter' }, `${draft.description.length} / 1000`);
      const descIn = el('textarea', {
        rows: 4, maxLength: 1000, value: draft.description,
        placeholder: 'Describe entry rules, prize pool, ground directions, reporting time, etc. (up to 1000 characters)',
        onInput: () => { draft.description = descIn.value.slice(0, 1000); counter.textContent = `${draft.description.length} / 1000`; }
      });
      const sDate = el('input', { type: 'date', value: draft.startDate, onInput: () => { draft.startDate = sDate.value; } });
      const eDate = el('input', { type: 'date', value: draft.endDate, onInput: () => { draft.endDate = eDate.value; } });
      const venIn = el('input', { type: 'text', value: draft.venue, placeholder: 'Ground Name, Village / City', onInput: () => { draft.venue = venIn.value; } });
      const mapIn = el('input', { type: 'url', value: draft.mapUrl, placeholder: 'https://maps.google.com/... (optional)', onInput: () => { draft.mapUrl = mapIn.value; } });
      const courtsIn = el('input', { type: 'text', value: draft.courtsText, placeholder: '1, 2', onInput: () => { draft.courtsText = courtsIn.value; } });

      const colIn = el('input', { type: 'color', value: draft.accentColor, style: { width: '58px', height: '48px' }, onInput: () => { draft.accentColor = colIn.value; } });
      const swatchRow = el('div', { class: 'row' },
        ...presets.slice(0, 6).map((p) => el('button', {
          type: 'button', class: 'chip',
          style: { background: p.hex, color: getContrastColor(p.hex), minHeight: '40px' },
          onClick: () => { draft.accentColor = p.hex; colIn.value = p.hex; }
        }, p.nameEn.split(' ')[0])),
        colIn
      );

      const posterUrlIn = el('input', {
        type: 'url', value: draft.posterUrl, placeholder: 'https://... or upload poster below (up to 5 MB, 10-day expiry)',
        onChange: () => { draft.posterUrl = posterUrlIn.value.trim(); draft.posterFile = null; render(); }
      });
      const posterFileIn = el('input', {
        type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true,
        onChange: () => {
          const f = posterFileIn.files?.[0];
          if (!f) return;
          if (f.size > 5 * 1024 * 1024) { showSnackbar('Poster must be 5 MB or smaller.'); posterFileIn.value = ''; return; }
          draft.posterFile = f;
          draft.posterUrl = '';
          if (posterPreviewUrl) URL.revokeObjectURL(posterPreviewUrl);
          posterPreviewUrl = URL.createObjectURL(f);
          render();
        }
      });
      const prevBox = el('div', { class: 'preview-16x9' });
      if (draft.posterFile && posterPreviewUrl) prevBox.appendChild(el('img', { src: posterPreviewUrl, alt: 'Poster preview' }));
      else if (draft.posterUrl) {
        const img = safeImg(draft.posterUrl, { alt: 'Poster preview' });
        if (img) prevBox.appendChild(img); else prevBox.appendChild(el('span', { class: 'muted' }, 'Invalid URL'));
      } else prevBox.appendChild(el('span', { class: 'muted' }, 'Optional Tournament Poster (up to 5 MB · 10-day auto-expiry)'));

      card.append(
        el('div', { class: 'field' }, el('label', {}, 'Tournament Name *'), nameIn),
        el('div', { class: 'field' }, el('label', {}, 'Unique URL Slug *'), slugIn),
        el('div', { class: 'field' }, el('label', {}, t('create.descLabel')), descIn, counter),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Start Date'), sDate),
          el('div', { class: 'field' }, el('label', {}, 'End Date'), eDate)
        ),
        el('div', { class: 'field' }, el('label', {}, 'Venue / Ground *'), venIn),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Google Maps Link (optional https://)'), mapIn),
          el('div', { class: 'field' }, el('label', {}, 'Courts (comma separated)'), courtsIn)
        ),
        el('div', { class: 'field' }, el('label', {}, 'Accent Colour'), swatchRow),
        el('div', { class: 'stack-sm' },
          el('div', { class: 'field', style: { marginBottom: '4px' } }, el('label', {}, 'Tournament Poster (Optional · max 5 MB · 10 days)'), posterUrlIn),
          el('div', { class: 'btn-row' },
            el('button', { type: 'button', class: 'btn tonal sm', onClick: () => posterFileIn.click() }, m3Icon('upload'), 'Upload Poster (<= 5 MB)'),
            (draft.posterFile || draft.posterUrl) ? el('button', { type: 'button', class: 'btn text sm', onClick: () => { draft.posterFile = null; draft.posterUrl = ''; render(); } }, t('app.delete')) : null,
            posterFileIn
          ),
          prevBox
        ),
        el('div', { class: 'row-between' }, el('a', { class: 'btn text', href: '#/' }, t('app.cancel')), el('button', {
          type: 'button', class: 'btn filled', onClick: () => {
            if (draft.name.trim().length < 2 || draft.slug.length < 2) { showSnackbar('Enter a valid tournament name and slug.'); return; }
            if (!draft.venue.trim()) { showSnackbar('Please enter the tournament venue.'); return; }
            if (!isValidHttpsUrl(draft.mapUrl) || !isValidHttpsUrl(draft.posterUrl)) { showSnackbar('URLs must start with https://'); return; }
            step = 2; render();
          }
        }, t('app.next'), ' →'))
      );
    } else if (step === 2) {
      // 3 Required Committee Contacts (Primary WhatsApp + 2 Committee Members)
      const c1N = el('input', { type: 'text', maxLength: 50, value: draft.c1Name, placeholder: 'Primary Organiser Name', onInput: () => { draft.c1Name = c1N.value; } });
      const c1P = el('input', { type: 'text', maxLength: 18, inputmode: 'tel', value: draft.c1Phone, placeholder: '10-digit WhatsApp number', onInput: () => { draft.c1Phone = c1P.value; } });
      const c2N = el('input', { type: 'text', maxLength: 50, value: draft.c2Name, placeholder: 'Committee Member 2 Name', onInput: () => { draft.c2Name = c2N.value; } });
      const c2P = el('input', { type: 'text', maxLength: 18, inputmode: 'tel', value: draft.c2Phone, placeholder: '10-digit phone number', onInput: () => { draft.c2Phone = c2P.value; } });
      const c3N = el('input', { type: 'text', maxLength: 50, value: draft.c3Name, placeholder: 'Committee Member 3 Name', onInput: () => { draft.c3Name = c3N.value; } });
      const c3P = el('input', { type: 'text', maxLength: 18, inputmode: 'tel', value: draft.c3Phone, placeholder: '10-digit phone number', onInput: () => { draft.c3Phone = c3P.value; } });

      card.append(
        el('h2', {}, t('create.contactsTitle')),
        el('p', { class: 'muted' }, 'All 3 committee contacts are shown publicly on your tournament Info tab so teams and spectators can reach you easily.'),
        el('div', { class: 'card tonal stack-sm' },
          el('strong', {}, '1. Primary WhatsApp Contact *'),
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, t('create.primaryWaName')), c1N),
            el('div', { class: 'field' }, el('label', {}, t('create.primaryWaPhone')), c1P)
          )
        ),
        el('div', { class: 'card tonal stack-sm' },
          el('strong', {}, '2. Committee Member 2 *'),
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, t('create.member2Name')), c2N),
            el('div', { class: 'field' }, el('label', {}, t('create.member2Phone')), c2P)
          )
        ),
        el('div', { class: 'card tonal stack-sm' },
          el('strong', {}, '3. Committee Member 3 *'),
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, t('create.member3Name')), c3N),
            el('div', { class: 'field' }, el('label', {}, t('create.member3Phone')), c3P)
          )
        ),
        el('div', { class: 'row-between' },
          el('button', { type: 'button', class: 'btn text', onClick: () => { step = 1; render(); } }, '← ', t('app.back')),
          el('button', {
            type: 'button', class: 'btn filled', onClick: () => {
              const p1 = sanitizePhoneDigits(draft.c1Phone);
              const p2 = sanitizePhoneDigits(draft.c2Phone);
              const p3 = sanitizePhoneDigits(draft.c3Phone);
              if (!draft.c1Name.trim() || p1.length < 10 || !draft.c2Name.trim() || p2.length < 10 || !draft.c3Name.trim() || p3.length < 10) {
                showSnackbar('Please fill all 3 committee names and valid 10-digit phone numbers.');
                return;
              }
              step = 3; render();
            }
          }, t('app.next'), ' →')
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
          el('button', { type: 'button', class: 'btn text', onClick: () => { step = 2; render(); } }, '← ', t('app.back')),
          el('button', { type: 'button', class: 'btn filled', onClick: () => { step = 4; render(); } }, t('app.next'), ' →')
        )
      );
    } else if (step === 4) {
      const modeSeg = el('div', { class: 'segmented' },
        el('button', { type: 'button', 'aria-selected': String(!draft.useGroups), onClick: () => { draft.useGroups = false; render(); } }, t('admin.noGroupOption')),
        el('button', { type: 'button', 'aria-selected': String(draft.useGroups), onClick: () => { draft.useGroups = true; render(); } }, 'Group-Wise (Pools)')
      );
      const grpCountSt = draft.useGroups ? createNumberStepper({
        label: 'Auto-split into pools (if no "Pool A:" headers typed)', value: draft.groupCount, min: 1, max: 8, onChange: (v) => { draft.groupCount = v; }
      }) : null;
      const area = el('textarea', {
        rows: 6,
        placeholder: draft.useGroups
          ? 'One team per line (or use Pool A: / Pool B: headers):\nPool A:\nAmla Strikers\nBetul Eagles'
          : 'One team per line (optional — you can add teams later):\nAmla Strikers\nBetul Eagles',
        value: draft.teamsText,
        onInput: () => { draft.teamsText = area.value; }
      });
      const rrSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: draft.autoRR, onChange: () => { draft.autoRR = rrSw.checked; } });
      const submitBtn = el('button', { type: 'button', class: 'btn filled xl', onClick: () => submitTournament(submitBtn) }, t('create.submitBtn'));

      card.append(
        el('div', { class: 'field' }, el('label', {}, 'Teams Format'), modeSeg),
        grpCountSt ? grpCountSt.node : null,
        el('div', { class: 'field' }, el('label', {}, 'Teams (optional — can also add later)'), area),
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, 'Auto-generate Round-Robin fixtures (blank date & time, anti-spam capped)'), rrSw),
        el('div', { class: 'row-between' },
          el('button', { type: 'button', class: 'btn text', onClick: () => { step = 3; render(); } }, '← ', t('app.back')),
          submitBtn
        )
      );
    }

    root.appendChild(card);
  }

  async function submitTournament(btn) {
    btn.disabled = true;
    try {
      const existingSlug = await dbGet(`pub/slugs/${draft.slug}`);
      if (existingSlug) {
        btn.disabled = false;
        showSnackbar(`URL slug "${draft.slug}" is already taken. Go back to Step 1 and pick another.`);
        return;
      }

      const remoteSite = (await dbGet('site/settings').catch(() => null)) || siteSettings || {};
      const autoApproveSetting = Boolean(remoteSite.autoApproveTournaments);
      const isApprovedNow = session.isAdmin || autoApproveSetting;
      const initialStatus = isApprovedNow ? 'upcoming' : 'pending_approval';

      const tid = randomId('t');
      const courts = draft.courtsText.split(',').map((s) => s.trim()).filter(Boolean);
      if (!courts.length) courts.push('1');
      const datesStr = [draft.startDate, draft.endDate].filter(Boolean).join(' – ');

      let posterRef = draft.posterUrl.trim();
      let thumbRef = posterRef;
      let posterMediaUpdates = {};
      if (draft.posterFile) {
        const { poster, thumb } = await compressPosterBundle(draft.posterFile);
        const pstId = randomId('pst');
        const thbId = randomId('thb');
        posterRef = `media:${pstId}`;
        thumbRef = `media:${thbId}`;
        const now = Date.now();
        posterMediaUpdates[`pub/${tid}/media/${pstId}`] = { dataUrl: poster.dataUrl, kind: 'poster', sizeBytes: poster.sizeBytes, expiresAt: poster.expiresAt, createdAt: now };
        posterMediaUpdates[`pub/${tid}/media/${thbId}`] = { dataUrl: thumb.dataUrl, kind: 'thumb', sizeBytes: thumb.sizeBytes, expiresAt: thumb.expiresAt, createdAt: now };
      }

      const contacts = [
        { role: 'whatsapp', name: draft.c1Name.trim().slice(0, 50), phone: draft.c1Phone.trim().slice(0, 18) },
        { role: 'committee', name: draft.c2Name.trim().slice(0, 50), phone: draft.c2Phone.trim().slice(0, 18) },
        { role: 'committee', name: draft.c3Name.trim().slice(0, 50), phone: draft.c3Phone.trim().slice(0, 18) }
      ];

      // Step A: Write meta, slug, and index FIRST so rules recognize ownerUid cleanly
      await dbUpdate({
        [`pub/slugs/${draft.slug}`]: tid,
        [`pub/index/${tid}`]: {
          slug: draft.slug,
          name: draft.name.trim(),
          dates: datesStr,
          venue: draft.venue.trim(),
          status: initialStatus,
          approved: isApprovedNow,
          ownerUid: session.user.uid,
          accentColor: draft.accentColor,
          posterRef,
          thumbRef,
          activeCourts: courts.length
        },
        [`pub/${tid}/meta`]: {
          name: draft.name.trim(),
          slug: draft.slug,
          description: draft.description.trim().slice(0, 1000),
          contacts,
          startDate: draft.startDate,
          endDate: draft.endDate,
          venue: draft.venue.trim(),
          mapUrl: draft.mapUrl.trim(),
          status: initialStatus,
          approved: isApprovedNow,
          ownerUid: session.user.uid,
          ownerName: (draft.c1Name.trim() || session.user.displayName || 'Organiser').slice(0, 40),
          editCount: 0,
          maxEdits: 5,
          accentColor: draft.accentColor,
          posterRef,
          thumbRef,
          useGroups: Boolean(draft.useGroups),
          courts,
          defaultRules: normalizeRules(draft.rules),
          pointsSystem: { ...DEFAULT_POINTS_SYSTEM, mode: draft.pointsMode },
          tieBreakers: [...DEFAULT_TIE_BREAKERS],
          aboutEn: draft.description.trim().slice(0, 1000),
          aboutHi: '',
          createdAt: Date.now()
        }
      });

      // Step B: Write owner membership, layout, promo, media, teams & guarded fixtures
      const stepB = {
        ...posterMediaUpdates,
        [`members/${tid}/${session.user.uid}`]: { owner: true, organiser: true, scorer: true },
        [`userMemberships/${session.user.uid}/${tid}`]: { owner: true, organiser: true, scorer: true },
        [`pub/${tid}/layout`]: { sections: defaultLayoutSections() },
        [`pub/${tid}/promo`]: { message: { title: '', body: '', btnLabel: '', btnUrl: '' }, ticker: [], prizes: [], banners: [] }
      };

      const parsed = parseGroupedTeams(draft.teamsText, draft.useGroups, draft.groupCount);
      const groupMap = {};
      if (draft.useGroups && parsed.groups.length) {
        parsed.groups.forEach((gName, idx) => {
          const gid = `${randomId('grp')}${idx}`;
          groupMap[gName] = gid;
          stepB[`pub/${tid}/groups/${gid}`] = { name: gName.slice(0, 40), order: idx + 1 };
        });
      }

      const createdTeams = [];
      parsed.teams.forEach((entry, i) => {
        const tmId = `${randomId('tm')}${i}`;
        const gid = draft.useGroups ? (groupMap[entry.groupName] || '') : '';
        createdTeams.push({ id: tmId, groupId: gid });
        stepB[`pub/${tid}/teams/${tmId}`] = {
          name: entry.name.slice(0, 50),
          short: entry.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || `T${i + 1}`,
          color: PALETTE[i % PALETTE.length],
          logoUrl: '',
          groupId: gid,
          order: i + 1
        };
      });

      if (draft.autoRR && createdTeams.length >= 2) {
        let ord = 1;
        const allGen = [];
        if (!draft.useGroups) {
          const res = generateRoundRobinFixtures(createdTeams.map((x) => x.id), { groupId: '', court: courts[0], roundPrefix: 'League', startOrder: ord });
          for (const fx of res.fixtures) { allGen.push(fx); ord++; }
        } else {
          for (const [gName, gid] of Object.entries(groupMap)) {
            const ids = createdTeams.filter((x) => x.groupId === gid).map((x) => x.id);
            const res = generateRoundRobinFixtures(ids, { groupId: gid, court: courts[0], roundPrefix: gName, existingFixtures: allGen, startOrder: ord });
            for (const fx of res.fixtures) { allGen.push(fx); ord++; }
          }
        }
        allGen.forEach((fx, i) => { stepB[`pub/${tid}/fixtures/${randomId('fx')}${i}`] = fx; });
      }

      await dbUpdate(stepB);
      invalidateColdCache('pub/index');
      createdInfo = { tid, slug: draft.slug, name: draft.name.trim(), approved: isApprovedNow, autoApproveSetting };
      onCreated?.(tid);
      render();
    } catch (err) {
      btn.disabled = false;
      showSnackbar(err?.message || 'Could not submit tournament. Check your connection and try again.');
    }
  }

  render();
  return () => { destroyed = true; };
}
