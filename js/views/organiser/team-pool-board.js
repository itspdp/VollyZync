/**
 * Dead-Simple Visual Team & Pool Board (v2.3)
 * Shared by Create Tournament Step 4 (draft mode) AND Organiser Workspace (live Firebase mode).
 * - Clean 2-option toggle: Single Table (No Groups) vs Group-Wise (Pools)
 * - Inline [Team Name] [+ Add] input inside every pool + Paste List modal
 * - Edit Team modal (name, short name for OBS, jersey colour, optional <500KB logo)
 * - Rename Pool modal, "+ Add Pool", one-tap "Move to Pool" dropdown
 * - Confirmation dialog before deleting any team, with extra warning if used in fixtures/results
 */
import { el, clearNode, randomId, isValidImageRef, m3Icon } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { openModal, confirmDialog, createImagePicker, showSnackbar } from '../../core/ui.js';

const PALETTE = ['#1B6B52', '#1D4ED8', '#B44324', '#4338CA', '#B45309', '#BE123C', '#0F766E', '#7C3AED', '#0369A1', '#15803D'];

export function createTeamPoolBoard(host, {
  tid = '',
  useGroups = false,
  groups = [],      // [{ id, name, order }]
  teams = [],       // [{ id, name, short, color, logoUrl, groupId, order }]
  usedTeamIds = null, // Set of team IDs referenced by fixtures or results
  onChangeMode,     // (nextUseGroups) => Promise|void
  onAddGroup,       // (name) => Promise|void
  onRenameGroup,    // (groupId, newName) => Promise|void
  onDeleteGroup,    // (groupId) => Promise|void
  onAddTeams,       // ([{ id, name, short, color, logoUrl, groupId, order }]) => Promise|void
  onEditTeam,       // (teamId, patch) => Promise|void
  onMoveTeam,       // (teamId, newGroupId) => Promise|void
  onDeleteTeam      // (teamId) => Promise|void
}) {
  let state = { tid, useGroups, groups, teams, usedTeamIds: usedTeamIds || new Set() };

  function makeTeamObj(rawName, groupId, idxOffset = 0) {
    const nm = String(rawName || '').trim().slice(0, 50);
    const total = state.teams.length + idxOffset;
    const short = nm.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || `T${total + 1}`;
    return {
      id: `${randomId('tm')}${idxOffset}`,
      name: nm,
      short,
      color: PALETTE[total % PALETTE.length],
      logoUrl: '',
      groupId: groupId || '',
      order: total + 1
    };
  }

  function openPasteModal(targetGroupId, targetLabel) {
    const area = el('textarea', { rows: 6, placeholder: 'Amla Strikers\nBetul Eagles\nMultai Thunder' });
    openModal({
      title: `${t('board.pasteList')} — ${targetLabel}`,
      body: el('div', { class: 'field' }, el('label', {}, 'One team per line'), area),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('board.addBtn'), variant: 'filled',
          onClick: async (d) => {
            const names = area.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
            if (!names.length) return;
            const list = names.map((nm, i) => makeTeamObj(nm, targetGroupId, i));
            try { await onAddTeams?.(list); d.close(); } catch (err) { showSnackbar(err?.message || 'Could not add teams.'); }
          }
        }
      ]
    });
  }

  function openNewPoolModal() {
    const nextLetter = String.fromCharCode(65 + (state.groups.length % 26));
    const nameIn = el('input', { type: 'text', maxLength: 40, value: `Pool ${nextLetter}`, placeholder: t('board.poolNamePlaceholder') });
    openModal({
      title: t('board.addPool'),
      body: el('div', { class: 'field' }, el('label', {}, 'Pool Name'), nameIn),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.add'), variant: 'filled',
          onClick: async (d) => {
            const nm = nameIn.value.trim();
            if (!nm) return;
            try { await onAddGroup?.(nm); d.close(); } catch (err) { showSnackbar(err?.message || 'Could not add pool.'); }
          }
        }
      ]
    });
  }

  function openRenamePoolModal(grp) {
    const nameIn = el('input', { type: 'text', maxLength: 40, value: grp.name });
    openModal({
      title: t('board.renamePool'),
      body: el('div', { class: 'field' }, el('label', {}, 'Pool Name'), nameIn),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'), variant: 'filled',
          onClick: async (d) => {
            const nm = nameIn.value.trim();
            if (!nm) return;
            try { await onRenameGroup?.(grp.id, nm); d.close(); } catch (err) { showSnackbar(err?.message || 'Could not rename pool.'); }
          }
        }
      ]
    });
  }

  function openEditTeamModal(tm) {
    let nextLogo = tm.logoUrl || '';
    const nameIn = el('input', { type: 'text', maxLength: 50, value: tm.name || '' });
    const shortIn = el('input', { type: 'text', maxLength: 12, value: tm.short || '' });
    const colIn = el('input', { type: 'color', value: tm.color || '#1B6B52', style: { width: '64px', height: '44px', padding: '2px' } });
    const logoPicker = state.tid ? createImagePicker({
      tid: state.tid,
      value: nextLogo,
      policyKey: 'standard',
      label: 'Team Logo (optional URL or <500KB 24h Upload)',
      onChange: (val) => { nextLogo = val; }
    }) : null;

    openModal({
      title: `${t('board.editTeam')}: ${tm.name}`,
      body: el('div', { class: 'stack-sm' },
        el('div', { class: 'field' }, el('label', {}, 'Team Name'), nameIn),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Short Name (OBS)'), shortIn),
          el('div', { class: 'field' }, el('label', {}, 'Jersey Colour'), colIn)
        ),
        logoPicker ? logoPicker.node : null
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'), variant: 'filled',
          onClick: async (d) => {
            const nm = nameIn.value.trim();
            if (!nm) { showSnackbar('Team name is required.'); return; }
            if (!isValidImageRef(nextLogo)) { showSnackbar('Logo URL must start with https://'); return; }
            const sh = shortIn.value.trim() || nm.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'TM';
            try { await onEditTeam?.(tm.id, { name: nm, short: sh.slice(0, 12), color: colIn.value, logoUrl: nextLogo }); d.close(); } catch (err) { showSnackbar(err?.message || 'Could not update team.'); }
          }
        }
      ]
    });
  }

  async function requestDeleteTeam(tm) {
    const inUse = state.usedTeamIds && state.usedTeamIds.has(tm.id);
    const ok = await confirmDialog({
      title: `${t('board.deleteTeamTitle')} (${tm.name})`,
      message: inUse ? t('board.deleteTeamInUse') : t('board.deleteTeamConfirm'),
      confirmLabel: t('app.delete'),
      danger: true
    });
    if (!ok) return;
    await onDeleteTeam?.(tm.id);
  }

  function renderTeamRow(tm, showMove) {
    const moveSel = showMove ? el('select', {
      'aria-label': t('board.movePool'),
      onChange: () => onMoveTeam?.(tm.id, moveSel.value)
    },
      el('option', { value: '', selected: !tm.groupId }, 'No Group'),
      ...state.groups.map((g) => el('option', { value: g.id, selected: tm.groupId === g.id }, g.name))
    ) : null;

    return el('div', { class: 'team-item-row' },
      el('div', { class: 'row', style: { minWidth: 0, flex: '1 1 130px' } },
        el('span', { class: 'team-dot', style: { background: tm.color || '#1B6B52' } }),
        el('strong', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, tm.name),
        tm.short ? el('span', { class: 'label muted' }, `(${tm.short})`) : null
      ),
      el('div', { class: 'row' },
        moveSel,
        onEditTeam ? el('button', {
          type: 'button', class: 'icon-btn', style: { width: '36px', height: '36px' },
          'aria-label': `${t('board.editTeam')} ${tm.name}`,
          onClick: () => openEditTeamModal(tm)
        }, m3Icon('edit')) : null,
        el('button', {
          type: 'button', class: 'icon-btn', style: { width: '36px', height: '36px' },
          'aria-label': `${t('app.delete')} ${tm.name}`,
          onClick: () => requestDeleteTeam(tm)
        }, '✕')
      )
    );
  }

  function renderPoolBox(title, groupId, list, { grpObj = null, canDeletePool = false, showMove = false } = {}) {
    const addIn = el('input', {
      type: 'text', maxLength: 50, placeholder: t('board.addTeamPlaceholder'),
      onKeydown: (e) => {
        if (e.key === 'Enter') { e.preventDefault(); doAddSingle(); }
      }
    });
    const doAddSingle = async () => {
      const nm = addIn.value.trim();
      if (!nm) return;
      addIn.value = '';
      await onAddTeams?.([makeTeamObj(nm, groupId, 0)]);
    };

    return el('div', { class: 'pool-card' },
      el('div', { class: 'row-between' },
        el('div', { class: 'row' },
          el('h3', {}, title),
          el('span', { class: 'badge' }, t('board.teamsCount', { n: list.length }))
        ),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openPasteModal(groupId, title) }, t('board.pasteList')),
          (grpObj && onRenameGroup) ? el('button', {
            type: 'button', class: 'icon-btn', style: { width: '36px', height: '36px' },
            'aria-label': `${t('board.renamePool')} ${title}`,
            onClick: () => openRenamePoolModal(grpObj)
          }, m3Icon('edit')) : null,
          canDeletePool ? el('button', {
            type: 'button', class: 'icon-btn', style: { width: '36px', height: '36px' },
            'aria-label': `${t('app.delete')} ${title}`,
            onClick: () => onDeleteGroup?.(groupId)
          }, '✕') : null
        )
      ),
      el('div', { class: 'pool-add-row' },
        addIn,
        el('button', { type: 'button', class: 'btn filled sm', onClick: doAddSingle }, t('board.addBtn'))
      ),
      list.length
        ? el('div', { class: 'stack-sm' }, ...list.map((tm) => renderTeamRow(tm, showMove)))
        : el('p', { class: 'label muted' }, t('board.noTeamsYet'))
    );
  }

  function render() {
    clearNode(host);

    const modeToggle = el('div', { class: 'segmented', role: 'tablist' },
      el('button', {
        type: 'button', role: 'tab', 'aria-selected': String(!state.useGroups),
        onClick: () => { if (state.useGroups) onChangeMode?.(false); }
      }, t('board.singleTable')),
      el('button', {
        type: 'button', role: 'tab', 'aria-selected': String(state.useGroups),
        onClick: () => { if (!state.useGroups) onChangeMode?.(true); }
      }, t('board.usePools'))
    );

    host.appendChild(modeToggle);

    if (!state.useGroups) {
      host.appendChild(renderPoolBox(t('board.singleTable'), '', state.teams, { canDeletePool: false, showMove: false }));
      return;
    }

    host.appendChild(el('div', { class: 'row-between' },
      el('span', { class: 'label muted' }, `${state.groups.length} Pools · ${state.teams.length} Teams`),
      el('button', { type: 'button', class: 'btn tonal sm', onClick: openNewPoolModal }, t('board.addPool'))
    ));

    const grid = el('div', { class: 'grid-2' });
    for (const grp of state.groups) {
      const members = state.teams.filter((tm) => tm.groupId === grp.id);
      grid.appendChild(renderPoolBox(grp.name, grp.id, members, {
        grpObj: grp,
        canDeletePool: state.groups.length > 1,
        showMove: true
      }));
    }
    host.appendChild(grid);

    const unassigned = state.teams.filter((tm) => !tm.groupId || !state.groups.some((g) => g.id === tm.groupId));
    if (unassigned.length) {
      host.appendChild(renderPoolBox('Unassigned', '', unassigned, { canDeletePool: false, showMove: true }));
    }
  }

  render();
  return {
    update(next) {
      state = { ...state, ...next };
      render();
    }
  };
}
