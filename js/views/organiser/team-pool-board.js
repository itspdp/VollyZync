/**
 * Dead-Simple Visual Team & Pool Board
 * Shared by Create Tournament Step 4 (draft mode) AND Organiser Workspace (live Firebase mode).
 * - Clean 2-option toggle: Single Table (No Groups) vs Group-Wise (Pools)
 * - Inline [Team Name] [+ Add] input inside every pool (plus one-tap Paste List modal)
 * - One-tap "Move to Pool" dropdown on every team, "+ Add Pool", Rename & Delete Pool
 */
import { el, clearNode, randomId } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { openModal, showSnackbar } from '../../core/ui.js';

const PALETTE = ['#1B6B52', '#1D4ED8', '#B44324', '#4338CA', '#B45309', '#BE123C', '#0F766E', '#7C3AED', '#0369A1', '#15803D'];

export function createTeamPoolBoard(host, {
  useGroups = false,
  groups = [],      // [{ id, name, order }]
  teams = [],       // [{ id, name, short, color, groupId, order }]
  onChangeMode,     // (nextUseGroups) => Promise|void
  onAddGroup,       // (name) => Promise|void
  onDeleteGroup,    // (groupId) => Promise|void
  onAddTeams,       // ([{ name, short, color, groupId }]) => Promise|void
  onMoveTeam,       // (teamId, newGroupId) => Promise|void
  onDeleteTeam      // (teamId) => Promise|void
}) {
  let state = { useGroups, groups, teams };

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
            await onAddTeams?.(list);
            d.close();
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
            await onAddGroup?.(nm);
            d.close();
          }
        }
      ]
    });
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
        el('strong', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, tm.name)
      ),
      el('div', { class: 'row' },
        moveSel,
        el('button', {
          type: 'button', class: 'icon-btn', style: { width: '36px', height: '36px' },
          'aria-label': `${t('app.delete')} ${tm.name}`,
          onClick: () => onDeleteTeam?.(tm.id)
        }, '✕')
      )
    );
  }

  function renderPoolBox(title, groupId, list, { canDeletePool = false, showMove = false } = {}) {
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

    const card = el('div', { class: 'pool-card' },
      el('div', { class: 'row-between' },
        el('div', { class: 'row' },
          el('h3', {}, title),
          el('span', { class: 'badge' }, t('board.teamsCount', { n: list.length }))
        ),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openPasteModal(groupId, title) }, t('board.pasteList')),
          canDeletePool ? el('button', {
            type: 'button', class: 'icon-btn', style: { width: '38px', height: '38px' },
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
    return card;
  }

  function render() {
    clearNode(host);

    // Concentric 2-button format toggle (never wraps into giant oval!)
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

    // Group-Wise (Pools) Board
    host.appendChild(el('div', { class: 'row-between' },
      el('span', { class: 'label muted' }, `${state.groups.length} Pools · ${state.teams.length} Teams`),
      el('button', { type: 'button', class: 'btn tonal sm', onClick: openNewPoolModal }, t('board.addPool'))
    ));

    const grid = el('div', { class: 'grid-2' });
    for (const grp of state.groups) {
      const members = state.teams.filter((tm) => tm.groupId === grp.id);
      grid.appendChild(renderPoolBox(grp.name, grp.id, members, {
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
