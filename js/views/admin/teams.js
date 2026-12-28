/**
 * Admin Teams Registry per Tournament (Section 6.5 & 6.6)
 * Supports Group-Wise organization AND "No Group (Open)" teams.
 * Single source of truth reused by Fixtures, Scorer Setup, and Auto Standings.
 */
import { el, clearNode, randomId, isValidImageRef, safeImg, getContrastColor } from '../../core/dom.js';
import { resolveImageRef } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbSet, dbUpdate, dbRemove } from '../../core/firebase.js';
import { openModal, confirmDialog, showSnackbar, emptyState, createImagePicker } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';

const PALETTE = ['#1B6B52', '#1D4ED8', '#B44324', '#4338CA', '#B45309', '#BE123C', '#0F766E', '#7C3AED', '#0369A1', '#15803D'];

export function mountAdminTeams(container, { tid }) {
  clearNode(container);
  let destroyed = false;
  let teams = [];
  let groups = [];
  let usedIds = new Set();
  let filterGroup = 'ALL';

  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  async function load() {
    const [tRaw, gRaw, fRaw, rRaw] = await Promise.all([
      dbGet(`pub/${tid}/teams`),
      dbGet(`pub/${tid}/groups`),
      dbGet(`pub/${tid}/fixtures`),
      dbGet(`pub/${tid}/results`)
    ]);
    if (destroyed) return;
    teams = tRaw ? Object.entries(tRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    groups = gRaw ? Object.entries(gRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    usedIds = new Set();
    for (const f of Object.values(fRaw || {})) { usedIds.add(f.aId); usedIds.add(f.bId); }
    for (const r of Object.values(rRaw || {})) { usedIds.add(r.aId); usedIds.add(r.bId); }
    render();
  }

  const groupName = (gid) => (gid ? (groups.find((g) => g.id === gid)?.name || 'Unassigned') : t('admin.noGroupOption'));

  function openTeamForm(existing = null) {
    const isEdit = Boolean(existing);
    let nextLogoRef = existing?.logoUrl || '';
    const nameIn = el('input', { type: 'text', maxLength: 50, value: existing?.name || '', placeholder: 'e.g. Amla Strikers' });
    const shortIn = el('input', { type: 'text', maxLength: 12, value: existing?.short || '', placeholder: 'AMLA' });
    const colIn = el('input', { type: 'color', value: existing?.color || PALETTE[teams.length % PALETTE.length], style: { width: '70px', height: '48px' } });
    const grpSel = el('select', {},
      el('option', { value: '', selected: !existing?.groupId }, t('admin.noGroupOption')),
      ...groups.map((g) => el('option', { value: g.id, selected: existing?.groupId === g.id }, g.name))
    );
    const logoPicker = createImagePicker({
      tid,
      value: nextLogoRef,
      policyKey: 'standard',
      label: 'Team Logo (Optional URL or <500KB 24h Upload)',
      onChange: (val) => { nextLogoRef = val; }
    });

    openModal({
      title: isEdit ? `Edit Team: ${existing.name}` : 'Add Team',
      body: el('div', { class: 'stack-sm' },
        el('div', { class: 'field' }, el('label', {}, 'Team Name'), nameIn),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Short Name (OBS Overlay)'), shortIn),
          el('div', { class: 'field' }, el('label', {}, 'Jersey / Accent Colour'), colIn)
        ),
        el('div', { class: 'field' }, el('label', {}, 'Group / Pool'), grpSel),
        logoPicker.node
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'),
          variant: 'filled',
          onClick: async (d) => {
            const nm = nameIn.value.trim();
            if (!nm) { showSnackbar('Team name is required.'); return; }
            if (!isValidImageRef(nextLogoRef)) { showSnackbar('Logo URL must start with https://'); return; }
            try {
            const id = existing?.id || randomId('tm');
            const sh = shortIn.value.trim() || nm.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'TM';
            await dbSet(`pub/${tid}/teams/${id}`, {
              name: nm,
              short: sh.slice(0, 12),
              color: colIn.value,
              logoUrl: nextLogoRef,
              groupId: grpSel.value,
              order: existing?.order || (teams.length + 1)
            });
            invalidateColdCache(`pub/${tid}`);
            showSnackbar(t('app.saved'));
            d.close();
            load();
            } catch (err) { showSnackbar(err?.message || 'Could not save team.'); }
          }
        }
      ]
    });
  }

  function openBulkPasteModal() {
    const area = el('textarea', { rows: 8, placeholder: 'One team name per line:\nTeam Alpha\nTeam Beta\nTeam Gamma' });
    const grpSel = el('select', {},
      el('option', { value: '' }, t('admin.noGroupOption')),
      ...groups.map((g) => el('option', { value: g.id }, g.name))
    );
    openModal({
      title: t('admin.bulkAddTeams'),
      body: el('div', { class: 'stack-sm' },
        el('div', { class: 'field' }, el('label', {}, 'Assign all to Group'), grpSel),
        el('div', { class: 'field' }, el('label', {}, 'Team names (one per line)'), area)
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: 'Add All Teams',
          variant: 'filled',
          onClick: async (d) => {
            const names = area.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
            if (!names.length) return;
            const updates = {};
            names.forEach((nm, idx) => {
              const id = `${randomId('tm')}${idx}`;
              const ord = teams.length + idx + 1;
              updates[`pub/${tid}/teams/${id}`] = {
                name: nm.slice(0, 50),
                short: nm.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || `T${ord}`,
                color: PALETTE[(teams.length + idx) % PALETTE.length],
                logoUrl: '',
                groupId: grpSel.value,
                order: ord
              };
            });
            try {
              await dbUpdate(updates);
              invalidateColdCache(`pub/${tid}`);
              showSnackbar(`Added ${names.length} teams.`);
              d.close();
              load();
            } catch (err) { showSnackbar(err?.message || 'Could not add teams.'); }
          }
        }
      ]
    });
  }

  async function swapOrder(idxA, idxB) {
    const a = teams[idxA], b = teams[idxB];
    await dbUpdate({
      [`pub/${tid}/teams/${a.id}/order`]: idxB + 1,
      [`pub/${tid}/teams/${b.id}/order`]: idxA + 1
    });
    load();
  }

  async function removeTeam(tm) {
    const inUse = usedIds.has(tm.id);
    const ok = await confirmDialog({
      title: `Delete "${tm.name}"?`,
      message: inUse
        ? 'Warning: this team is already referenced by existing fixtures or match results. Deleting it may leave IDs without names.'
        : 'Remove this team from the tournament registry?',
      confirmLabel: t('app.delete'),
      danger: true
    });
    if (!ok) return;
    await dbRemove(`pub/${tid}/teams/${tm.id}`);
    invalidateColdCache(`pub/${tid}`);
    showSnackbar('Team removed.');
    load();
  }

  function render() {
    clearNode(root);
    root.appendChild(el('div', { class: 'row-between' },
      el('h2', {}, `${t('nav.teams')} (${teams.length})`),
      el('div', { class: 'btn-row' },
        el('button', { type: 'button', class: 'btn tonal', onClick: openBulkPasteModal }, t('admin.bulkAddTeams')),
        el('button', { type: 'button', class: 'btn filled', onClick: () => openTeamForm(null) }, '+ Add Team')
      )
    ));

    // Group filter chips (including No Group option)
    if (groups.length) {
      const chipRow = el('div', { class: 'row' },
        el('button', { type: 'button', class: `chip ${filterGroup === 'ALL' ? 'selected' : 'outlined'}`, onClick: () => { filterGroup = 'ALL'; render(); } }, `All (${teams.length})`),
        ...groups.map((g) => el('button', {
          type: 'button',
          class: `chip ${filterGroup === g.id ? 'selected' : 'outlined'}`,
          onClick: () => { filterGroup = g.id; render(); }
        }, `${g.name} (${teams.filter((x) => x.groupId === g.id).length})`)),
        el('button', {
          type: 'button',
          class: `chip ${filterGroup === 'NONE' ? 'selected' : 'outlined'}`,
          onClick: () => { filterGroup = 'NONE'; render(); }
        }, `No Group (${teams.filter((x) => !x.groupId).length})`)
      );
      root.appendChild(chipRow);
    }

    const visible = teams.filter((tm) => {
      if (filterGroup === 'ALL') return true;
      if (filterGroup === 'NONE') return !tm.groupId;
      return tm.groupId === filterGroup;
    });

    if (!visible.length) {
      root.appendChild(emptyState({
        title: teams.length ? 'No teams in this filter' : 'No teams registered yet',
        subtitle: 'Add teams once here — Fixtures, Scorer Setup, and Standings all reuse them automatically.',
        actionLabel: teams.length ? 'Show All' : t('admin.bulkAddTeams'),
        onAction: () => { if (teams.length) { filterGroup = 'ALL'; render(); } else openBulkPasteModal(); }
      }));
      return;
    }

    const list = el('div', { class: 'stack-sm' });
    visible.forEach((tm) => {
      const idx = teams.findIndex((x) => x.id === tm.id);
      const logoSlot = el('div');
      if (tm.logoUrl) {
        resolveImageRef(tid, tm.logoUrl).then((src) => {
          if (destroyed || !src) return;
          const img = safeImg(src, { alt: tm.name });
          if (img) { img.style.width = '36px'; img.style.height = '36px'; img.style.borderRadius = '10px'; img.style.objectFit = 'cover'; logoSlot.appendChild(img); }
        });
      }
      const badgeBg = tm.color || '#1B6B52';
      list.appendChild(el('div', { class: 'card row-between' },
        el('div', { class: 'row' },
          el('span', { class: 'team-chip-accent', style: { background: badgeBg, color: getContrastColor(badgeBg) } }, tm.short),
          logoSlot,
          el('div', {},
            el('strong', {}, tm.name),
            el('div', { class: 'label muted' }, groupName(tm.groupId))
          )
        ),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'icon-btn', disabled: idx <= 0, onClick: () => swapOrder(idx, idx - 1) }, '↑'),
          el('button', { type: 'button', class: 'icon-btn', disabled: idx >= teams.length - 1, onClick: () => swapOrder(idx, idx + 1) }, '↓'),
          el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openTeamForm(tm) }, t('app.edit')),
          el('button', { type: 'button', class: 'btn danger-tonal sm', onClick: () => removeTeam(tm) }, t('app.delete'))
        )
      ));
    });
    root.appendChild(list);
  }

  load();
  return () => { destroyed = true; };
}
