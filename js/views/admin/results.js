/**
 * Admin Results Editor & Standings Adjustments.
 * Editing or deleting any result automatically recomputes standings.
 */
import { el, clearNode, randomId } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbSet, dbUpdate, dbRemove } from '../../core/firebase.js';
import { openModal, confirmDialog, showSnackbar, emptyState } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';

export function mountAdminResults(container, { tid }) {
  clearNode(container);
  let destroyed = false;
  let teams = [];
  let results = [];
  let adjustments = [];

  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  async function load() {
    const [tRaw, rRaw, aRaw] = await Promise.all([
      dbGet(`pub/${tid}/teams`),
      dbGet(`pub/${tid}/results`),
      dbGet(`pub/${tid}/adjustments`)
    ]);
    if (destroyed) return;
    teams = tRaw ? Object.entries(tRaw).map(([id, v]) => ({ id, ...v })) : [];
    results = rRaw ? Object.entries(rRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0)) : [];
    adjustments = aRaw ? Object.entries(aRaw).map(([id, v]) => ({ id, ...v })) : [];
    render();
  }

  const teamName = (id) => teams.find((x) => x.id === id)?.name || id;

  function openEditResultModal(res) {
    const setsCopy = (res.sets || []).map((s) => ({ a: Number(s.a || 0), b: Number(s.b || 0) }));
    const setsBox = el('div', { class: 'stack-sm' });

    const redrawSets = () => {
      clearNode(setsBox);
      setsCopy.forEach((s, idx) => {
        const aIn = el('input', { type: 'number', min: '0', max: '999', value: String(s.a), onInput: () => { s.a = parseInt(aIn.value, 10) || 0; } });
        const bIn = el('input', { type: 'number', min: '0', max: '999', value: String(s.b), onInput: () => { s.b = parseInt(bIn.value, 10) || 0; } });
        setsBox.appendChild(el('div', { class: 'row' },
          el('strong', { style: { minWidth: '54px' } }, `Set ${idx + 1}`),
          el('div', { style: { flex: 1 } }, aIn),
          el('span', {}, '–'),
          el('div', { style: { flex: 1 } }, bIn),
          el('button', { type: 'button', class: 'icon-btn', onClick: () => { setsCopy.splice(idx, 1); redrawSets(); } }, '✕')
        ));
      });
    };
    redrawSets();

    openModal({
      title: `Edit Result: ${teamName(res.aId)} vs ${teamName(res.bId)}`,
      body: el('div', { class: 'stack-sm' },
        setsBox,
        el('button', { type: 'button', class: 'btn tonal sm', onClick: () => { setsCopy.push({ a: 25, b: 20 }); redrawSets(); } }, '+ Add Set')
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'),
          variant: 'filled',
          onClick: async (d) => {
            try {
            const finalSets = setsCopy.map((s) => ({ a: s.a, b: s.b, w: s.a >= s.b ? 'A' : 'B' }));
            const setsA = finalSets.filter((s) => s.w === 'A').length;
            const setsB = finalSets.filter((s) => s.w === 'B').length;
            const winnerSide = setsA >= setsB ? 'A' : 'B';
            await dbSet(`pub/${tid}/results/${res.id}`, {
              ...res,
              sets: finalSets,
              setsA,
              setsB,
              winnerSide,
              winnerId: winnerSide === 'A' ? res.aId : res.bId
            });
            invalidateColdCache(`pub/${tid}`);
            showSnackbar('Result updated — standings recomputed.');
            d.close();
            load();
            } catch (err) { showSnackbar(err?.message || 'Could not save result.'); }
          }
        }
      ]
    });
  }

  function openAdjustmentModal() {
    const tSel = el('select', {}, ...teams.map((tm) => el('option', { value: tm.id }, tm.name)));
    const deltaIn = el('input', { type: 'number', min: '-50', max: '50', value: '-1' });
    const reasonIn = el('input', { type: 'text', maxLength: 140, placeholder: 'e.g. Late arrival penalty / Walkover bonus' });
    openModal({
      title: 'Add Standings Adjustment',
      body: el('div', { class: 'stack-sm' },
        el('div', { class: 'field' }, el('label', {}, 'Team'), tSel),
        el('div', { class: 'field' }, el('label', {}, 'Points Delta (e.g. -2 or +1)'), deltaIn),
        el('div', { class: 'field' }, el('label', {}, 'Reason (shown on public table)'), reasonIn)
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'),
          variant: 'filled',
          onClick: async (d) => {
            const tm = teams.find((x) => x.id === tSel.value);
            if (!tm || !reasonIn.value.trim()) { showSnackbar('Select team and enter reason.'); return; }
            try {
            await dbSet(`pub/${tid}/adjustments/${randomId('adj')}`, {
              teamId: tm.id,
              groupId: tm.groupId || '',
              pointsDelta: parseInt(deltaIn.value, 10) || 0,
              reason: reasonIn.value.trim()
            });
            invalidateColdCache(`pub/${tid}`);
            showSnackbar('Adjustment saved.');
            d.close();
            load();
            } catch (err) { showSnackbar(err?.message || 'Could not save adjustment.'); }
          }
        }
      ]
    });
  }

  function render() {
    clearNode(root);
    root.appendChild(el('h2', {}, `${t('nav.results')} (${results.length})`));

    if (!results.length) {
      root.appendChild(emptyState({ title: t('pub.noResults') }));
    } else {
      const list = el('div', { class: 'stack-sm' });
      for (const r of results) {
        const setsTxt = (r.sets || []).map((s) => `${s.a}-${s.b}`).join(', ');
        list.appendChild(el('div', { class: 'card row-between' },
          el('div', {},
            el('strong', {}, `${teamName(r.aId)} (${r.setsA}) vs ${teamName(r.bId)} (${r.setsB})`),
            el('div', { class: 'label muted' }, `${r.round || ''} · Sets: ${setsTxt}`)
          ),
          el('div', { class: 'row' },
            el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openEditResultModal(r) }, t('app.edit')),
            el('button', {
              type: 'button', class: 'btn danger-tonal sm',
              onClick: async () => {
                const ok = await confirmDialog({ title: 'Delete Result?', message: 'Standings will automatically recompute without this match.' });
                if (!ok) return;
                try {
                  const updates = { [`pub/${tid}/results/${r.id}`]: null };
                  if (r.fixId) {
                    updates[`pub/${tid}/fixtures/${r.fixId}/status`] = 'scheduled';
                    updates[`pub/${tid}/fixtures/${r.fixId}/resultId`] = '';
                  }
                  await dbUpdate(updates);
                  invalidateColdCache(`pub/${tid}`);
                  showSnackbar(r.fixId ? 'Result deleted & fixture reset to scheduled.' : 'Result deleted.');
                  load();
                } catch (err) { showSnackbar(err?.message || 'Could not delete result.'); }
              }
            }, t('app.delete'))
          )
        ));
      }
      root.appendChild(list);
    }

    root.appendChild(el('div', { class: 'row-between', style: { marginTop: '14px' } },
      el('h2', {}, 'Standings Adjustments'),
      el('button', { type: 'button', class: 'btn tonal', disabled: !teams.length, onClick: openAdjustmentModal }, '+ Add Adjustment')
    ));
    if (adjustments.length) {
      root.appendChild(el('div', { class: 'stack-sm' }, ...adjustments.map((a) => el('div', { class: 'card row-between' },
        el('div', {}, el('strong', {}, `${teamName(a.teamId)}: ${a.pointsDelta > 0 ? '+' : ''}${a.pointsDelta} pts`), el('div', { class: 'label muted' }, a.reason)),
        el('button', {
          type: 'button', class: 'btn danger-tonal sm',
          onClick: async () => { await dbRemove(`pub/${tid}/adjustments/${a.id}`); invalidateColdCache(`pub/${tid}`); load(); }
        }, t('app.delete'))
      ))));
    }
  }

  load();
  return () => { destroyed = true; };
}
