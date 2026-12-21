/**
 * Organiser Workspace (v2.1)
 * For tournament owners & assigned organisers:
 * 1. Details (Edit tournament details, description 1000 chars, poster, 3 contacts — enforces 5-edit cap after approval)
 * 2. Teams & Fixtures (Group-wise / No-Group teams + guarded blank-time Round-Robin — counts toward 5-edit cap after approval)
 * 3. Scorers (Approve / Reject / Remove Scorer applications for THIS tournament)
 * 4. Promo (Message, Ticker, Prizes, Break Banners — strictly Organiser/Admin only)
 * 5. Share Link (Unique Tournament URL + Admin Blogger URL + QR + WhatsApp Admin if pending)
 */
import {
  el, clearNode, safeUrl, isValidHttpsUrl, isValidImageRef, randomId,
  sanitizePhoneDigits, getContrastColor, m3Icon
} from '../../core/dom.js';
import { purgeExpiredMedia } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { session, getAssignedTournaments, dbGet, dbSet, dbUpdate, dbRemove, getSiteConfig } from '../../core/firebase.js';
import { generateRoundRobinFixtures, FIXTURE_LIMITS } from '../../engine/engine.js';
import { emptyState, showSnackbar, createImagePicker, openModal, confirmDialog, openSupportCard } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';
import { createQrSvg } from '../../core/qr.js';
import { navigate } from '../../core/router.js';

const PALETTE = ['#1B6B52', '#1D4ED8', '#B44324', '#4338CA', '#B45309', '#BE123C', '#0F766E', '#7C3AED'];

export function mountOrganiserWorkspace(container, { activeTid = '', tab = 'details', siteSettings = {} } = {}) {
  clearNode(container);
  let destroyed = false;
  let currentTid = activeTid;
  const validTabs = ['details', 'teams', 'scorers', 'message', 'ticker', 'prizes', 'banners', 'share'];
  let currentTab = validTabs.includes(tab) ? tab : 'details';
  let validTournaments = [];
  let meta = {};
  let promo = { message: { title: '', body: '', btnLabel: '', btnUrl: '' }, ticker: [], prizes: [], banners: [] };
  let teams = [];
  let groups = [];
  let fixtures = [];
  let scorerRequests = [];
  let membersMap = {};

  const root = el('section', { class: 'stack' });
  container.appendChild(root);

  const isOwnerOrAdmin = () => session.isAdmin || (meta?.ownerUid === session.user?.uid);
  const maxEdits = () => Number(meta?.maxEdits || 5);
  const editsUsed = () => Number(meta?.editCount || 0);
  const editsLeft = () => Math.max(0, maxEdits() - editsUsed());
  const isLockedAfter5 = () => !session.isAdmin && Boolean(meta?.approved) && editsUsed() >= maxEdits();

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

  function nextEditUpdate() {
    if (session.isAdmin || !meta?.approved) return {};
    return { [`pub/${currentTid}/meta/editCount`]: editsUsed() + 1 };
  }

  async function reloadCurrentTournament() {
    const [m, p, tRaw, gRaw, fRaw, srRaw, memRaw] = await Promise.all([
      dbGet(`pub/${currentTid}/meta`),
      dbGet(`pub/${currentTid}/promo`),
      dbGet(`pub/${currentTid}/teams`),
      dbGet(`pub/${currentTid}/groups`),
      dbGet(`pub/${currentTid}/fixtures`),
      dbGet(`scorerRequests/${currentTid}`).catch(() => null),
      dbGet(`members/${currentTid}`).catch(() => null)
    ]);
    if (destroyed) return;
    meta = m || {};
    promo = normalizePromo(p);
    teams = tRaw ? Object.entries(tRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    groups = gRaw ? Object.entries(gRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    fixtures = fRaw ? Object.entries(fRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    scorerRequests = srRaw ? Object.entries(srRaw).map(([uid, v]) => ({ uid, ...v })) : [];
    membersMap = memRaw || {};
    renderWorkspace();
  }

  function renderLockedBanner() {
    return el('div', { class: 'status-banner error', style: { borderRadius: 'var(--radius-lg)' } },
      el('span', {}, t('org.editsLocked')),
      el('button', { type: 'button', class: 'btn filled sm', onClick: () => openSupportCard() }, t('pub.contactSupport'))
    );
  }

  // ==================== 1. Details Tab (5-Edit Cap) ====================
  function renderDetailsTab(host) {
    if (!isOwnerOrAdmin()) {
      host.appendChild(el('div', { class: 'card tonal' }, 'Only the tournament creator or Admin can edit core tournament details.'));
      return;
    }

    const locked = isLockedAfter5();
    if (locked) host.appendChild(renderLockedBanner());
    else if (meta.approved && !session.isAdmin) {
      host.appendChild(el('div', { class: 'status-banner info', style: { borderRadius: 'var(--radius-lg)' } },
        el('span', {}, t('org.editsLeft', { left: editsLeft(), max: maxEdits() }))
      ));
    }

    const contacts = Array.isArray(meta.contacts) && meta.contacts.length === 3
      ? meta.contacts.map((c) => ({ ...c }))
      : [{ role: 'whatsapp', name: '', phone: '' }, { role: 'committee', name: '', phone: '' }, { role: 'committee', name: '', phone: '' }];

    let nextPosterRef = meta.posterRef || '';
    let nextThumbRef = meta.thumbRef || '';

    const nameIn = el('input', { type: 'text', maxLength: 80, value: meta.name || '', disabled: locked });
    const descCounter = el('div', { class: 'char-counter' }, `${(meta.description || '').length} / 1000`);
    const descIn = el('textarea', {
      rows: 4, maxLength: 1000, value: meta.description || meta.aboutEn || '', disabled: locked,
      onInput: () => { descCounter.textContent = `${descIn.value.length} / 1000`; }
    });
    const venueIn = el('input', { type: 'text', value: meta.venue || '', disabled: locked });
    const mapIn = el('input', { type: 'url', value: meta.mapUrl || '', disabled: locked });
    const startIn = el('input', { type: 'date', value: meta.startDate || '', disabled: locked });
    const endIn = el('input', { type: 'date', value: meta.endDate || '', disabled: locked });
    const statusSel = el('select', { disabled: locked || !meta.approved },
      ...['upcoming', 'live', 'completed'].map((st) => el('option', { value: st, selected: meta.status === st }, st.toUpperCase()))
    );

    const cInputs = contacts.map((c, idx) => {
      const nIn = el('input', { type: 'text', maxLength: 50, value: c.name || '', disabled: locked });
      const pIn = el('input', { type: 'text', maxLength: 18, value: c.phone || '', disabled: locked });
      return { nIn, pIn, role: idx === 0 ? 'whatsapp' : 'committee' };
    });

    const posterPicker = locked ? null : createImagePicker({
      tid: currentTid,
      value: nextPosterRef,
      policyKey: 'poster',
      label: 'Tournament Poster (max 5 MB · 10-day expiry)',
      onChange: (ref, thb) => { nextPosterRef = ref; nextThumbRef = thb || ref; }
    });

    const saveBtn = el('button', {
      type: 'button', class: 'btn filled lg', disabled: locked,
      onClick: async () => {
        if (!isValidHttpsUrl(mapIn.value) || !isValidImageRef(nextPosterRef)) { showSnackbar('URLs must start with https://'); return; }
        const cleanContacts = cInputs.map(({ nIn, pIn, role }) => ({ role, name: nIn.value.trim().slice(0, 50), phone: pIn.value.trim().slice(0, 18) }));
        if (cleanContacts.some((c) => !c.name || sanitizePhoneDigits(c.phone).length < 10)) {
          showSnackbar('All 3 committee contacts need a name and 10-digit phone number.');
          return;
        }
        saveBtn.disabled = true;
        try {
          const nextEditCount = (!session.isAdmin && meta.approved) ? editsUsed() + 1 : editsUsed();
          const nextStatus = meta.approved ? statusSel.value : meta.status;
          const updatedMeta = {
            ...meta,
            name: nameIn.value.trim(),
            description: descIn.value.trim().slice(0, 1000),
            aboutEn: descIn.value.trim().slice(0, 1000),
            venue: venueIn.value.trim(),
            mapUrl: mapIn.value.trim(),
            startDate: startIn.value,
            endDate: endIn.value,
            status: nextStatus,
            contacts: cleanContacts,
            posterRef: nextPosterRef,
            thumbRef: nextThumbRef,
            editCount: nextEditCount
          };
          const datesStr = [startIn.value, endIn.value].filter(Boolean).join(' – ');
          await dbUpdate({
            [`pub/${currentTid}/meta`]: updatedMeta,
            [`pub/index/${currentTid}`]: {
              slug: meta.slug,
              name: updatedMeta.name,
              dates: datesStr,
              venue: updatedMeta.venue,
              status: updatedMeta.status,
              approved: Boolean(meta.approved),
              ownerUid: meta.ownerUid,
              accentColor: meta.accentColor || '#1B6B52',
              posterRef: nextPosterRef,
              thumbRef: nextThumbRef,
              activeCourts: (meta.courts || ['1']).length
            }
          });
          invalidateColdCache(`pub/${currentTid}`);
          invalidateColdCache('pub/index');
          showSnackbar(t('app.saved'));
          reloadCurrentTournament();
        } catch (err) {
          saveBtn.disabled = false;
          showSnackbar(err?.message || 'Could not save details.');
        }
      }
    }, t('app.save'));

    host.appendChild(el('div', { class: 'card stack-sm' },
      el('div', { class: 'field' }, el('label', {}, 'Tournament Name'), nameIn),
      meta.approved ? el('div', { class: 'field' }, el('label', {}, 'Tournament Status'), statusSel) : null,
      el('div', { class: 'field' }, el('label', {}, t('create.descLabel')), descIn, descCounter),
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, 'Start Date'), startIn),
        el('div', { class: 'field' }, el('label', {}, 'End Date'), endIn)
      ),
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, 'Venue'), venueIn),
        el('div', { class: 'field' }, el('label', {}, 'Map Link (https://)'), mapIn)
      ),
      posterPicker ? posterPicker.node : null,
      el('h3', { style: { marginTop: '8px' } }, t('create.contactsTitle')),
      ...cInputs.map(({ nIn, pIn }, i) => el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, i === 0 ? 'Primary WhatsApp Name' : `Member ${i + 1} Name`), nIn),
        el('div', { class: 'field' }, el('label', {}, i === 0 ? 'Primary WhatsApp Phone' : `Member ${i + 1} Phone`), pIn)
      )),
      saveBtn
    ));
  }

  // ==================== 2. Teams & Guarded Fixtures Tab (5-Edit Cap) ====================
  function renderTeamsTab(host) {
    if (!isOwnerOrAdmin()) {
      host.appendChild(el('div', { class: 'card tonal' }, 'Only the tournament creator or Admin can edit teams and fixtures.'));
      return;
    }
    const locked = isLockedAfter5();
    if (locked) host.appendChild(renderLockedBanner());
    else if (meta.approved && !session.isAdmin) {
      host.appendChild(el('div', { class: 'status-banner info', style: { borderRadius: 'var(--radius-lg)' } },
        el('span', {}, `${t('org.editsLeft', { left: editsLeft(), max: maxEdits() })} — Each save here uses 1 edit.`)
      ));
    }

    const teamName = (id) => teams.find((x) => x.id === id)?.name || id;

    function openBulkTeams() {
      const area = el('textarea', { rows: 7, placeholder: 'One team name per line...' });
      const grpSel = el('select', {}, el('option', { value: '' }, t('admin.noGroupOption')), ...groups.map((g) => el('option', { value: g.id }, g.name)));
      openModal({
        title: t('admin.bulkAddTeams'),
        body: el('div', { class: 'stack-sm' },
          el('div', { class: 'field' }, el('label', {}, 'Group'), grpSel),
          el('div', { class: 'field' }, el('label', {}, 'Team names'), area)
        ),
        actions: [
          { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
          {
            label: 'Save Teams', variant: 'filled',
            onClick: async (d) => {
              const names = area.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
              if (!names.length) return;
              const updates = { ...nextEditUpdate() };
              names.forEach((nm, i) => {
                const id = `${randomId('tm')}${i}`;
                updates[`pub/${currentTid}/teams/${id}`] = {
                  name: nm.slice(0, 50),
                  short: nm.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || `T${teams.length + i + 1}`,
                  color: PALETTE[(teams.length + i) % PALETTE.length],
                  logoUrl: '',
                  groupId: grpSel.value,
                  order: teams.length + i + 1
                };
              });
              await dbUpdate(updates);
              invalidateColdCache(`pub/${currentTid}`);
              showSnackbar(`Added ${names.length} teams.`);
              d.close();
              reloadCurrentTournament();
            }
          }
        ]
      });
    }

    async function autoGenerateRR(groupId, scopeName, ids) {
      const res = generateRoundRobinFixtures(ids, {
        groupId, court: (meta.courts || ['1'])[0], roundPrefix: scopeName,
        existingFixtures: fixtures, startOrder: fixtures.length + 1
      });
      if (res.blockedReason === 'ALL_PAIRS_EXIST') { showSnackbar('All matchups already exist!'); return; }
      if (res.blockedReason) { showSnackbar(`Blocked: ${res.blockedReason}`); return; }
      const updates = { ...nextEditUpdate() };
      res.fixtures.forEach((fx, i) => { updates[`pub/${currentTid}/fixtures/${randomId('fx')}${i}`] = fx; });
      await dbUpdate(updates);
      invalidateColdCache(`pub/${currentTid}`);
      showSnackbar(`Generated ${res.fixtures.length} fixtures (blank date & time).`);
      reloadCurrentTournament();
    }

    host.appendChild(el('div', { class: 'row-between' },
      el('h2', {}, `${t('nav.teams')} (${teams.length}) & ${t('nav.fixtures')} (${fixtures.length}/${FIXTURE_LIMITS.maxTotalFixturesPerTournament})`),
      el('div', { class: 'btn-row' },
        el('button', { type: 'button', class: 'btn filled sm', disabled: locked, onClick: openBulkTeams }, t('admin.bulkAddTeams')),
        el('button', {
          type: 'button', class: 'btn tonal sm', disabled: locked || teams.length < 2,
          onClick: () => autoGenerateRR('', 'League', teams.map((x) => x.id))
        }, t('admin.generateRR'))
      )
    ));

    if (teams.length) {
      host.appendChild(el('div', { class: 'row' }, ...teams.map((tm) => {
        const bg = tm.color || '#1B6B52';
        return el('span', { class: 'team-chip-accent', style: { background: bg, color: getContrastColor(bg) } }, tm.name);
      })));
    }
    if (fixtures.length) {
      host.appendChild(el('div', { class: 'stack-sm' }, ...fixtures.map((f) => el('div', { class: 'card row-between' },
        el('div', {}, el('strong', {}, `${teamName(f.aId)} vs ${teamName(f.bId)}`), el('div', { class: 'label muted' }, `${f.round || ''} · ${f.status}`)),
        !locked ? el('button', {
          type: 'button', class: 'btn danger-tonal sm',
          onClick: async () => {
            const ok = await confirmDialog({ title: 'Delete fixture?', message: `${teamName(f.aId)} vs ${teamName(f.bId)}` });
            if (!ok) return;
            await dbUpdate({ ...nextEditUpdate(), [`pub/${currentTid}/fixtures/${f.id}`]: null });
            reloadCurrentTournament();
          }
        }, t('app.delete')) : null
      ))));
    } else {
      host.appendChild(emptyState({ title: 'No fixtures yet', subtitle: 'Add teams and tap Generate Round-Robin.' }));
    }
  }

  // ==================== 3. Scorer Applications Tab (Organiser Approves Scorers for Own Tournament) ====================
  function renderScorersTab(host) {
    if (!isOwnerOrAdmin()) {
      host.appendChild(el('div', { class: 'card tonal' }, 'Only the tournament organiser or Admin can approve scorers.'));
      return;
    }

    const pending = scorerRequests.filter((r) => r.status === 'pending');
    const approvedIds = Object.entries(membersMap).filter(([, m]) => m?.scorer).map(([uid, m]) => ({ uid, ...m }));

    async function approveScorer(req) {
      const existing = membersMap[req.uid] || {};
      const nextMemb = { ...existing, scorer: true };
      await dbUpdate({
        [`scorerRequests/${currentTid}/${req.uid}/status`]: 'approved',
        [`members/${currentTid}/${req.uid}`]: nextMemb,
        [`userMemberships/${req.uid}/${currentTid}`]: nextMemb
      });
      showSnackbar(`${req.displayName} approved as Scorer!`);
      reloadCurrentTournament();
    }

    async function rejectScorer(req) {
      await dbUpdate({ [`scorerRequests/${currentTid}/${req.uid}/status`]: 'rejected' });
      showSnackbar(`Request from ${req.displayName} rejected.`);
      reloadCurrentTournament();
    }

    async function removeScorer(uid) {
      if (uid === meta.ownerUid) { showSnackbar('Tournament owner cannot be removed.'); return; }
      const existing = membersMap[uid] || {};
      const nextMemb = existing.organiser ? { ...existing, scorer: false } : null;
      await dbUpdate({
        [`members/${currentTid}/${uid}`]: nextMemb,
        [`userMemberships/${uid}/${currentTid}`]: nextMemb,
        [`scorerRequests/${currentTid}/${uid}/status`]: 'rejected'
      });
      showSnackbar('Scorer access removed.');
      reloadCurrentTournament();
    }

    host.appendChild(el('h2', {}, `${t('org.scorerAppsTitle')} (${pending.length})`));
    if (pending.length) {
      host.appendChild(el('div', { class: 'grid-2' }, ...pending.map((req) => el('div', { class: 'card stack-sm' },
        el('div', { class: 'row-between' }, el('strong', {}, req.displayName), el('span', { class: 'badge warning' }, 'PENDING')),
        req.note ? el('p', { class: 'muted' }, req.note) : null,
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn filled sm', onClick: () => approveScorer(req) }, t('admin.approve')),
          el('button', { type: 'button', class: 'btn danger-tonal sm', onClick: () => rejectScorer(req) }, t('admin.reject'))
        )
      ))));
    } else {
      host.appendChild(el('p', { class: 'muted' }, 'No pending scorer applications. Anyone can apply from your tournament page.'));
    }

    host.appendChild(el('h2', { style: { marginTop: '12px' } }, `${t('org.approvedScorersTitle')} (${approvedIds.length})`));
    host.appendChild(el('div', { class: 'stack-sm' }, ...approvedIds.map((m) => {
      const reqInfo = scorerRequests.find((r) => r.uid === m.uid);
      const label = m.owner ? `${meta.ownerName || 'Organiser'} (Owner)` : (reqInfo?.displayName || m.uid.slice(0, 10));
      return el('div', { class: 'card row-between' },
        el('strong', {}, label),
        !m.owner ? el('button', { type: 'button', class: 'btn danger-tonal sm', onClick: () => removeScorer(m.uid) }, t('admin.suspend')) : el('span', { class: 'badge success' }, 'OWNER')
      );
    })));
  }

  // ==================== 4. Promo Sub-tabs (Strictly Organiser / Admin only) ====================
  async function savePromoSub(sub, data) {
    try {
      await dbSet(`pub/${currentTid}/promo/${sub}`, data);
      invalidateColdCache(`pub/${currentTid}`);
      showSnackbar(t('app.saved'));
    } catch (err) {
      showSnackbar(err?.message || 'Could not save.');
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
            savePromoSub('message', { title: m.title.trim(), body: m.body.trim(), btnLabel: m.btnLabel.trim(), btnUrl: m.btnUrl.trim() });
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
      clearNode(listWrap); clearNode(previewWrap);
      const activeTexts = promo.ticker.filter((x) => x.enabled && x.text).map((x) => x.text);
      if (activeTexts.length) previewWrap.appendChild(el('div', { class: 'ticker-bar' }, el('div', { class: 'ticker-track' }, activeTexts.join('   •   '))));
      promo.ticker.forEach((item, idx) => {
        const textIn = el('input', { type: 'text', maxLength: 240, value: item.text || '', onInput: () => { item.text = textIn.value; } });
        const enSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(item.enabled), onChange: () => { item.enabled = enSw.checked; redraw(); } });
        listWrap.appendChild(el('div', { class: 'card stack-sm' },
          el('div', { class: 'row-between' }, el('strong', {}, `#${idx + 1}`), el('div', { class: 'row' },
            enSw,
            el('button', { type: 'button', class: 'icon-btn', disabled: idx === 0, onClick: () => { [promo.ticker[idx - 1], promo.ticker[idx]] = [promo.ticker[idx], promo.ticker[idx - 1]]; redraw(); } }, '↑'),
            el('button', { type: 'button', class: 'icon-btn', disabled: idx === promo.ticker.length - 1, onClick: () => { [promo.ticker[idx + 1], promo.ticker[idx]] = [promo.ticker[idx], promo.ticker[idx + 1]]; redraw(); } }, '↓'),
            el('button', { type: 'button', class: 'icon-btn', onClick: () => { promo.ticker.splice(idx, 1); redraw(); } }, '✕')
          )),
          textIn
        ));
      });
    };
    redraw();
    host.append(previewWrap, listWrap, el('div', { class: 'btn-row' },
      el('button', { type: 'button', class: 'btn tonal', onClick: () => { promo.ticker.push({ text: '', enabled: true }); redraw(); } }, t('org.addTicker')),
      el('button', { type: 'button', class: 'btn filled', onClick: () => savePromoSub('ticker', promo.ticker) }, t('app.save'))
    ));
  }

  function renderPrizesTab(host) {
    const listWrap = el('div', { class: 'stack' });
    const redraw = () => {
      clearNode(listWrap);
      promo.prizes.forEach((pz, idx) => {
        const rIn = el('input', { type: 'text', maxLength: 60, value: pz.rank || '', onInput: () => { pz.rank = rIn.value; } });
        const pIn = el('input', { type: 'text', maxLength: 120, value: pz.prize || '', onInput: () => { pz.prize = pIn.value; } });
        const sIn = el('input', { type: 'text', maxLength: 80, value: pz.sponsor || '', onInput: () => { pz.sponsor = sIn.value; } });
        const imgPicker = createImagePicker({ tid: currentTid, value: pz.imageUrl || '', policyKey: 'standard', label: 'Prize Photo (<500KB 24h Upload or URL)', onChange: (val) => { pz.imageUrl = val; } });
        listWrap.appendChild(el('div', { class: 'card grid-2' },
          el('div', { class: 'stack-sm' },
            el('div', { class: 'row-between' }, el('strong', {}, `Prize #${idx + 1}`), el('button', { type: 'button', class: 'icon-btn', onClick: () => { promo.prizes.splice(idx, 1); redraw(); } }, '✕')),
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
      el('button', { type: 'button', class: 'btn filled', onClick: () => {
        if (promo.prizes.some((p) => !isValidImageRef(p.imageUrl))) { showSnackbar('Image URLs must use https://'); return; }
        savePromoSub('prizes', promo.prizes);
      } }, t('app.save'))
    ));
  }

  function renderBannersTab(host) {
    const listWrap = el('div', { class: 'stack' });
    const redraw = () => {
      clearNode(listWrap);
      promo.banners.forEach((b, idx) => {
        const hIn = el('input', { type: 'text', maxLength: 100, value: b.headline || '', onInput: () => { b.headline = hIn.value; } });
        const tIn = el('textarea', { maxLength: 300, value: b.text || '', onInput: () => { b.text = tIn.value; } });
        const enSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: b.enabled !== false, onChange: () => { b.enabled = enSw.checked; } });
        const imgPicker = createImagePicker({ tid: currentTid, value: b.imageUrl || '', policyKey: 'standard', label: 'Break Banner (16:9, <500KB 24h Upload or URL)', onChange: (val) => { b.imageUrl = val; } });
        listWrap.appendChild(el('div', { class: 'card grid-2' },
          el('div', { class: 'stack-sm' },
            el('div', { class: 'row-between' }, el('strong', {}, `Banner #${idx + 1}`), el('div', { class: 'row' }, enSw, el('button', { type: 'button', class: 'icon-btn', onClick: () => { promo.banners.splice(idx, 1); redraw(); } }, '✕'))),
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
      el('button', { type: 'button', class: 'btn filled', onClick: () => {
        if (promo.banners.some((b) => !isValidImageRef(b.imageUrl))) { showSnackbar('Image URLs must use https://'); return; }
        savePromoSub('banners', promo.banners);
      } }, t('app.save'))
    ));
  }

  // ==================== 5. Share Tab (Unique URL + Blogger URL + WhatsApp Admin if Pending) ====================
  async function renderShareTab(host) {
    const base = `${window.location.origin}${window.location.pathname}`;
    const uniqueUrl = `${base}#/t/${encodeURIComponent(meta.slug || currentTid)}`;
    const shareObj = await dbGet(`private/${currentTid}/shareUrl`).catch(() => null);
    if (destroyed) return;
    const adminScoreUrl = safeUrl(shareObj?.url);

    const cards = [
      el('div', { class: 'card elevated stack' },
        el('h2', {}, 'Your Unique Tournament Page URL'),
        el('p', { style: { wordBreak: 'break-all' } }, el('strong', {}, uniqueUrl)),
        el('div', { class: 'qr-box', style: { alignSelf: 'center' } }, createQrSvg(uniqueUrl, 190)),
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn filled', onClick: async () => { await navigator.clipboard.writeText(uniqueUrl); showSnackbar(t('app.copied')); } }, t('app.copy')),
          el('button', {
            type: 'button', class: 'btn tonal',
            onClick: async () => {
              if (navigator.share) { try { await navigator.share({ title: meta.name, url: uniqueUrl }); return; } catch { /* cancel */ } }
              await navigator.clipboard.writeText(uniqueUrl); showSnackbar(t('app.copied'));
            }
          }, t('app.share'))
        )
      )
    ];

    if (adminScoreUrl) {
      cards.push(el('div', { class: 'card tonal stack' },
        el('h3', {}, t('scorer.shareTitle')),
        el('p', { style: { wordBreak: 'break-all' } }, adminScoreUrl),
        el('button', { type: 'button', class: 'btn filled sm', onClick: async () => { await navigator.clipboard.writeText(adminScoreUrl); showSnackbar(t('app.copied')); } }, t('app.copy'))
      ));
    }

    if (!meta.approved) {
      const adminWa = siteSettings.adminWhatsapp || getSiteConfig()?.defaults?.adminWhatsapp || '';
      const reviewUrl = `${base}#/admin/tournaments?review=${encodeURIComponent(currentTid)}`;
      const msg = `Hello Admin! Please approve our tournament "${meta.name}" on VollyZync:%0A${encodeURIComponent(uniqueUrl)}%0AAdmin Review: ${encodeURIComponent(reviewUrl)}`;
      const d = sanitizePhoneDigits(adminWa);
      const waHref = d ? `https://wa.me/${d.length === 10 ? '91' + d : d}?text=${msg}` : `https://wa.me/?text=${msg}`;
      cards.push(el('div', { class: 'card tonal stack-sm', style: { border: '2px solid #128c4e' } },
        el('strong', {}, t('create.waAdminPrompt')),
        el('a', { class: 'btn whatsapp', href: waHref, target: '_blank', rel: 'noopener noreferrer' }, '💬 ', t('create.waAdminBtn'))
      ));
    }

    host.appendChild(el('div', { class: 'grid-2' }, ...cards));
  }

  function renderWorkspace() {
    clearNode(root);
    const tSelect = el('select', {
      'aria-label': 'Tournament',
      onChange: () => navigate(`#/organiser/${encodeURIComponent(tSelect.value)}/${currentTab}`)
    }, ...validTournaments.map((x) => el('option', { value: x.id, selected: x.id === currentTid }, `${x.meta.name}${x.meta.approved ? '' : ' (Pending)'}`)));

    const pendingScorerCount = scorerRequests.filter((r) => r.status === 'pending').length;
    const tabs = [
      { id: 'details', label: t('org.tabDetails') },
      { id: 'teams', label: t('org.tabTeams') },
      { id: 'scorers', label: `${t('org.tabScorers')}${pendingScorerCount ? ` (${pendingScorerCount})` : ''}` },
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
      el('div', { class: 'row-between' },
        el('div', {}, el('h1', {}, t('org.title'))),
        el('div', { class: 'row' },
          el('div', { style: { minWidth: '220px' } }, tSelect),
          el('a', { class: 'btn filled sm', href: '#/create' }, m3Icon('plus'), t('home.createTournament'))
        )
      ),
      seg,
      body
    );

    if (currentTab === 'details') renderDetailsTab(body);
    else if (currentTab === 'teams') renderTeamsTab(body);
    else if (currentTab === 'scorers') renderScorersTab(body);
    else if (currentTab === 'message') renderMessageTab(body);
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
      root.appendChild(emptyState({
        title: t('org.title'),
        subtitle: 'Create your first free volleyball tournament to manage teams, scorers, and live announcements.',
        actionLabel: t('home.createTournament'),
        onAction: () => navigate('#/create')
      }));
      return;
    }
    const metas = await Promise.all(tids.map(async (id) => ({ id, meta: await dbGet(`pub/${id}/meta`) })));
    validTournaments = metas.filter((x) => x.meta);
    if (!validTournaments.length) {
      root.appendChild(emptyState({
        title: t('org.noAssigned'),
        actionLabel: t('home.createTournament'),
        onAction: () => navigate('#/create')
      }));
      return;
    }
    currentTid = validTournaments.some((x) => x.id === activeTid) ? activeTid : validTournaments[0].id;
    purgeExpiredMedia(currentTid, { includePosters: false });
    await reloadCurrentTournament();
  })();

  return () => { destroyed = true; };
}
