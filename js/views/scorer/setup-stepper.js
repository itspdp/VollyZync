/**
 * Guided 4-step Match Setup Stepper (Section 6.3).
 * Picks teams from Teams registry (with recent chips & searchable select),
 * supports ANY positive regular & deciding set points (presets are shortcuts).
 */
import { el, clearNode } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbUpdate, dbTransaction, session } from '../../core/firebase.js';
import { DEFAULT_RULES, normalizeRules, createMatchState } from '../../engine/engine.js';
import { createSearchableTeamSelect, createNumberStepper, emptyState, showSnackbar, confirmDialog } from '../../core/ui.js';
import { navigate } from '../../core/router.js';

const RECENT_KEY = 'vz_recent_teams_v2';

export function mountSetupStepper(container, { tid, fixId = '' }) {
  clearNode(container);
  let destroyed = false;
  let step = 1;
  let meta = null;
  let teams = [];
  let courts = ['1'];

  const draft = {
    fixId,
    aId: '',
    bId: '',
    court: '1',
    rules: { ...DEFAULT_RULES },
    firstServe: 'A'
  };

  const root = el('section', { class: 'stack', style: { maxWidth: '740px', margin: '0 auto' } });
  container.appendChild(root);

  function getRecentIds() {
    try { return JSON.parse(localStorage.getItem(`${RECENT_KEY}_${tid}`) || '[]'); } catch { return []; }
  }
  function pushRecentIds(ids) {
    const prev = getRecentIds().filter((x) => !ids.includes(x));
    localStorage.setItem(`${RECENT_KEY}_${tid}`, JSON.stringify([...ids, ...prev].slice(0, 6)));
  }

  function render() {
    clearNode(root);
    const steps = [
      { n: 1, label: t('scorer.stepTeams') },
      { n: 2, label: t('scorer.stepCourt'), skip: courts.length <= 1 },
      { n: 3, label: t('scorer.stepRules') },
      { n: 4, label: t('scorer.stepServe') }
    ].filter((s) => !s.skip);

    const bar = el('div', { class: 'step-bar' },
      ...steps.map((s) => el('span', { class: `step-pill ${s.n === step ? 'active' : (s.n < step ? 'done' : '')}` }, s.label))
    );

    const card = el('div', { class: 'card elevated stack' });

    if (step === 1) {
      const recents = getRecentIds().map((id) => teams.find((x) => x.id === id)).filter(Boolean);
      if (recents.length) {
        card.appendChild(el('div', { class: 'stack-sm' },
          el('div', { class: 'label muted' }, t('scorer.recentTeams')),
          el('div', { class: 'row' }, ...recents.map((tm) => el('button', {
            type: 'button',
            class: 'chip tonal',
            onClick: () => {
              if (!draft.aId) draft.aId = tm.id;
              else if (!draft.bId && draft.aId !== tm.id) draft.bId = tm.id;
              else { draft.aId = tm.id; if (draft.bId === tm.id) draft.bId = ''; }
              render();
            }
          }, tm.name)))
        ));
      }

      const selA = createSearchableTeamSelect({ teams, value: draft.aId, excludeId: draft.bId, label: t('scorer.selectTeamA'), onChange: (v) => { draft.aId = v; render(); } });
      const selB = createSearchableTeamSelect({ teams, value: draft.bId, excludeId: draft.aId, label: t('scorer.selectTeamB'), onChange: (v) => { draft.bId = v; render(); } });

      card.append(
        el('div', { class: 'grid-2' }, selA.node, selB.node),
        el('div', { class: 'row-between' },
          el('a', { class: 'btn text', href: `#/scorer/${encodeURIComponent(tid)}` }, t('app.cancel')),
          el('button', {
            type: 'button',
            class: 'btn filled',
            disabled: !draft.aId || !draft.bId || draft.aId === draft.bId,
            onClick: () => { step = courts.length > 1 ? 2 : 3; render(); }
          }, t('app.next'), ' →')
        )
      );
    } else if (step === 2) {
      card.append(
        el('h2', {}, t('pub.court')),
        el('div', { class: 'row' }, ...courts.map((c) => el('button', {
          type: 'button',
          class: `chip ${draft.court === c ? 'selected' : 'outlined'}`,
          onClick: () => { draft.court = c; render(); }
        }, `${t('pub.court')} ${c}`))),
        el('div', { class: 'row-between' },
          el('button', { type: 'button', class: 'btn text', onClick: () => { step = 1; render(); } }, '← ', t('app.back')),
          el('button', { type: 'button', class: 'btn filled', onClick: () => { step = 3; render(); } }, t('app.next'), ' →')
        )
      );
    } else if (step === 3) {
      const setsSt = createNumberStepper({ label: t('scorer.totalSets'), value: draft.rules.totalSets, min: 1, max: 9, step: 2, onChange: (v) => { draft.rules.totalSets = v; } });
      const regSt = createNumberStepper({ label: t('scorer.regularPoints'), value: draft.rules.regularPoints, min: 1, max: 999, hint: 'Any positive number', onChange: (v) => { draft.rules.regularPoints = v; } });
      const regPresets = el('div', { class: 'row' }, ...[11, 15, 21, 25, 30].map((n) => el('button', { type: 'button', class: 'chip tonal', onClick: () => { draft.rules.regularPoints = n; regSt.setValue(n); } }, String(n))));

      const decSt = createNumberStepper({ label: t('scorer.decidingPoints'), value: draft.rules.decidingPoints, min: 1, max: 999, onChange: (v) => { draft.rules.decidingPoints = v; } });
      const decPresets = el('div', { class: 'row' }, ...[11, 15, 21, 25].map((n) => el('button', { type: 'button', class: 'chip tonal', onClick: () => { draft.rules.decidingPoints = n; decSt.setValue(n); } }, String(n))));

      const win2Switch = el('input', { type: 'checkbox', class: 'm3-switch', checked: draft.rules.winBy2, onChange: () => { draft.rules.winBy2 = win2Switch.checked; } });
      const capInput = el('input', { type: 'number', min: '1', max: '999', placeholder: 'None', value: draft.rules.hardCap ?? '', onChange: () => { draft.rules.hardCap = capInput.value ? parseInt(capInput.value, 10) : null; } });
      const toSt = createNumberStepper({ label: t('scorer.timeoutsPerSet'), value: draft.rules.timeoutsPerSet, min: 0, max: 5, onChange: (v) => { draft.rules.timeoutsPerSet = v; } });

      card.append(
        setsSt.node, regSt.node, regPresets, decSt.node, decPresets,
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, t('scorer.winBy2')), win2Switch),
        el('div', { class: 'field' }, el('label', {}, t('scorer.hardCap')), capInput),
        toSt.node,
        el('div', { class: 'row-between' },
          el('button', { type: 'button', class: 'btn text', onClick: () => { step = courts.length > 1 ? 2 : 1; render(); } }, '← ', t('app.back')),
          el('button', { type: 'button', class: 'btn filled', onClick: () => { step = 4; render(); } }, t('app.next'), ' →')
        )
      );
    } else if (step === 4) {
      const tA = teams.find((x) => x.id === draft.aId);
      const tB = teams.find((x) => x.id === draft.bId);
      const startBtn = el('button', { type: 'button', class: 'btn filled xl', onClick: () => startMatch(startBtn) }, t('scorer.startMatch'));

      card.append(
        el('h2', {}, t('scorer.firstServe')),
        el('div', { class: 'grid-2' },
          el('button', {
            type: 'button', class: 'card interactive',
            style: { borderWidth: '3px', borderColor: draft.firstServe === 'A' ? 'var(--md-primary)' : 'var(--md-outline-variant)' },
            onClick: () => { draft.firstServe = 'A'; render(); }
          }, el('h3', {}, tA?.name || 'Team A'), el('span', { class: 'badge upcoming' }, draft.firstServe === 'A' ? 'Serves First' : 'Receives')),
          el('button', {
            type: 'button', class: 'card interactive',
            style: { borderWidth: '3px', borderColor: draft.firstServe === 'B' ? 'var(--md-primary)' : 'var(--md-outline-variant)' },
            onClick: () => { draft.firstServe = 'B'; render(); }
          }, el('h3', {}, tB?.name || 'Team B'), el('span', { class: 'badge upcoming' }, draft.firstServe === 'B' ? 'Serves First' : 'Receives'))
        ),
        el('div', { class: 'row-between' },
          el('button', { type: 'button', class: 'btn text', onClick: () => { step = 3; render(); } }, '← ', t('app.back')),
          startBtn
        )
      );
    }

    root.append(el('h1', {}, `${t('scorer.setupTitle')} — ${meta?.name || ''}`), bar, card);
  }

  async function startMatch(btn) {
    btn.disabled = true;
    try {
      const tA = teams.find((x) => x.id === draft.aId);
      const tB = teams.find((x) => x.id === draft.bId);
      const rules = normalizeRules(draft.rules);
      const holderName = session.profile?.displayName || session.user?.displayName || 'Scorer';
      const now = Date.now();

      const leasePath = `private/${tid}/leases/${draft.court}`;
      const [existingLease, existingLive] = await Promise.all([
        dbGet(leasePath).catch(() => null),
        dbGet(`pub/${tid}/live/${draft.court}`).catch(() => null)
      ]);
      const heldByOther = existingLease && Number(existingLease.expiresAt || 0) > now && existingLease.deviceId !== session.deviceId;
      const courtActive = existingLive && existingLive.st && existingLive.st !== 'idle';
      if (heldByOther || courtActive) {
        const who = existingLease?.holderName || 'Another scorer';
        const ok = await confirmDialog({
          title: `Court ${draft.court} already has an active match`,
          message: heldByOther
            ? `${who} is currently scoring on Court ${draft.court}. Starting a new match will take over and replace it.`
            : `Court ${draft.court} still has an unfinished live match (${existingLive.aName} vs ${existingLive.bName}). Replace it?`,
          confirmLabel: 'Take Over & Start',
          cancelLabel: t('app.cancel'),
          danger: true
        });
        if (!ok) { btn.disabled = false; return; }
      }
      await dbTransaction(leasePath, () => ({
        holder: session.user.uid,
        holderName: holderName.slice(0, 40),
        deviceId: session.deviceId,
        deviceLabel: (navigator.platform || 'Device').slice(0, 40),
        expiresAt: now + 30000
      }));

      const prevLive = await dbGet(`pub/${tid}/live/${draft.court}`);
      const nextColdVer = Number(prevLive?.coldVer || 0) + 1;
      const matchState = createMatchState({
        aId: tA.id, bId: tB.id,
        aName: tA.name, bName: tB.name,
        aShort: tA.short || tA.name.slice(0, 3).toUpperCase(),
        bShort: tB.short || tB.name.slice(0, 3).toUpperCase(),
        aCol: tA.color || '#1B6B52', bCol: tB.color || '#1D4ED8',
        aLogo: tA.logoUrl || '', bLogo: tB.logoUrl || '',
        firstServe: draft.firstServe,
        fixId: draft.fixId,
        court: draft.court,
        rules
      });
      matchState.coldVer = nextColdVer;

      const updates = { [`pub/${tid}/live/${draft.court}`]: matchState };
      if (draft.fixId) {
        updates[`pub/${tid}/fixtures/${draft.fixId}/status`] = 'live';
        updates[`pub/${tid}/fixtures/${draft.fixId}/court`] = draft.court;
      }
      await dbUpdate(updates);
      localStorage.removeItem(`vz_undo_v2_${tid}_${draft.court}`);
      pushRecentIds([tA.id, tB.id]);
      navigate(`#/scorer/${encodeURIComponent(tid)}/court/${encodeURIComponent(draft.court)}`);
    } catch (err) {
      btn.disabled = false;
      showSnackbar(err?.message || 'Failed to start match.');
    }
  }

  (async () => {
    const [m, tRaw, fRaw] = await Promise.all([
      dbGet(`pub/${tid}/meta`),
      dbGet(`pub/${tid}/teams`),
      fixId ? dbGet(`pub/${tid}/fixtures/${fixId}`) : Promise.resolve(null)
    ]);
    if (destroyed) return;
    meta = m || {};
    courts = Array.isArray(meta.courts) && meta.courts.length ? meta.courts.map(String) : ['1'];
    draft.court = courts[0];
    if (meta.defaultRules) draft.rules = normalizeRules(meta.defaultRules);
    teams = tRaw ? Object.entries(tRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];

    if (!teams.length) {
      root.appendChild(emptyState({
        title: 'No teams in this tournament yet',
        subtitle: 'Ask the admin to add teams in the Teams Registry before starting a match.',
        actionLabel: t('app.back'),
        onAction: () => navigate(`#/scorer/${encodeURIComponent(tid)}`)
      }));
      return;
    }

    if (fRaw) {
      draft.aId = fRaw.aId || '';
      draft.bId = fRaw.bId || '';
      if (fRaw.court && courts.includes(String(fRaw.court))) draft.court = String(fRaw.court);
      if (draft.aId && draft.bId) step = 3;
    }
    render();
  })();

  return () => { destroyed = true; };
}
