/**
 * Organiser Workspace (v2.2)
 * - Clean horizontal scrollable .tab-strip (Info, Teams, Schedule, Scorers, Promo, Share)
 * - Info edits respect global & per-tournament 5-edit limit
 * - Teams, Pools, Schedule (per-pool RR + manual Add Match), Scorer Approvals, and Promo are UNLIMITED (0 edits spent!)
 */
import {
  el, clearNode, safeUrl, isValidHttpsUrl, isValidImageRef, randomId,
  sanitizePhoneDigits, m3Icon, copyText
} from '../../core/dom.js';
import { purgeExpiredMedia } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { session, getAssignedTournaments, dbGet, dbSet, dbUpdate, dbRemove, getSiteConfig } from '../../core/firebase.js';
import { generateRoundRobinFixtures, FIXTURE_LIMITS } from '../../engine/engine.js';
import {
  emptyState, showSnackbar, createImagePicker, openModal,
  confirmDialog, openSupportCard, createSearchableTeamSelect
} from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';
import { createQrSvg } from '../../core/qr.js';
import { navigate } from '../../core/router.js';
import { createTeamPoolBoard } from './team-pool-board.js';

export function mountOrganiserWorkspace(container, { activeTid = '', tab = 'details', siteSettings = {} } = {}) {
  clearNode(container);
  let destroyed = false;
  let currentTid = activeTid;
  const validTabs = ['details', 'teams', 'schedule', 'scorers', 'promo', 'share'];
  let currentTab = validTabs.includes(tab) ? tab : 'details';
  let promoSub = ['message', 'ticker', 'prizes', 'banners'].includes(tab) ? tab : 'message';
  if (['message', 'ticker', 'prizes', 'banners'].includes(tab)) currentTab = 'promo';

  let validTournaments = [];
  let meta = {};
  let promo = { message: { title: '', body: '', btnLabel: '', btnUrl: '' }, ticker: [], prizes: [], banners: [] };
  let teams = [];
  let groups = [];
  let fixtures = [];
  let usedTeamIds = new Set();
  let scorerRequests = [];
  let membersMap = {};

  const root = el('section', { class: 'stack' });
  container.appendChild(root);

  const isOwnerOrAdmin = () => session.isAdmin || (meta?.ownerUid === session.user?.uid);
  const globalLimitEnabled = () => siteSettings?.editLimitEnabled !== false;
  const limitActiveForThisTourney = () => !session.isAdmin && Boolean(meta?.approved) && globalLimitEnabled() && !meta?.editLimitDisabled;
  const maxEdits = () => Number(meta?.maxEdits || siteSettings?.defaultMaxEdits || 5);
  const editsUsed = () => Number(meta?.editCount || 0);
  const editsLeft = () => Math.max(0, maxEdits() - editsUsed());
  const isInfoLocked = () => limitActiveForThisTourney() && editsUsed() >= maxEdits();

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

  async function reloadCurrentTournament() {
    const [m, p, tRaw, gRaw, fRaw, rRaw, srRaw, memRaw] = await Promise.all([
      dbGet(`pub/${currentTid}/meta`),
      dbGet(`pub/${currentTid}/promo`),
      dbGet(`pub/${currentTid}/teams`),
      dbGet(`pub/${currentTid}/groups`),
      dbGet(`pub/${currentTid}/fixtures`),
      dbGet(`pub/${currentTid}/results`).catch(() => null),
      dbGet(`scorerRequests/${currentTid}`).catch(() => null),
      dbGet(`members/${currentTid}`).catch(() => null)
    ]);
    if (destroyed) return;
    meta = m || {};
    promo = normalizePromo(p);
    teams = tRaw ? Object.entries(tRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    groups = gRaw ? Object.entries(gRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    fixtures = fRaw ? Object.entries(fRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    usedTeamIds = new Set();
    for (const fx of fixtures) { if (fx.aId) usedTeamIds.add(fx.aId); if (fx.bId) usedTeamIds.add(fx.bId); }
    for (const res of Object.values(rRaw || {})) { if (res?.aId) usedTeamIds.add(res.aId); if (res?.bId) usedTeamIds.add(res.bId); }
    scorerRequests = srRaw ? Object.entries(srRaw).map(([uid, v]) => ({ uid, ...v })) : [];
    membersMap = memRaw || {};
    renderWorkspace();
  }

  // ==================== 1. Info Tab (ONLY tab subject to 5-edit limit) ====================
  function renderDetailsTab(host) {
    if (!isOwnerOrAdmin()) {
      host.appendChild(el('div', { class: 'card tonal' }, 'Only the tournament creator or Admin can edit tournament info.'));
      return;
    }

    const locked = isInfoLocked();
    if (locked) {
      host.appendChild(el('div', { class: 'status-banner error', style: { borderRadius: 'var(--radius-md)' } },
        el('span', {}, t('org.editsLocked')),
        el('button', { type: 'button', class: 'btn filled sm', onClick: () => openSupportCard() }, t('pub.contactSupport'))
      ));
    } else if (limitActiveForThisTourney()) {
      host.appendChild(el('div', { class: 'status-banner info', style: { borderRadius: 'var(--radius-md)' } },
        el('span', {}, t('org.editsLeft', { left: editsLeft(), max: maxEdits() }))
      ));
    } else if (meta.approved && !session.isAdmin) {
      host.appendChild(el('div', { class: 'status-banner info', style: { borderRadius: 'var(--radius-md)' } },
        el('span', {}, t('org.editsUnlimited'))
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

    const cInputs = contacts.map((c, idx) => ({
      role: idx === 0 ? 'whatsapp' : 'committee',
      nIn: el('input', { type: 'text', maxLength: 50, value: c.name || '', disabled: locked }),
      pIn: el('input', { type: 'text', maxLength: 18, value: c.phone || '', disabled: locked })
    }));

    const posterPicker = locked ? null : createImagePicker({
      tid: currentTid, value: nextPosterRef, policyKey: 'poster',
      label: t('create.posterLabel'),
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
          const nextEditCount = limitActiveForThisTourney() ? editsUsed() + 1 : editsUsed();
          const nextStatus = meta.approved ? statusSel.value : meta.status;
          const updatedMeta = {
            ...meta, name: nameIn.value.trim(),
            description: descIn.value.trim().slice(0, 1000), aboutEn: descIn.value.trim().slice(0, 1000),
            venue: venueIn.value.trim(), mapUrl: mapIn.value.trim(),
            startDate: startIn.value, endDate: endIn.value, status: nextStatus,
            contacts: cleanContacts, posterRef: nextPosterRef, thumbRef: nextThumbRef,
            editCount: nextEditCount
          };
          const datesStr = [startIn.value, endIn.value].filter(Boolean).join(' – ');
          await dbUpdate({
            [`pub/${currentTid}/meta`]: updatedMeta,
            [`pub/index/${currentTid}`]: {
              slug: meta.slug, name: updatedMeta.name, dates: datesStr, venue: updatedMeta.venue,
              status: updatedMeta.status, approved: Boolean(meta.approved), ownerUid: meta.ownerUid,
              accentColor: meta.accentColor || '#1B6B52', posterRef: nextPosterRef, thumbRef: nextThumbRef,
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
      el('div', { class: 'field' }, el('label', {}, t('create.nameLabel')), nameIn),
      meta.approved ? el('div', { class: 'field' }, el('label', {}, 'Status'), statusSel) : null,
      el('div', { class: 'field' }, el('label', {}, t('create.descLabel')), descIn, descCounter),
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, t('create.startDate')), startIn),
        el('div', { class: 'field' }, el('label', {}, t('create.endDate')), endIn)
      ),
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, t('create.venueLabel')), venueIn),
        el('div', { class: 'field' }, el('label', {}, t('create.mapLabel')), mapIn)
      ),
      posterPicker ? posterPicker.node : null,
      el('h3', { style: { marginTop: '6px' } }, t('create.contactsTitle')),
      ...cInputs.map(({ nIn, pIn }, i) => el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, i === 0 ? t('create.primaryWaName') : (i === 1 ? t('create.member2Name') : t('create.member3Name'))), nIn),
        el('div', { class: 'field' }, el('label', {}, i === 0 ? t('create.primaryWaPhone') : (i === 1 ? t('create.member2Phone') : t('create.member3Phone'))), pIn)
      )),
      saveBtn
    ));
  }

  // ==================== 2. Teams & Pools Tab (UNLIMITED — 0 edits spent!) ====================
  function renderTeamsTab(host) {
    if (!isOwnerOrAdmin()) {
      host.appendChild(el('div', { class: 'card tonal' }, 'Only the tournament creator or Admin can manage teams & pools.'));
      return;
    }

    host.appendChild(el('p', { class: 'label muted' }, t('org.teamsUnlimitedHint')));
    const boardHost = el('div', { class: 'stack' });
    host.appendChild(boardHost);

    createTeamPoolBoard(boardHost, {
      tid: currentTid,
      useGroups: meta.useGroups === true || groups.length > 0,
      groups,
      teams,
      usedTeamIds,
      onChangeMode: async (nextUse) => {
        const updates = { [`pub/${currentTid}/meta/useGroups`]: Boolean(nextUse) };
        if (nextUse && !groups.length) {
          const gA = randomId('grp') + 'a';
          const gB = randomId('grp') + 'b';
          updates[`pub/${currentTid}/groups/${gA}`] = { name: 'Pool A', order: 1 };
          updates[`pub/${currentTid}/groups/${gB}`] = { name: 'Pool B', order: 2 };
          teams.forEach((tm, idx) => {
            if (!tm.groupId) updates[`pub/${currentTid}/teams/${tm.id}/groupId`] = idx % 2 === 0 ? gA : gB;
          });
        } else if (!nextUse) {
          for (const g of groups) updates[`pub/${currentTid}/groups/${g.id}`] = null;
          for (const tm of teams) updates[`pub/${currentTid}/teams/${tm.id}/groupId`] = '';
        }
        await dbUpdate(updates);
        invalidateColdCache(`pub/${currentTid}`);
        await reloadCurrentTournament();
      },
      onAddGroup: async (name) => {
        await dbSet(`pub/${currentTid}/groups/${randomId('grp')}`, { name: name.slice(0, 40), order: groups.length + 1 });
        invalidateColdCache(`pub/${currentTid}`);
        showSnackbar(`${name} added.`);
        reloadCurrentTournament();
      },
      onRenameGroup: async (gid, newName) => {
        await dbUpdate({ [`pub/${currentTid}/groups/${gid}/name`]: newName.slice(0, 40) });
        invalidateColdCache(`pub/${currentTid}`);
        showSnackbar(t('app.saved'));
        reloadCurrentTournament();
      },
      onEditTeam: async (teamId, patch) => {
        const existing = teams.find((x) => x.id === teamId) || {};
        await dbSet(`pub/${currentTid}/teams/${teamId}`, {
          name: patch.name,
          short: patch.short,
          color: patch.color,
          logoUrl: patch.logoUrl || '',
          groupId: existing.groupId || '',
          order: existing.order || 1
        });
        invalidateColdCache(`pub/${currentTid}`);
        showSnackbar(t('app.saved'));
        reloadCurrentTournament();
      },
      onDeleteGroup: async (gid) => {
        const updates = { [`pub/${currentTid}/groups/${gid}`]: null };
        teams.forEach((tm) => { if (tm.groupId === gid) updates[`pub/${currentTid}/teams/${tm.id}/groupId`] = ''; });
        await dbUpdate(updates);
        invalidateColdCache(`pub/${currentTid}`);
        reloadCurrentTournament();
      },
      onAddTeams: async (list) => {
        const updates = {};
        list.forEach((tm) => {
          updates[`pub/${currentTid}/teams/${tm.id}`] = {
            name: tm.name, short: tm.short, color: tm.color, logoUrl: '', groupId: tm.groupId || '', order: tm.order
          };
        });
        await dbUpdate(updates);
        invalidateColdCache(`pub/${currentTid}`);
        showSnackbar(list.length === 1 ? `${list[0].name} added.` : `Added ${list.length} teams.`);
        reloadCurrentTournament();
      },
      onMoveTeam: async (teamId, newGid) => {
        await dbUpdate({ [`pub/${currentTid}/teams/${teamId}/groupId`]: newGid });
        invalidateColdCache(`pub/${currentTid}`);
        reloadCurrentTournament();
      },
      onDeleteTeam: async (teamId) => {
        await dbRemove(`pub/${currentTid}/teams/${teamId}`);
        invalidateColdCache(`pub/${currentTid}`);
        reloadCurrentTournament();
      }
    });
  }

  // ==================== 3. Schedule (Fixtures) Tab (Per-Pool RR + Manual Add Match — UNLIMITED!) ====================
  function renderScheduleTab(host) {
    if (!isOwnerOrAdmin()) {
      host.appendChild(el('div', { class: 'card tonal' }, 'Only the tournament creator or Admin can manage fixtures.'));
      return;
    }

    const teamName = (id) => teams.find((x) => x.id === id)?.name || id;

    async function runRR(groupId, scopeName, ids) {
      const res = generateRoundRobinFixtures(ids, {
        groupId, court: (meta.courts || ['1'])[0], roundPrefix: scopeName,
        existingFixtures: fixtures, startOrder: fixtures.length + 1
      });
      if (res.blockedReason === 'ALL_PAIRS_EXIST') { showSnackbar(`All matchups for ${scopeName} already exist!`); return; }
      if (res.blockedReason) { showSnackbar(`Blocked: ${res.blockedReason}`); return; }
      const updates = {};
      res.fixtures.forEach((fx, i) => { updates[`pub/${currentTid}/fixtures/${randomId('fx')}${i}`] = fx; });
      await dbUpdate(updates);
      invalidateColdCache(`pub/${currentTid}`);
      showSnackbar(`Generated ${res.fixtures.length} matches for ${scopeName}.`);
      reloadCurrentTournament();
    }

    function openAddMatchModal(existing = null) {
      if (!existing && fixtures.length >= FIXTURE_LIMITS.maxTotalFixturesPerTournament) {
        showSnackbar(`Max ${FIXTURE_LIMITS.maxTotalFixturesPerTournament} matches per tournament.`);
        return;
      }
      let aId = existing?.aId || '', bId = existing?.bId || '';
      const selA = createSearchableTeamSelect({ teams, value: aId, label: t('scorer.selectTeamA'), onChange: (v) => { aId = v; } });
      const selB = createSearchableTeamSelect({ teams, value: bId, label: t('scorer.selectTeamB'), onChange: (v) => { bId = v; } });
      const roundIn = el('input', { type: 'text', value: existing?.round || 'League', placeholder: 'Pool A / Semi-Final / Final' });
      const dateIn = el('input', { type: 'date', value: existing?.scheduledDate || '' });
      const timeIn = el('input', { type: 'text', value: existing?.scheduledTime || '', placeholder: 'Optional (e.g. 5:00 PM)' });
      const courts = Array.isArray(meta.courts) && meta.courts.length ? meta.courts.map(String) : ['1'];
      const courtSel = el('select', {}, ...courts.map((c) => el('option', { value: c, selected: String(existing?.court || '1') === c }, `${t('pub.court')} ${c}`)));

      openModal({
        title: existing ? t('app.edit') : t('org.addMatch'),
        body: el('div', { class: 'stack-sm' },
          selA.node, selB.node,
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, 'Round / Stage'), roundIn),
            el('div', { class: 'field' }, el('label', {}, t('pub.court')), courtSel)
          ),
          el('div', { class: 'grid-2' },
            el('div', { class: 'field' }, el('label', {}, 'Date (Optional)'), dateIn),
            el('div', { class: 'field' }, el('label', {}, 'Time (Optional)'), timeIn)
          )
        ),
        actions: [
          { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
          {
            label: t('app.save'), variant: 'filled',
            onClick: async (d) => {
              if (!aId || !bId || aId === bId) { showSnackbar('Choose two different teams.'); return; }
              try {
              const id = existing?.id || randomId('fx');
              await dbSet(`pub/${currentTid}/fixtures/${id}`, {
                aId, bId, groupId: existing?.groupId || '',
                label: existing?.label || `Match ${fixtures.length + 1}`,
                round: roundIn.value.trim() || 'Match',
                scheduledDate: dateIn.value.trim(),
                scheduledTime: timeIn.value.trim(),
                court: courtSel.value,
                status: existing?.status || 'scheduled',
                resultId: existing?.resultId || '',
                order: existing?.order || (fixtures.length + 1)
              });
              invalidateColdCache(`pub/${currentTid}`);
              showSnackbar(t('app.saved'));
              d.close();
              reloadCurrentTournament();
              } catch (err) { showSnackbar(err?.message || 'Could not save match.'); }
            }
          }
        ]
      });
    }

    // One-click Round-Robin generators per pool (or single open league)
    const genRow = el('div', { class: 'btn-row' });
    if (groups.length) {
      for (const g of groups) {
        const ids = teams.filter((tm) => tm.groupId === g.id).map((tm) => tm.id);
        const prev = generateRoundRobinFixtures(ids, { groupId: g.id, existingFixtures: fixtures });
        genRow.appendChild(el('button', {
          type: 'button', class: 'btn tonal sm',
          disabled: ids.length < 2 || prev.blockedReason === 'ALL_PAIRS_EXIST',
          onClick: () => runRR(g.id, g.name, ids)
        }, prev.blockedReason === 'ALL_PAIRS_EXIST' ? `${g.name}: Ready` : `${g.name} RR (+${prev.fixtures.length})`));
      }
    } else {
      const ids = teams.map((tm) => tm.id);
      const prev = generateRoundRobinFixtures(ids, { groupId: '', existingFixtures: fixtures });
      genRow.appendChild(el('button', {
        type: 'button', class: 'btn tonal sm',
        disabled: ids.length < 2 || prev.blockedReason === 'ALL_PAIRS_EXIST',
        onClick: () => runRR('', 'League', ids)
      }, prev.blockedReason === 'ALL_PAIRS_EXIST' ? 'All Matchups Ready' : `${t('admin.generateRR')} (+${prev.fixtures.length})`));
    }
    genRow.appendChild(el('button', { type: 'button', class: 'btn filled sm', disabled: teams.length < 2, onClick: () => openAddMatchModal(null) }, t('org.addMatch')));

    host.append(
      el('div', { class: 'row-between' }, el('h2', {}, `${t('nav.schedule')} (${fixtures.length}/${FIXTURE_LIMITS.maxTotalFixturesPerTournament})`), genRow)
    );

    if (!fixtures.length) {
      host.appendChild(emptyState({ title: t('pub.noFixtures'), subtitle: teams.length < 2 ? 'Add at least 2 teams in the Teams tab first.' : 'Tap Generate Round-Robin or + Add Match above.' }));
      return;
    }

    host.appendChild(el('div', { class: 'stack-sm' }, ...fixtures.map((f) => {
      const sched = [f.scheduledDate, f.scheduledTime].filter(Boolean).join(' · ') || t('pub.timeTbd');
      const matchUrl = `${window.location.origin}${window.location.pathname}#/t/${encodeURIComponent(meta.slug || currentTid)}/match/${encodeURIComponent(f.id)}`;
      return el('div', { class: 'card row-between' },
        el('div', {},
          el('strong', {}, `${teamName(f.aId)} vs ${teamName(f.bId)}`),
          el('div', { class: 'label muted' }, `${f.round || ''} · ${t('pub.court')} ${f.court || '1'} · ${sched} · ${f.status.toUpperCase()}`)
        ),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'icon-btn tonal', 'aria-label': t('app.copyMatchLink'), onClick: async () => { const ok = await copyText(matchUrl); showSnackbar(ok ? t('app.copied') : matchUrl); } }, m3Icon('link')),
          el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openAddMatchModal(f) }, t('app.edit')),
          el('button', {
            type: 'button', class: 'btn danger-tonal sm',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Delete match?', message: `${teamName(f.aId)} vs ${teamName(f.bId)}` });
              if (!ok) return;
              try {
                await dbRemove(`pub/${currentTid}/fixtures/${f.id}`);
                invalidateColdCache(`pub/${currentTid}`);
                reloadCurrentTournament();
              } catch (err) { showSnackbar(err?.message || 'Could not delete match.'); }
            }
          }, t('app.delete'))
        )
      );
    })));
  }

  // ==================== 4. Scorers Approval Tab ====================
  function renderScorersTab(host) {
    if (!isOwnerOrAdmin()) {
      host.appendChild(el('div', { class: 'card tonal' }, 'Only the tournament organiser or Admin can approve scorers.'));
      return;
    }

    const pending = scorerRequests.filter((r) => r.status === 'pending');
    const approvedIds = Object.entries(membersMap).filter(([, m]) => m?.scorer).map(([uid, m]) => ({ uid, ...m }));

    async function approveScorer(req) {
      try {
        const existing = membersMap[req.uid] || {};
        const nextMemb = { ...existing, scorer: true };
        await dbUpdate({
          [`scorerRequests/${currentTid}/${req.uid}/status`]: 'approved',
          [`members/${currentTid}/${req.uid}`]: nextMemb,
          [`userMemberships/${req.uid}/${currentTid}`]: nextMemb
        });
        showSnackbar(`${req.displayName} approved as Scorer!`);
        reloadCurrentTournament();
      } catch (err) {
        showSnackbar(err?.message || 'Could not approve scorer.');
      }
    }

    async function rejectScorer(req) {
      try {
        await dbUpdate({ [`scorerRequests/${currentTid}/${req.uid}/status`]: 'rejected' });
        showSnackbar('Application rejected.');
        reloadCurrentTournament();
      } catch (err) {
        showSnackbar(err?.message || 'Could not update request.');
      }
    }

    async function removeScorer(uid) {
      if (uid === meta.ownerUid) { showSnackbar('Tournament owner cannot be removed.'); return; }
      try {
        const existing = membersMap[uid] || {};
        const nextMemb = existing.organiser ? { ...existing, scorer: false } : null;
        const updates = {
          [`members/${currentTid}/${uid}`]: nextMemb,
          [`userMemberships/${uid}/${currentTid}`]: nextMemb
        };
        if (scorerRequests.some((r) => r.uid === uid)) {
          updates[`scorerRequests/${currentTid}/${uid}/status`] = 'rejected';
        }
        await dbUpdate(updates);
        showSnackbar('Scorer access removed.');
        reloadCurrentTournament();
      } catch (err) {
        showSnackbar(err?.message || 'Could not remove scorer.');
      }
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
      host.appendChild(el('p', { class: 'muted' }, 'No pending scorer applications yet.'));
    }

    host.appendChild(el('h2', { style: { marginTop: '10px' } }, `${t('org.approvedScorersTitle')} (${approvedIds.length})`));
    host.appendChild(el('div', { class: 'stack-sm' }, ...approvedIds.map((m) => {
      const reqInfo = scorerRequests.find((r) => r.uid === m.uid);
      const label = m.owner ? `${meta.ownerName || 'Organiser'} (Owner)` : (reqInfo?.displayName || m.uid.slice(0, 10));
      return el('div', { class: 'card row-between' },
        el('strong', {}, label),
        !m.owner ? el('button', { type: 'button', class: 'btn danger-tonal sm', onClick: () => removeScorer(m.uid) }, t('admin.suspend')) : el('span', { class: 'badge success' }, 'OWNER')
      );
    })));
  }

  // ==================== 5. Promo Tab (Message, Ticker, Prizes, Break Banners — strictly Organiser/Admin) ====================
  async function savePromoSub(sub, data) {
    try { await dbUpdate({ [`pub/${currentTid}/promo/${sub}`]: data, [`pub/${currentTid}/promo/updatedAt`]: Date.now() }); invalidateColdCache(`pub/${currentTid}`); showSnackbar(t('app.saved')); }
    catch (err) { showSnackbar(err?.message || 'Could not save.'); }
  }

  function renderPromoTab(host) {
    const subStrip = el('div', { class: 'tab-strip' },
      ...[
        ['message', t('nav.message')],
        ['ticker', t('nav.ticker')],
        ['prizes', t('nav.prizes')],
        ['banners', t('nav.banners')]
      ].map(([id, lbl]) => el('button', {
        type: 'button', 'aria-selected': String(promoSub === id),
        onClick: () => { promoSub = id; renderWorkspace(); }
      }, lbl))
    );
    const subBody = el('div', { class: 'stack' });
    host.append(subStrip, subBody);

    if (promoSub === 'message') {
      const m = promo.message;
      const titleIn = el('input', { type: 'text', maxLength: 120, value: m.title, onInput: () => { m.title = titleIn.value; renderPrev(); } });
      const bodyIn = el('textarea', { maxLength: 800, value: m.body, onInput: () => { m.body = bodyIn.value; renderPrev(); } });
      const btnLblIn = el('input', { type: 'text', maxLength: 40, value: m.btnLabel, onInput: () => { m.btnLabel = btnLblIn.value; renderPrev(); } });
      const btnUrlIn = el('input', { type: 'url', placeholder: 'https://...', value: m.btnUrl, onInput: () => { m.btnUrl = btnUrlIn.value; renderPrev(); } });
      const prev = el('div');
      const renderPrev = () => {
        clearNode(prev);
        const href = safeUrl(m.btnUrl);
        prev.appendChild(el('div', { class: 'card tonal stack-sm' },
          el('span', { class: 'badge upcoming' }, t('org.livePreview')),
          el('h3', {}, m.title || 'Announcement'),
          el('p', {}, m.body || 'Your announcement message appears here.'),
          href ? el('span', { class: 'btn filled sm', style: { width: 'fit-content' } }, m.btnLabel || 'Open') : null
        ));
      };
      renderPrev();
      subBody.appendChild(el('div', { class: 'grid-2' },
        el('div', { class: 'card stack-sm' },
          el('div', { class: 'field' }, el('label', {}, t('org.msgTitle')), titleIn),
          el('div', { class: 'field' }, el('label', {}, t('org.msgBody')), bodyIn),
          el('div', { class: 'field' }, el('label', {}, t('org.msgBtnLabel')), btnLblIn),
          el('div', { class: 'field' }, el('label', {}, t('org.msgBtnUrl')), btnUrlIn),
          el('button', { type: 'button', class: 'btn filled', onClick: () => { if (!isValidHttpsUrl(m.btnUrl)) { showSnackbar('Use https://'); return; } savePromoSub('message', { title: m.title.trim(), body: m.body.trim(), btnLabel: m.btnLabel.trim(), btnUrl: m.btnUrl.trim() }); } }, t('app.save'))
        ),
        prev
      ));
    } else if (promoSub === 'ticker') {
      const listWrap = el('div', { class: 'stack-sm' });
      const redraw = () => {
        clearNode(listWrap);
        promo.ticker.forEach((item, idx) => {
          const textIn = el('input', { type: 'text', maxLength: 240, value: item.text || '', onInput: () => { item.text = textIn.value; } });
          const enSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(item.enabled), onChange: () => { item.enabled = enSw.checked; } });
          listWrap.appendChild(el('div', { class: 'card stack-sm' },
            el('div', { class: 'row-between' }, el('strong', {}, `#${idx + 1}`), el('div', { class: 'row' }, enSw, el('button', { type: 'button', class: 'icon-btn', onClick: () => { promo.ticker.splice(idx, 1); redraw(); } }, '✕'))),
            textIn
          ));
        });
      };
      redraw();
      subBody.append(listWrap, el('div', { class: 'btn-row' },
        el('button', { type: 'button', class: 'btn tonal', onClick: () => { promo.ticker.push({ text: '', enabled: true }); redraw(); } }, t('org.addTicker')),
        el('button', { type: 'button', class: 'btn filled', onClick: () => savePromoSub('ticker', promo.ticker) }, t('app.save'))
      ));
    } else if (promoSub === 'prizes') {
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
      subBody.append(listWrap, el('div', { class: 'btn-row' },
        el('button', { type: 'button', class: 'btn tonal', onClick: () => { promo.prizes.push({ rank: '', prize: '', sponsor: '', imageUrl: '' }); redraw(); } }, t('org.addPrize')),
        el('button', { type: 'button', class: 'btn filled', onClick: () => { if (promo.prizes.some((p) => !isValidImageRef(p.imageUrl))) { showSnackbar('Use https://'); return; } savePromoSub('prizes', promo.prizes); } }, t('app.save'))
      ));
    } else {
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
      subBody.append(el('p', { class: 'muted' }, t('org.bannerGuide')), listWrap, el('div', { class: 'btn-row' },
        el('button', { type: 'button', class: 'btn tonal', onClick: () => { promo.banners.push({ headline: '', text: '', imageUrl: '', enabled: true }); redraw(); } }, t('org.addBanner')),
        el('button', { type: 'button', class: 'btn filled', onClick: () => { if (promo.banners.some((b) => !isValidImageRef(b.imageUrl))) { showSnackbar('Use https://'); return; } savePromoSub('banners', promo.banners); } }, t('app.save'))
      ));
    }
  }

  // ==================== 6. Share Tab ====================
  async function renderShareTab(host) {
    const base = `${window.location.origin}${window.location.pathname}`;
    const uniqueUrl = `${base}#/t/${encodeURIComponent(meta.slug || currentTid)}`;
    const shareObj = await dbGet(`private/${currentTid}/shareUrl`).catch(() => null);
    if (destroyed) return;
    const adminScoreUrl = safeUrl(shareObj?.url);

    const cards = [
      el('div', { class: 'card elevated stack' },
        el('h2', {}, 'Tournament Page Link'),
        el('p', { style: { wordBreak: 'break-all', fontSize: '0.92rem' } }, el('strong', {}, uniqueUrl)),
        el('div', { class: 'qr-box', style: { alignSelf: 'center' } }, createQrSvg(uniqueUrl, 180)),
        el('div', { class: 'btn-row' },
          el('button', { type: 'button', class: 'btn filled', onClick: async () => { const ok = await copyText(uniqueUrl); showSnackbar(ok ? t('app.copied') : uniqueUrl); } }, t('app.copy')),
          el('button', { type: 'button', class: 'btn tonal', onClick: async () => {
            if (navigator.share) { try { await navigator.share({ title: meta.name, url: uniqueUrl }); return; } catch { /* cancel */ } }
            const ok = await copyText(uniqueUrl); showSnackbar(ok ? t('app.copied') : uniqueUrl);
          } }, t('app.share'))
        )
      )
    ];

    if (adminScoreUrl) {
      cards.push(el('div', { class: 'card tonal stack' },
        el('h3', {}, t('scorer.shareTitle')),
        el('p', { style: { wordBreak: 'break-all' } }, adminScoreUrl),
        el('button', { type: 'button', class: 'btn filled sm', onClick: async () => { const ok = await copyText(adminScoreUrl); showSnackbar(ok ? t('app.copied') : adminScoreUrl); } }, t('app.copy'))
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
      { id: 'teams', label: `${t('org.tabTeams')} (${teams.length})` },
      { id: 'schedule', label: `${t('org.tabSchedule')} (${fixtures.length})` },
      { id: 'scorers', label: `${t('org.tabScorers')}${pendingScorerCount ? ` (${pendingScorerCount})` : ''}` },
      { id: 'promo', label: t('org.tabPromo') },
      { id: 'share', label: t('nav.shareLink') }
    ];

    // Single-row clean horizontal scrollable .tab-strip (ZERO wrapped pill ovals!)
    const strip = el('div', { class: 'tab-strip', role: 'tablist' }, ...tabs.map((tb) => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(tb.id === currentTab),
      onClick: () => { currentTab = tb.id; renderWorkspace(); }
    }, tb.label)));

    const body = el('div', { class: 'stack' });
    root.append(
      el('div', { class: 'row-between' },
        el('h1', {}, t('org.title')),
        el('a', { class: 'btn tonal sm', href: '#/create' }, m3Icon('plus'), t('home.createTournament'))
      ),
      el('div', { style: { maxWidth: '420px' } }, tSelect),
      strip,
      body
    );

    if (currentTab === 'details') renderDetailsTab(body);
    else if (currentTab === 'teams') renderTeamsTab(body);
    else if (currentTab === 'schedule') renderScheduleTab(body);
    else if (currentTab === 'scorers') renderScorersTab(body);
    else if (currentTab === 'promo') renderPromoTab(body);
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
        subtitle: 'Create a tournament to manage teams, pools, schedule, scorers, and announcements.',
        actionLabel: t('home.createTournament'),
        onAction: () => navigate('#/create')
      }));
      return;
    }
    const metas = await Promise.all(tids.map(async (id) => ({ id, meta: await dbGet(`pub/${id}/meta`) })));
    validTournaments = metas.filter((x) => x.meta);
    if (!validTournaments.length) {
      root.appendChild(emptyState({ title: t('org.noAssigned'), actionLabel: t('home.createTournament'), onAction: () => navigate('#/create') }));
      return;
    }
    currentTid = validTournaments.some((x) => x.id === activeTid) ? activeTid : validTournaments[0].id;
    purgeExpiredMedia(currentTid, { includePosters: false });
    await reloadCurrentTournament();
  })();

  return () => { destroyed = true; };
}
