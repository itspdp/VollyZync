/**
 * Self-Service Tournament Creation Wizard (#/create)
 * - Uses visual Team & Pool Board in Step 4 (zero "Pool A:" syntax needed!)
 * - Handles pure-Hindi tournament names smoothly with automatic safe URL slug fallback
 * - Respects Admin Auto-Approve ON/OFF & Global Edit Limit settings
 * - Shows Unique Shareable URL, QR code & pre-populated WhatsApp Admin button (never wiped by session updates)
 */
import {
  el, clearNode, slugify, randomId, isValidHttpsUrl, getContrastColor,
  safeImg, m3Icon, sanitizePhoneDigits
} from '../../core/dom.js';
import { compressPosterBundle } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { session, dbGet, dbUpdate, getSiteConfig, signInWithGoogle } from '../../core/firebase.js';
import {
  DEFAULT_RULES, DEFAULT_POINTS_SYSTEM, DEFAULT_TIE_BREAKERS,
  normalizeRules, generateRoundRobinFixtures
} from '../../engine/engine.js';
import { showSnackbar, createNumberStepper } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';
import { createQrSvg } from '../../core/qr.js';
import { createTeamPoolBoard } from './team-pool-board.js';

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

export function mountCreateTournamentView(container, { siteSettings = {}, onCreated = null } = {}) {
  clearNode(container);
  let destroyed = false;

  if (!session.user) {
    const signBtn = el('button', {
      type: 'button', class: 'btn filled lg',
      onClick: async () => {
        signBtn.disabled = true;
        try { await signInWithGoogle(); } catch (err) { signBtn.disabled = false; showSnackbar(err?.message || 'Sign-in cancelled.'); }
      }
    }, t('auth.signInGoogle'));

    container.appendChild(el('section', { class: 'card elevated stack', style: { maxWidth: '540px', margin: '20px auto', textAlign: 'center' } },
      el('div', { style: { display: 'flex', justifyContent: 'center' } }, el('span', { class: 'badge success' }, t('home.freeBadge'))),
      el('h1', {}, t('create.title')),
      el('p', { class: 'muted' }, t('create.subtitle')),
      el('div', { style: { display: 'flex', justifyContent: 'center', marginTop: '6px' } }, signBtn)
    ));
    return () => {};
  }

  const DRAFT_KEY = 'vz_create_draft_v2';
  let step = 1;
  let posterPreviewUrl = '';
  let createdInfo = null;
  const presets = getSiteConfig()?.themePresets || PALETTE.slice(0, 6).map((hex, i) => ({ nameEn: `Color ${i + 1}`, hex }));

  const defaultDraft = {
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
    c1Name: (session.profile?.displayName || session.user.displayName || '').slice(0, 40),
    c1Phone: '',
    c2Name: '',
    c2Phone: '',
    c3Name: '',
    c3Phone: '',
    rules: { ...DEFAULT_RULES },
    pointsMode: 'volleyball3210',
    useGroups: false,
    groups: [
      { id: randomId('grp') + 'a', name: 'Pool A', order: 1 },
      { id: randomId('grp') + 'b', name: 'Pool B', order: 2 }
    ],
    teams: [],
    autoRR: true
  };

  let draft = { ...defaultDraft };
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      if (saved.step >= 1 && saved.step <= 4) step = saved.step;
      if (saved.draft) draft = { ...defaultDraft, ...saved.draft, posterFile: null };
    }
  } catch { /* ignore */ }

  function saveDraft() {
    try {
      const { posterFile, ...serializable } = draft;
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ step, draft: serializable }));
    } catch { /* ignore */ }
  }
  function clearDraft() {
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
  }

  const root = el('section', { class: 'stack', style: { maxWidth: '760px', margin: '0 auto' }, onInput: () => saveDraft(), onChange: () => saveDraft() });
  container.appendChild(root);

  function renderSuccess() {
    clearNode(root);
    const { tid, slug, name, approved, autoApproveSetting } = createdInfo;
    const base = `${window.location.origin}${window.location.pathname}`;
    const publicUrl = `${base}#/t/${encodeURIComponent(slug)}`;
    const adminReviewUrl = `${base}#/admin/tournaments?review=${encodeURIComponent(tid)}`;

    const adminWaNum = siteSettings.adminWhatsapp || getSiteConfig()?.defaults?.adminWhatsapp || '';
    const waMsg = `Hello Admin! Please review & approve our volleyball tournament on VollyZync:%0A`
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
        el('span', { class: `badge ${approved ? 'success' : 'warning'}` }, approved ? 'PUBLISHED' : 'PENDING APPROVAL')
      ),
      el('h1', {}, approved ? t('create.successApprovedTitle') : t('create.successPendingTitle')),
      el('p', { class: 'muted' }, approved
        ? 'Your tournament page is live! Share your unique link below and add or update teams anytime.'
        : 'Preview your unique tournament page now. Once Admin approves it, it appears publicly on the homepage.'),
      el('div', { class: 'card tonal stack-sm', style: { textAlign: 'left' } },
        el('strong', {}, 'Unique Tournament Link:'),
        el('p', { style: { wordBreak: 'break-all', fontSize: '0.92rem' } }, publicUrl),
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn filled sm', onClick: async () => { await navigator.clipboard.writeText(publicUrl); showSnackbar(t('app.copied')); } }, t('app.copy')),
          el('a', { class: 'btn tonal sm', href: `#/t/${encodeURIComponent(slug)}` }, 'Open Page'),
          el('a', { class: 'btn outlined sm', href: `#/organiser/${encodeURIComponent(tid)}/teams` }, t('nav.manage'))
        )
      ),
      el('div', { class: 'qr-box', style: { alignSelf: 'center' } }, createQrSvg(publicUrl, 180)),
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
    saveDraft();
    clearNode(root);

    const stepLabels = [t('create.step1'), t('create.step2'), t('create.step3'), t('create.step4')];
    root.append(
      el('div', {}, el('h1', {}, t('create.title')), el('p', { class: 'muted' }, t('create.subtitle'))),
      el('div', { class: 'step-bar' },
        ...stepLabels.map((lbl, i) => el('span', { class: `step-pill ${i + 1 === step ? 'active' : (i + 1 < step ? 'done' : '')}` }, lbl))
      )
    );

    const card = el('div', { class: 'card elevated stack' });

    if (step === 1) {
      const nameIn = el('input', {
        type: 'text', value: draft.name, maxLength: 80, placeholder: 'e.g. Amla Cup Volleyball 2026',
        onInput: () => {
          draft.name = nameIn.value;
          if (!slugIn.dataset.edited) {
            draft.slug = slugify(draft.name, { fallbackPrefix: draft.name.trim().length >= 2 ? 'cup' : '' });
            slugIn.value = draft.slug;
          }
        }
      });
      const slugIn = el('input', {
        type: 'text', value: draft.slug, maxLength: 50, placeholder: 'amla-cup-2026',
        onInput: () => { slugIn.dataset.edited = '1'; draft.slug = slugify(slugIn.value); }
      });
      const counter = el('div', { class: 'char-counter' }, `${draft.description.length} / 1000`);
      const descIn = el('textarea', {
        rows: 4, maxLength: 1000, value: draft.description,
        placeholder: 'Entry rules, prize pool, reporting time, ground directions... (max 1000 characters)',
        onInput: () => { draft.description = descIn.value.slice(0, 1000); counter.textContent = `${draft.description.length} / 1000`; }
      });
      const sDate = el('input', { type: 'date', value: draft.startDate, onInput: () => { draft.startDate = sDate.value; } });
      const eDate = el('input', { type: 'date', value: draft.endDate, onInput: () => { draft.endDate = eDate.value; } });
      const venIn = el('input', { type: 'text', value: draft.venue, placeholder: 'Ground Name, Village / City', onInput: () => { draft.venue = venIn.value; } });
      const mapIn = el('input', { type: 'url', value: draft.mapUrl, placeholder: 'https://maps.google.com/...', onInput: () => { draft.mapUrl = mapIn.value; } });
      const courtsIn = el('input', { type: 'text', value: draft.courtsText, placeholder: '1, 2', onInput: () => { draft.courtsText = courtsIn.value; } });

      const colIn = el('input', { type: 'color', value: draft.accentColor, style: { width: '54px', height: '42px', padding: '2px' }, onInput: () => { draft.accentColor = colIn.value; } });
      const swatchRow = el('div', { class: 'row' },
        ...presets.slice(0, 6).map((p) => el('button', {
          type: 'button', class: 'chip',
          style: { background: p.hex, color: getContrastColor(p.hex) },
          onClick: () => { draft.accentColor = p.hex; colIn.value = p.hex; }
        }, p.nameEn.split(' ')[0])),
        colIn
      );

      const posterUrlIn = el('input', {
        type: 'url', value: draft.posterUrl, placeholder: 'https://... or upload photo below',
        onChange: () => { draft.posterUrl = posterUrlIn.value.trim(); draft.posterFile = null; render(); }
      });
      const posterFileIn = el('input', {
        type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true,
        onChange: () => {
          const f = posterFileIn.files?.[0];
          if (!f) return;
          if (f.size > 5 * 1024 * 1024) { showSnackbar('Poster must be 5 MB or smaller.'); posterFileIn.value = ''; return; }
          draft.posterFile = f; draft.posterUrl = '';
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
      } else prevBox.appendChild(el('span', { class: 'muted' }, t('create.posterLabel')));

      card.append(
        el('div', { class: 'field' }, el('label', {}, t('create.nameLabel')), nameIn),
        el('div', { class: 'field' }, el('label', {}, t('create.slugLabel')), slugIn),
        el('div', { class: 'field' }, el('label', {}, t('create.descLabel')), descIn, counter),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, t('create.startDate')), sDate),
          el('div', { class: 'field' }, el('label', {}, t('create.endDate')), eDate)
        ),
        el('div', { class: 'field' }, el('label', {}, t('create.venueLabel')), venIn),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, t('create.mapLabel')), mapIn),
          el('div', { class: 'field' }, el('label', {}, t('create.courtsLabel')), courtsIn)
        ),
        el('div', { class: 'field' }, el('label', {}, t('create.colorLabel')), swatchRow),
        el('div', { class: 'stack-sm' },
          el('div', { class: 'field', style: { marginBottom: '4px' } }, el('label', {}, t('create.posterLabel')), posterUrlIn),
          el('div', { class: 'btn-row' },
            el('button', { type: 'button', class: 'btn tonal sm', onClick: () => posterFileIn.click() }, m3Icon('upload'), t('create.uploadPoster')),
            (draft.posterFile || draft.posterUrl) ? el('button', { type: 'button', class: 'btn text sm', onClick: () => { draft.posterFile = null; draft.posterUrl = ''; render(); } }, t('app.delete')) : null,
            posterFileIn
          ),
          prevBox
        ),
        el('div', { class: 'row-between' }, el('a', { class: 'btn text', href: '#/', onClick: () => clearDraft() }, t('app.cancel')), el('button', {
          type: 'button', class: 'btn filled', onClick: () => {
            if (draft.name.trim().length < 2) { showSnackbar('Enter tournament name.'); return; }
            if (draft.slug.length < 2) draft.slug = slugify(draft.name, { fallbackPrefix: 'cup' });
            if (!draft.venue.trim()) { showSnackbar('Please enter the ground/venue.'); return; }
            if (!isValidHttpsUrl(draft.mapUrl) || !isValidHttpsUrl(draft.posterUrl)) { showSnackbar('URLs must start with https://'); return; }
            step = 2; render();
          }
        }, t('app.next'), ' →'))
      );
    } else if (step === 2) {
      const c1N = el('input', { type: 'text', maxLength: 50, value: draft.c1Name, placeholder: t('create.primaryWaName'), onInput: () => { draft.c1Name = c1N.value; } });
      const c1P = el('input', { type: 'text', maxLength: 18, inputmode: 'tel', value: draft.c1Phone, placeholder: '10-digit WhatsApp number', onInput: () => { draft.c1Phone = c1P.value; } });
      const c2N = el('input', { type: 'text', maxLength: 50, value: draft.c2Name, placeholder: t('create.member2Name'), onInput: () => { draft.c2Name = c2N.value; } });
      const c2P = el('input', { type: 'text', maxLength: 18, inputmode: 'tel', value: draft.c2Phone, placeholder: '10-digit phone number', onInput: () => { draft.c2Phone = c2P.value; } });
      const c3N = el('input', { type: 'text', maxLength: 50, value: draft.c3Name, placeholder: t('create.member3Name'), onInput: () => { draft.c3Name = c3N.value; } });
      const c3P = el('input', { type: 'text', maxLength: 18, inputmode: 'tel', value: draft.c3Phone, placeholder: '10-digit phone number', onInput: () => { draft.c3Phone = c3P.value; } });

      card.append(
        el('h2', {}, t('create.contactsTitle')),
        el('div', { class: 'card tonal stack-sm' },
          el('strong', {}, '1. ' + t('create.primaryWaName')),
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, t('create.primaryWaName')), c1N),
            el('div', { class: 'field' }, el('label', {}, t('create.primaryWaPhone')), c1P)
          )
        ),
        el('div', { class: 'card tonal stack-sm' },
          el('strong', {}, '2. ' + t('create.member2Name')),
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, t('create.member2Name')), c2N),
            el('div', { class: 'field' }, el('label', {}, t('create.member2Phone')), c2P)
          )
        ),
        el('div', { class: 'card tonal stack-sm' },
          el('strong', {}, '3. ' + t('create.member3Name')),
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, t('create.member3Name')), c3N),
            el('div', { class: 'field' }, el('label', {}, t('create.member3Phone')), c3P)
          )
        ),
        el('div', { class: 'row-between' },
          el('button', { type: 'button', class: 'btn text', onClick: () => { step = 1; render(); } }, '← ', t('app.back')),
          el('button', {
            type: 'button', class: 'btn filled', onClick: () => {
              const p1 = sanitizePhoneDigits(draft.c1Phone), p2 = sanitizePhoneDigits(draft.c2Phone), p3 = sanitizePhoneDigits(draft.c3Phone);
              if (!draft.c1Name.trim() || p1.length < 10 || !draft.c2Name.trim() || p2.length < 10 || !draft.c3Name.trim() || p3.length < 10) {
                showSnackbar('Fill all 3 committee names and valid 10-digit phone numbers.');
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
        el('option', { value: 'volleyball3210', selected: draft.pointsMode === 'volleyball3210' }, 'Volleyball 3-2-1-0'),
        el('option', { value: 'simple2', selected: draft.pointsMode === 'simple2' }, 'Simple Win 2 / Loss 0')
      );
      card.append(
        s1.node, s2.node, s3.node,
        el('div', { class: 'field' }, el('label', {}, t('create.pointsSystem')), psSel),
        el('div', { class: 'row-between' },
          el('button', { type: 'button', class: 'btn text', onClick: () => { step = 2; render(); } }, '← ', t('app.back')),
          el('button', { type: 'button', class: 'btn filled', onClick: () => { step = 4; render(); } }, t('app.next'), ' →')
        )
      );
    } else if (step === 4) {
      // Visual Team & Pool Board (zero text syntax!)
      const boardHost = el('div', { class: 'stack' });
      const board = createTeamPoolBoard(boardHost, {
        useGroups: draft.useGroups,
        groups: draft.groups,
        teams: draft.teams,
        onChangeMode: (nextUse) => {
          draft.useGroups = nextUse;
          if (nextUse && !draft.groups.length) {
            draft.groups = [{ id: randomId('grp') + 'a', name: 'Pool A', order: 1 }, { id: randomId('grp') + 'b', name: 'Pool B', order: 2 }];
          }
          // Auto-distribute existing teams neatly into pools when switching to Pools
          if (nextUse) {
            draft.teams.forEach((tm, idx) => {
              if (!tm.groupId) tm.groupId = draft.groups[idx % draft.groups.length].id;
            });
          }
          board.update({ useGroups: draft.useGroups, groups: draft.groups, teams: draft.teams });
        },
        onAddGroup: (name) => {
          draft.groups.push({ id: randomId('grp'), name, order: draft.groups.length + 1 });
          saveDraft();
          board.update({ groups: draft.groups });
        },
        onRenameGroup: (gid, newName) => {
          const g = draft.groups.find((x) => x.id === gid);
          if (g) g.name = newName;
          saveDraft();
          board.update({ groups: draft.groups });
        },
        onDeleteGroup: (gid) => {
          draft.groups = draft.groups.filter((g) => g.id !== gid);
          draft.teams.forEach((tm) => { if (tm.groupId === gid) tm.groupId = ''; });
          board.update({ groups: draft.groups, teams: draft.teams });
        },
        onAddTeams: (list) => {
          draft.teams.push(...list);
          saveDraft();
          board.update({ teams: draft.teams });
        },
        onEditTeam: (teamId, patch) => {
          const tm = draft.teams.find((x) => x.id === teamId);
          if (tm) Object.assign(tm, patch);
          saveDraft();
          board.update({ teams: draft.teams });
        },
        onMoveTeam: (teamId, newGid) => {
          const tm = draft.teams.find((x) => x.id === teamId);
          if (tm) tm.groupId = newGid;
          board.update({ teams: draft.teams });
        },
        onDeleteTeam: (teamId) => {
          draft.teams = draft.teams.filter((x) => x.id !== teamId);
          saveDraft();
          board.update({ teams: draft.teams });
        }
      });

      const rrSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: draft.autoRR, onChange: () => { draft.autoRR = rrSw.checked; } });
      const submitBtn = el('button', { type: 'button', class: 'btn filled lg', onClick: () => submitTournament(submitBtn) }, t('create.submitBtn'));

      card.append(
        el('p', { class: 'label muted' }, t('org.teamsUnlimitedHint')),
        boardHost,
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, t('create.autoRRLabel')), rrSw),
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
      let finalSlug = draft.slug || slugify(draft.name, { fallbackPrefix: 'cup' });
      const existingSlug = await dbGet(`pub/slugs/${finalSlug}`);
      if (existingSlug) {
        btn.disabled = false;
        showSnackbar(`URL slug "${finalSlug}" is already taken. Go back to Step 1 and pick another.`);
        return;
      }

      const remoteSite = (await dbGet('site/settings').catch(() => null)) || siteSettings || {};
      const autoApproveSetting = Boolean(remoteSite.autoApproveTournaments);
      const defaultMaxEdits = Number(remoteSite.defaultMaxEdits || 5);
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

      await dbUpdate({
        [`pub/slugs/${finalSlug}`]: tid,
        [`pub/index/${tid}`]: {
          slug: finalSlug, name: draft.name.trim(), dates: datesStr, venue: draft.venue.trim(),
          status: initialStatus, approved: isApprovedNow, ownerUid: session.user.uid,
          accentColor: draft.accentColor, posterRef, thumbRef, activeCourts: courts.length
        },
        [`pub/${tid}/meta`]: {
          name: draft.name.trim(), slug: finalSlug,
          description: draft.description.trim().slice(0, 1000),
          contacts, startDate: draft.startDate, endDate: draft.endDate,
          venue: draft.venue.trim(), mapUrl: draft.mapUrl.trim(),
          status: initialStatus, approved: isApprovedNow,
          ownerUid: session.user.uid,
          ownerName: (draft.c1Name.trim() || session.user.displayName || 'Organiser').slice(0, 40),
          editCount: 0, maxEdits: defaultMaxEdits, editLimitDisabled: false,
          accentColor: draft.accentColor, posterRef, thumbRef,
          useGroups: Boolean(draft.useGroups), courts,
          defaultRules: normalizeRules(draft.rules),
          pointsSystem: { ...DEFAULT_POINTS_SYSTEM, mode: draft.pointsMode },
          tieBreakers: [...DEFAULT_TIE_BREAKERS],
          aboutEn: draft.description.trim().slice(0, 1000), aboutHi: '',
          createdAt: Date.now()
        }
      });

      const stepB = {
        ...posterMediaUpdates,
        [`members/${tid}/${session.user.uid}`]: { owner: true, organiser: true, scorer: true },
        [`userMemberships/${session.user.uid}/${tid}`]: { owner: true, organiser: true, scorer: true },
        [`pub/${tid}/layout`]: { sections: defaultLayoutSections() },
        [`pub/${tid}/promo`]: { message: { title: '', body: '', btnLabel: '', btnUrl: '' }, ticker: [], prizes: [], banners: [] }
      };

      if (draft.useGroups) {
        draft.groups.forEach((g, idx) => {
          stepB[`pub/${tid}/groups/${g.id}`] = { name: g.name.slice(0, 40), order: idx + 1 };
        });
      }

      draft.teams.forEach((tm, idx) => {
        stepB[`pub/${tid}/teams/${tm.id}`] = {
          name: tm.name, short: tm.short, color: tm.color, logoUrl: '',
          groupId: draft.useGroups ? (tm.groupId || '') : '',
          order: idx + 1
        };
      });

      if (draft.autoRR && draft.teams.length >= 2) {
        let ord = 1;
        const allGen = [];
        if (!draft.useGroups) {
          const res = generateRoundRobinFixtures(draft.teams.map((x) => x.id), { groupId: '', court: courts[0], roundPrefix: 'League', startOrder: ord });
          for (const fx of res.fixtures) { allGen.push(fx); ord++; }
        } else {
          for (const g of draft.groups) {
            const ids = draft.teams.filter((x) => x.groupId === g.id).map((x) => x.id);
            const res = generateRoundRobinFixtures(ids, { groupId: g.id, court: courts[0], roundPrefix: g.name, existingFixtures: allGen, startOrder: ord });
            for (const fx of res.fixtures) { allGen.push(fx); ord++; }
          }
        }
        allGen.forEach((fx, i) => { stepB[`pub/${tid}/fixtures/${randomId('fx')}${i}`] = fx; });
      }

      await dbUpdate(stepB);
      invalidateColdCache('pub/index');
      clearDraft();
      createdInfo = { tid, slug: finalSlug, name: draft.name.trim(), approved: isApprovedNow, autoApproveSetting };
      onCreated?.(tid);
      render();
    } catch (err) {
      btn.disabled = false;
      showSnackbar(err?.message || 'Could not submit tournament.');
    }
  }

  render();
  return () => { destroyed = true; };
}
