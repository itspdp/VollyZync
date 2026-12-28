/**
 * VollyZync v2.3 — Scorer Scoring Deck (Match-Day Hardened)
 *
 * Guarantees & Real-World Features:
 * - Strict transaction-based Court Lease (/private/{tid}/leases/{courtId}); Cancel truly cancels.
 * - Offline Reconnect Lease Recovery: if signal drops >30s, renews expired lease BEFORE flushing queued score.
 * - Wake Lock auto-re-acquires on `visibilitychange` when returning from calls/WhatsApp.
 * - 250ms rapid-tap debounce on `+1 POINT` pads to prevent sweaty/sunlit accidental double-taps.
 * - Targeted 1s countdown patcher with clean auto-clear when timeout/pause hits 0s.
 * - Discard / Clear Accidental Match (confirmation-guarded; resets fixture live -> scheduled).
 * - One-Tap WhatsApp Live Score Share button + Laptop/Tablet Keyboard Shortcuts (A/←, B/→, Z, S, P).
 * - Accidental Back / Tab Close guard while a match is live.
 */
import {
  el, clearNode, randomId, formatTimeRemaining, getContrastColor,
  patchText, buildScoreShareUrl
} from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import {
  session, dbWatch, dbSet, dbUpdate, dbTransaction, dbGet,
  watchConnection, queueOfflineWrite, flushOfflineQueue,
  getOfflineQueueForPath, clearOfflineQueueForPath
} from '../../core/firebase.js';
import {
  deriveMatch, addPoint, confirmSetWin, undoConfirmedSet,
  setManualScore, updateMatchRules, callTimeout, buildResultRecord
} from '../../engine/engine.js';
import {
  openSheet, confirmDialog, showSnackbar, createNumberStepper,
  haptic, playBeep, emptyState
} from '../../core/ui.js';
import { navigate } from '../../core/router.js';

export function mountScorerDeck(container, { tid, court = '1', onToggleOutdoor = null }) {
  clearNode(container);
  let destroyed = false;
  let matchState = null;
  let tourneyMeta = null;
  let lease = null;
  let wasHolder = false;
  let isConnected = navigator.onLine;
  let flipped = false;
  let soundOn = localStorage.getItem('vz_sound_v2') === '1';
  let wakeLock = null;
  let lastPointTapAt = 0;

  const UNDO_KEY = `vz_undo_v2_${tid}_${court}`;
  const livePath = `pub/${tid}/live/${court}`;
  const leasePath = `private/${tid}/leases/${court}`;

  let undoStack = [];
  try { undoStack = JSON.parse(localStorage.getItem(UNDO_KEY) || '[]'); } catch { undoStack = []; }

  dbGet(`pub/${tid}/meta`).then((m) => { if (!destroyed) tourneyMeta = m; }).catch(() => {});

  function saveUndoStack() {
    try { localStorage.setItem(UNDO_KEY, JSON.stringify(undoStack.slice(-30))); } catch { /* ignore */ }
  }
  function pushUndo(snapshot) {
    if (!snapshot) return;
    undoStack.push(JSON.parse(JSON.stringify(snapshot)));
    if (undoStack.length > 30) undoStack = undoStack.slice(-30);
    saveUndoStack();
  }

  function isLeaseHolder() {
    if (!lease || !session.user) return false;
    const isMyDevice = lease.holder === session.user.uid && lease.deviceId === session.deviceId;
    if (!isMyDevice) return false;
    // Allow uninterrupted local scoring while offline even if >30s passes; lease renews automatically on reconnect
    if (!isConnected && wasHolder) return true;
    return Number(lease.expiresAt || 0) > Date.now();
  }

  // Wake Lock with automatic re-acquire whenever scorer returns from WhatsApp / phone call!
  async function requestWakeLock() {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
    } catch { /* ignore */ }
  }
  requestWakeLock();
  const onVisibility = () => {
    if (!destroyed && document.visibilityState === 'visible') requestWakeLock();
  };
  document.addEventListener('visibilitychange', onVisibility);

  // Accidental tab close / Back button guard while match is actively live
  const onBeforeUnload = (e) => {
    if (isLeaseHolder() && matchState && matchState.st !== 'idle') {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', onBeforeUnload);

  window.__vzBeforeLeave = async () => {
    if (!isLeaseHolder() || !matchState || matchState.st === 'idle') return true;
    return confirmDialog({
      title: t('scorer.leaveConfirmTitle'),
      message: t('scorer.leaveConfirmBody'),
      confirmLabel: t('scorer.leaveConfirmBtn'),
      cancelLabel: t('app.cancel'),
      danger: false
    });
  };

  async function writeLive(nextState) {
    if (!isLeaseHolder() && !session.isAdmin) return false;
    matchState = nextState;
    render();
    // Persist synchronously to offline queue FIRST so a browser refresh mid-outage NEVER loses points
    queueOfflineWrite(livePath, nextState);
    if (!isConnected) return false;
    try {
      await dbSet(livePath, nextState);
      clearOfflineQueueForPath(livePath);
      return true;
    } catch {
      return false;
    }
  }

  async function acquireLeaseTransaction() {
    const holderName = (session.profile?.displayName || session.user?.displayName || 'Scorer').slice(0, 40);
    const label = (navigator.platform || 'Phone').slice(0, 40);
    await dbTransaction(leasePath, () => ({
      holder: session.user.uid,
      holderName,
      deviceId: session.deviceId,
      deviceLabel: label,
      expiresAt: Date.now() + 30000
    }));
  }

  const heartbeatTimer = setInterval(() => {
    if (destroyed) return;
    if (isLeaseHolder()) {
      dbUpdate({ [`${leasePath}/expiresAt`]: Date.now() + 30000 }).catch(() => {});
    }
  }, 10000);

  // 1-second timer patcher — clears cleanly when timeout or pause hits 0s!
  const uiTick = setInterval(() => {
    if (destroyed || !matchState) return;
    const now = Date.now();
    if (matchState.toTimer?.untilTs) {
      const btn = container.querySelector(`[data-bind="to-${matchState.toTimer.team}"]`);
      if (matchState.toTimer.untilTs > now) {
        patchText(container, `[data-bind="to-${matchState.toTimer.team}"]`, formatTimeRemaining(matchState.toTimer.untilTs));
      } else if (btn && /^\d+(:\d{2}|s)$/.test(btn.textContent.trim())) {
        render();
        return;
      }
    }
    if (matchState.pause?.untilTs) {
      const pEl = container.querySelector('[data-bind="pause-status"]');
      if (matchState.pause.untilTs > now) {
        patchText(container, '[data-bind="pause-status"]', `${matchState.pause.reason || t('pub.paused')} (${formatTimeRemaining(matchState.pause.untilTs)})`);
      } else if (pEl && pEl.textContent.includes('(')) {
        render();
      }
    }
  }, 1000);

  // Offline Reconnect + Lease Renewal BEFORE flushing queued scores (prevents PERMISSION_DENIED after >30s offline!)
  const unsubConn = watchConnection(async (ok) => {
    isConnected = ok;
    if (ok) {
      const pendingLive = getOfflineQueueForPath(livePath);
      if (pendingLive && session.user) {
        try {
          const curLease = await dbGet(leasePath);
          const canReclaim = !curLease || Number(curLease.expiresAt || 0) <= Date.now() || curLease.deviceId === session.deviceId;
          if (canReclaim) {
            await acquireLeaseTransaction();
            await dbSet(livePath, pendingLive.value);
            clearOfflineQueueForPath(livePath);
            showSnackbar('Offline scores synced!');
          } else {
            // Someone else took over while we were offline — discard stale offline write safely
            clearOfflineQueueForPath(livePath);
            showSnackbar(t('scorer.displaced', { name: curLease.holderName || 'Another scorer' }), { duration: 6000 });
          }
        } catch { /* will retry */ }
      }
      flushOfflineQueue();
    }
    render();
  });

  const unsubLease = dbWatch(leasePath, async (val) => {
    if (destroyed) return;
    const prevWasHolder = wasHolder;
    lease = val;
    const expired = !val || Number(val.expiresAt || 0) <= Date.now();

    if (expired && session.user && !prevWasHolder) {
      try { await acquireLeaseTransaction(); } catch { /* view-only */ }
      return;
    }

    const nowHolder = isLeaseHolder();
    if (prevWasHolder && !nowHolder && val && val.deviceId !== session.deviceId) {
      showSnackbar(t('scorer.displaced', { name: val.holderName || 'Another scorer' }), { duration: 6000 });
    }
    wasHolder = nowHolder;
    render();
  });

  const unsubLive = dbWatch(livePath, (val) => {
    if (destroyed) return;
    // If we have an unsynced local offline score for this court while offline, keep showing our local state
    const pendingLive = !isConnected ? getOfflineQueueForPath(livePath) : null;
    if (pendingLive && pendingLive.value && Number(pendingLive.value.ts || 0) >= Number(val?.ts || 0)) {
      matchState = pendingLive.value;
    } else {
      matchState = val;
    }
    render();
  });

  async function handleTakeoverRequest() {
    const holderName = lease?.holderName || 'Another scorer';
    const confirmed = await confirmDialog({
      title: t('scorer.takeoverTitle'),
      message: t('scorer.takeoverBody', { name: holderName }),
      confirmLabel: t('scorer.takeoverConfirm'),
      cancelLabel: t('app.cancel'),
      danger: false
    });
    if (!confirmed) return;
    try {
      await acquireLeaseTransaction();
      showSnackbar('You now control scoring on this court.');
    } catch (err) {
      showSnackbar(err?.message || 'Takeover failed.');
    }
  }

  function handleAddPoint(side) {
    if (!isLeaseHolder() || !matchState) return;
    // 250ms debounce prevents accidental double-taps on sweaty/sunlit touchscreens
    const now = Date.now();
    if (now - lastPointTapAt < 250) return;
    lastPointTapAt = now;

    haptic(22);
    if (soundOn) playBeep(side === 'A' ? 680 : 540, 0.07);
    pushUndo(matchState);
    writeLive(addPoint(matchState, side));
    const teamLabel = side === 'A' ? matchState.aName : matchState.bName;
    showSnackbar(t('scorer.pointAdded', { team: teamLabel }), { actionLabel: t('app.undo'), onAction: handleUndo });
  }

  function handleUndo() {
    if (!isLeaseHolder() || !matchState) return;
    haptic(15);
    if (undoStack.length > 0) {
      const prev = undoStack.pop();
      saveUndoStack();
      writeLive({ ...prev, ts: Date.now() });
      return;
    }
    if (Array.isArray(matchState.hist) && matchState.hist.length > 0) {
      writeLive(undoConfirmedSet(matchState));
    }
  }

  function openPauseSheet() {
    if (!isLeaseHolder() || !matchState) return;
    let reason = 'Set Break';
    let minutes = 3;
    const customInput = el('input', { type: 'text', placeholder: 'Custom pause reason...' });
    const minsSt = createNumberStepper({ label: 'Countdown (minutes, 0 = none)', value: minutes, min: 0, max: 60, onChange: (v) => { minutes = v; } });
    const reasons = ['Set Break', 'Court Wet / Rain', 'Medical Timeout', 'Technical Break'];
    const chipRow = el('div', { class: 'row' });
    const renderChips = () => {
      clearNode(chipRow);
      for (const r of reasons) {
        chipRow.appendChild(el('button', {
          type: 'button',
          class: `chip ${reason === r ? 'selected' : 'outlined'}`,
          onClick: () => { reason = r; customInput.value = ''; renderChips(); }
        }, r));
      }
    };
    renderChips();

    openSheet({
      title: t('scorer.pause'),
      body: el('div', { class: 'stack' }, chipRow, customInput, minsSt.node),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('scorer.pause'),
          variant: 'filled',
          onClick: (d) => {
            const finalReason = customInput.value.trim() || reason;
            pushUndo(matchState);
            writeLive({
              ...matchState,
              st: 'paused',
              pause: { reason: finalReason, untilTs: minutes > 0 ? Date.now() + minutes * 60000 : 0 },
              ts: Date.now()
            });
            d.close();
          }
        }
      ]
    });
  }

  function openRulesSheet() {
    if (!isLeaseHolder() || !matchState) return;
    const r = { ...matchState.rules };
    const s1 = createNumberStepper({ label: t('scorer.totalSets'), value: r.totalSets, min: 1, max: 9, step: 2, onChange: (v) => { r.totalSets = v; } });
    const s2 = createNumberStepper({ label: t('scorer.regularPoints'), value: r.regularPoints, min: 1, max: 999, onChange: (v) => { r.regularPoints = v; } });
    const s3 = createNumberStepper({ label: t('scorer.decidingPoints'), value: r.decidingPoints, min: 1, max: 999, onChange: (v) => { r.decidingPoints = v; } });
    const s4 = createNumberStepper({ label: t('scorer.timeoutsPerSet'), value: r.timeoutsPerSet, min: 0, max: 5, onChange: (v) => { r.timeoutsPerSet = v; } });
    const win2 = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(r.winBy2), onChange: () => { r.winBy2 = win2.checked; } });
    const cap = el('input', { type: 'number', min: '1', max: '999', placeholder: 'None', value: r.hardCap ?? '', onChange: () => { r.hardCap = cap.value ? parseInt(cap.value, 10) : null; } });

    openSheet({
      title: t('scorer.rules'),
      body: el('div', { class: 'stack' },
        s1.node, s2.node, s3.node,
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, t('scorer.winBy2')), win2),
        el('div', { class: 'field' }, el('label', {}, t('scorer.hardCap')), cap),
        s4.node
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'), variant: 'filled',
          onClick: (d) => { pushUndo(matchState); writeLive(updateMatchRules(matchState, r)); showSnackbar(t('app.saved')); d.close(); }
        }
      ]
    });
  }

  function openMatchNoteSheet() {
    if (!isLeaseHolder() || !matchState) return;
    const noteIn = el('input', {
      type: 'text', maxLength: 140, value: matchState.matchNote || '',
      placeholder: 'e.g. Next match in 5 mins · Rain break · Final set!'
    });
    const quickChips = el('div', { class: 'row' }, ...[
      'Players warming up', 'Quick water break', 'Deciding set!', 'Next match coming up soon'
    ].map((msg) => el('button', { type: 'button', class: 'chip tonal', onClick: () => { noteIn.value = msg; } }, msg)));

    openSheet({
      title: t('scorer.matchNoteTitle'),
      body: el('div', { class: 'stack-sm' }, el('p', { class: 'muted' }, t('scorer.matchNoteHint')), quickChips, el('div', { class: 'field' }, noteIn)),
      actions: [
        { label: 'Clear Note', variant: 'text', onClick: (d) => { writeLive({ ...matchState, matchNote: '', ts: Date.now() }); showSnackbar('Match note cleared.'); d.close(); } },
        { label: t('app.save'), variant: 'filled', onClick: (d) => { writeLive({ ...matchState, matchNote: noteIn.value.trim().slice(0, 140), ts: Date.now() }); showSnackbar('Live scoreboard note updated!'); d.close(); } }
      ]
    });
  }

  function openManualScoreSheet() {
    if (!isLeaseHolder() || !matchState) return;
    let a = matchState.aPts, b = matchState.bPts;
    const stA = createNumberStepper({ label: matchState.aName, value: a, min: 0, max: 999, onChange: (v) => { a = v; } });
    const stB = createNumberStepper({ label: matchState.bName, value: b, min: 0, max: 999, onChange: (v) => { b = v; } });

    openSheet({
      title: t('scorer.manualScore'),
      body: el('div', { class: 'stack' }, stA.node, stB.node),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        { label: t('app.save'), variant: 'filled', onClick: (d) => { pushUndo(matchState); writeLive(setManualScore(matchState, a, b)); d.close(); } }
      ]
    });
  }

  async function handleDiscardMatch() {
    if (!isLeaseHolder() || !matchState) return;
    const ok = await confirmDialog({
      title: t('scorer.discardTitle'),
      message: t('scorer.discardBody'),
      confirmLabel: t('scorer.discardMatch'),
      cancelLabel: t('app.cancel'),
      danger: true
    });
    if (!ok) return;
    try {
      const nextColdVer = Number(matchState.coldVer || 1) + 1;
      const updates = {
        [`pub/${tid}/live/${court}`]: { st: 'idle', coldVer: nextColdVer, ts: Date.now() },
        [leasePath]: null
      };
      if (matchState.fixId) updates[`pub/${tid}/fixtures/${matchState.fixId}/status`] = 'scheduled';
      await dbUpdate(updates);
      localStorage.removeItem(UNDO_KEY);
      clearOfflineQueueForPath(livePath);
      window.__vzBeforeLeave = null;
      showSnackbar('Match discarded and court cleared.');
      navigate(`#/scorer/${encodeURIComponent(tid)}`);
    } catch (err) {
      showSnackbar(err?.message || 'Could not discard match.');
    }
  }

  async function handleFinishMatch() {
    if (!isLeaseHolder() || !matchState) return;
    const ok = await confirmDialog({
      title: t('scorer.finishMatch'),
      message: t('scorer.finishConfirm'),
      confirmLabel: t('scorer.finishMatch'),
      cancelLabel: t('app.cancel'),
      danger: false
    });
    if (!ok) return;

    try {
      let fixMeta = {};
      if (matchState.fixId) fixMeta = (await dbGet(`pub/${tid}/fixtures/${matchState.fixId}`)) || {};
      let resolvedGroupId = fixMeta.groupId || '';
      if (!matchState.fixId && !resolvedGroupId) {
        const [tmA, tmB] = await Promise.all([
          dbGet(`pub/${tid}/teams/${matchState.aId}`).catch(() => null),
          dbGet(`pub/${tid}/teams/${matchState.bId}`).catch(() => null)
        ]);
        if (tmA?.groupId && tmA.groupId === tmB?.groupId) resolvedGroupId = tmA.groupId;
      }
      const resId = randomId('res');
      const resultRec = buildResultRecord(matchState, {
        groupId: resolvedGroupId, round: fixMeta.round || '', label: fixMeta.label || ''
      });
      if (matchState.fixId && !fixMeta.groupId && tourneyMeta?.useGroups) {
        resultRec.isKnockout = true;
      }
      const nextColdVer = Number(matchState.coldVer || 1) + 1;
      const updates = {
        [`pub/${tid}/results/${resId}`]: resultRec,
        [`pub/${tid}/live/${court}`]: { st: 'idle', coldVer: nextColdVer, ts: Date.now() },
        [leasePath]: null
      };
      if (matchState.fixId) {
        updates[`pub/${tid}/fixtures/${matchState.fixId}/status`] = 'done';
        updates[`pub/${tid}/fixtures/${matchState.fixId}/resultId`] = resId;
      }
      await dbUpdate(updates);
      localStorage.removeItem(UNDO_KEY);
      clearOfflineQueueForPath(livePath);
      window.__vzBeforeLeave = null;
      showSnackbar('Match finished and saved to standings!');
      navigate(`#/scorer/${encodeURIComponent(tid)}`);
    } catch (err) {
      showSnackbar(err?.message || 'Failed to save result.');
    }
  }

  // Laptop / Tablet Scorer Desk Keyboard Shortcuts (disabled inside inputs & open modals)
  const onKeyDown = (e) => {
    if (destroyed || !isLeaseHolder() || !matchState || matchState.st === 'idle') return;
    const tag = (e.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.getElementById('app-dialog')?.open || document.getElementById('app-sheet')?.open) return;

    const k = e.key.toLowerCase();
    const leftSide = flipped ? 'B' : 'A';
    const rightSide = flipped ? 'A' : 'B';
    if (k === 'a' || e.key === 'ArrowLeft') { e.preventDefault(); handleAddPoint(leftSide); }
    else if (k === 'b' || e.key === 'ArrowRight') { e.preventDefault(); handleAddPoint(rightSide); }
    else if (k === 'z') { e.preventDefault(); handleUndo(); }
    else if (k === 's') { e.preventDefault(); pushUndo(matchState); writeLive({ ...matchState, srv: matchState.srv === 'A' ? 'B' : 'A', ts: Date.now() }); }
    else if (k === 'p') { e.preventDefault(); openPauseSheet(); }
  };
  document.addEventListener('keydown', onKeyDown);

  function render() {
    clearNode(container);
    if (!matchState || matchState.st === 'idle') {
      container.appendChild(emptyState({
        title: t('pub.noLiveMatch'),
        actionLabel: t('scorer.startNew'),
        onAction: () => navigate(`#/scorer/${encodeURIComponent(tid)}/setup`)
      }));
      return;
    }

    const holder = isLeaseHolder();
    const d = deriveMatch(matchState);
    const shell = el('div', { class: 'deck-shell' });

    if (!holder) {
      shell.appendChild(el('div', { class: 'status-banner warning', style: { borderRadius: 'var(--radius-lg)' } },
        el('span', {}, t('scorer.viewOnlyBanner', { name: lease?.holderName || 'Another scorer' })),
        el('button', { type: 'button', class: 'btn filled sm', onClick: handleTakeoverRequest }, t('scorer.requestTakeover'))
      ));
    }

    const slug = tourneyMeta?.slug || '';
    const matchKey = matchState.fixId || `court-${court}`;
    const matchUrl = slug
      ? `${window.location.origin}${window.location.pathname}#/t/${encodeURIComponent(slug)}/match/${encodeURIComponent(matchKey)}`
      : '';
    const waHref = buildScoreShareUrl({
      tournamentName: tourneyMeta?.name || 'VollyZync',
      aName: matchState.aName, bName: matchState.bName, aPts: matchState.aPts, bPts: matchState.bPts,
      setsA: d.setsA, setsB: d.setsB, setNo: d.currentSet, hist: matchState.hist || [],
      statusLabel: d.matchWinner ? 'FINAL' : 'LIVE', matchUrl
    });

    shell.appendChild(el('div', { class: 'deck-topbar' },
      el('div', { class: 'row' },
        el('span', { class: `badge ${isConnected ? 'success' : 'error'}` }, isConnected ? 'Online' : 'Offline Queue'),
        el('span', { class: 'badge upcoming' }, `${t('pub.court')} ${court} · ${t('pub.set')} ${d.currentSet}/${d.rules.totalSets} (${d.targetPoints})`),
        d.matchPoint ? el('span', { class: 'badge live' }, t('pub.matchPoint')) : null,
        !d.matchPoint && d.setPoint ? el('span', { class: 'badge warning' }, t('pub.setPoint')) : null,
        d.isDeuce ? el('span', { class: 'badge warning' }, t('pub.deuce')) : null
      ),
      el('div', { class: 'row' },
        el('a', { class: 'btn whatsapp sm', href: waHref, target: '_blank', rel: 'noopener noreferrer', style: { minHeight: '38px', padding: '4px 12px' } }, '💬 ', t('app.shareWa')),
        el('button', { type: 'button', class: 'chip outlined', onClick: () => onToggleOutdoor?.() }, t('auth.themeOutdoor')),
        el('button', {
          type: 'button', class: 'chip outlined', 'aria-pressed': String(soundOn),
          onClick: () => { soundOn = !soundOn; localStorage.setItem('vz_sound_v2', soundOn ? '1' : '0'); render(); }
        }, soundOn ? 'Sound ON' : 'Muted')
      )
    ));

    if (d.courtSwitchNow && holder) {
      shell.appendChild(el('div', { class: 'status-banner info', style: { borderRadius: 'var(--radius-lg)' } },
        el('span', {}, `${t('pub.courtSwitch')} (${d.switchPoint} pts)`),
        el('button', {
          type: 'button', class: 'btn filled sm',
          onClick: () => { flipped = !flipped; writeLive({ ...matchState, courtSwitchAck: true, ts: Date.now() }); }
        }, 'Flip & Continue')
      ));
    }

    if (d.matchWinner) {
      const winnerName = d.matchWinner === 'A' ? matchState.aName : matchState.bName;
      shell.appendChild(el('div', { class: 'celebrate-banner' },
        el('div', { class: 'celebrate-kicker' }, t('pub.matchWon')),
        el('div', { class: 'celebrate-team' }, winnerName),
        el('div', { class: 'celebrate-score' }, `${d.setsA} – ${d.setsB}`),
        el('div', { class: 'btn-row', style: { justifyContent: 'center', marginTop: '8px' } },
          el('button', { type: 'button', class: 'btn xl', style: { background: '#ffffff', color: '#0a2e1d' }, disabled: !holder, onClick: handleFinishMatch }, t('scorer.finishMatch')),
          el('button', { type: 'button', class: 'btn outlined lg', style: { color: '#ffffff', borderColor: '#ffffff' }, disabled: !holder, onClick: handleUndo }, t('scorer.undoLastPoint'))
        )
      ));
    } else if (d.setWinner) {
      const winName = d.setWinner === 'A' ? matchState.aName : matchState.bName;
      const isMatchClinch = Boolean(d.pendingMatchWinner);
      shell.appendChild(el('div', { class: 'celebrate-banner' },
        el('div', { class: 'celebrate-kicker' }, t('pub.setWon', { n: d.currentSet })),
        el('div', { class: 'celebrate-team' }, winName),
        el('div', { class: 'celebrate-score' }, `${matchState.aPts} – ${matchState.bPts}`),
        el('div', { class: 'btn-row', style: { justifyContent: 'center', marginTop: '8px' } },
          el('button', {
            type: 'button', class: 'btn xl', style: { background: '#ffffff', color: '#0a2e1d' }, disabled: !holder,
            onClick: () => { haptic(35); if (soundOn) playBeep(880, 0.14); pushUndo(matchState); writeLive(confirmSetWin(matchState)); }
          }, isMatchClinch ? t('pub.matchWon') : t('scorer.startNextSet', { n: d.currentSet + 1 })),
          el('button', { type: 'button', class: 'btn outlined lg', style: { color: '#ffffff', borderColor: '#ffffff' }, disabled: !holder, onClick: handleUndo }, t('scorer.undoLastPoint'))
        )
      ));
    }

    if (matchState.st === 'paused') {
      const rem = matchState.pause?.untilTs > Date.now() ? ` (${formatTimeRemaining(matchState.pause.untilTs)})` : '';
      shell.appendChild(el('div', { class: 'status-banner error', style: { borderRadius: 'var(--radius-lg)' } },
        el('span', { 'data-bind': 'pause-status' }, `${matchState.pause?.reason || t('pub.paused')}${rem}`),
        holder ? el('button', {
          type: 'button', class: 'btn filled sm',
          onClick: () => writeLive({ ...matchState, st: 'live', pause: null, ts: Date.now() })
        }, t('scorer.resume')) : null
      ));
    }

    const sides = flipped ? ['B', 'A'] : ['A', 'B'];
    const arena = el('div', { class: 'deck-arena' });
    for (const side of sides) {
      const isA = side === 'A';
      const name = isA ? matchState.aName : matchState.bName;
      const col = isA ? (matchState.aCol || '#1B6B52') : (matchState.bCol || '#1D4ED8');
      const onCol = getContrastColor(col);
      const pts = isA ? matchState.aPts : matchState.bPts;
      const sets = isA ? d.setsA : d.setsB;
      const toUsed = isA ? (matchState.aTo || 0) : (matchState.bTo || 0);
      const serving = matchState.srv === side;
      const toRem = matchState.toTimer?.team === side && matchState.toTimer.untilTs > Date.now()
        ? formatTimeRemaining(matchState.toTimer.untilTs) : '';

      const tapZone = el('button', {
        type: 'button', class: 'score-tap-zone',
        disabled: !holder || Boolean(d.setWinner) || Boolean(d.matchWinner),
        'aria-label': `Add point to ${name}, currently ${pts}`,
        onClick: () => handleAddPoint(side)
      },
        el('span', { class: 'deck-digits' }, String(pts)),
        el('span', { class: 'label muted' }, '+1 POINT')
      );

      const toBtn = el('button', {
        type: 'button', class: 'btn tonal sm', 'data-bind': `to-${side}`,
        disabled: !holder || toUsed >= d.rules.timeoutsPerSet,
        onClick: () => { pushUndo(matchState); writeLive(callTimeout(matchState, side)); }
      }, toRem ? toRem : `${t('pub.timeout')} (${d.rules.timeoutsPerSet - toUsed})`);

      arena.appendChild(el('div', { class: 'score-pad', style: { '--team-col': col } },
        el('div', { class: 'row-between', style: { width: '100%' } },
          el('span', { class: 'team-chip-accent', style: { background: col, color: onCol } }, name),
          el('span', { class: 'badge completed' }, `${t('pub.sets')}: ${sets}`)
        ),
        serving ? el('span', { class: 'serve-badge' }, t('pub.serving')) : el('span', { style: { minHeight: '28px' } }),
        tapZone,
        el('div', { class: 'row', style: { width: '100%', justifyContent: 'center' } }, toBtn)
      ));
    }
    shell.appendChild(arena);

    shell.appendChild(el('div', { class: 'btn-row', style: { justifyContent: 'center' } },
      el('button', { type: 'button', class: 'btn tonal', disabled: !holder || (!undoStack.length && !(matchState.hist || []).length), onClick: handleUndo }, t('app.undo')),
      el('button', { type: 'button', class: 'btn outlined', disabled: !holder, onClick: () => { pushUndo(matchState); writeLive({ ...matchState, srv: matchState.srv === 'A' ? 'B' : 'A', ts: Date.now() }); } }, t('scorer.switchServe')),
      el('button', { type: 'button', class: 'btn outlined', onClick: () => { flipped = !flipped; render(); } }, t('scorer.flipSides')),
      el('button', { type: 'button', class: 'btn outlined', disabled: !holder, onClick: openPauseSheet }, t('scorer.pause')),
      el('button', { type: 'button', class: 'btn outlined', disabled: !holder, onClick: openRulesSheet }, t('scorer.rules')),
      el('button', { type: 'button', class: 'btn outlined', disabled: !holder, onClick: openMatchNoteSheet }, t('scorer.matchNoteBtn')),
      el('button', { type: 'button', class: 'btn outlined', disabled: !holder, onClick: openManualScoreSheet }, t('scorer.manualScore')),
      el('button', { type: 'button', class: 'btn danger-tonal', disabled: !holder, onClick: handleDiscardMatch }, t('scorer.discardMatch'))
    ));

    if (Array.isArray(matchState.hist) && matchState.hist.length) {
      shell.appendChild(el('div', { class: 'set-pills' },
        ...matchState.hist.map((s, i) => el('span', { class: 'set-pill' }, `S${i + 1}: ${s.a}–${s.b}`))
      ));
    }

    shell.appendChild(el('div', { class: 'label muted', style: { textAlign: 'center', fontSize: '0.8rem' } }, t('scorer.shortcutsHint')));
    container.appendChild(shell);
  }

  return () => {
    destroyed = true;
    window.__vzBeforeLeave = null;
    clearInterval(heartbeatTimer);
    clearInterval(uiTick);
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('beforeunload', onBeforeUnload);
    unsubConn();
    unsubLease();
    unsubLive();
    if (wakeLock) wakeLock.release().catch(() => {});
  };
}
