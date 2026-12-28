/**
 * Admin Groups & Fixtures Manager:
 * - Group-wise AND No-Group (Open League) support
 * - Anti-spam guarded Round-Robin generator (skips duplicate pairs, enforces max team & fixture caps,
 *   leaves scheduledDate & scheduledTime blank by default)
 * - Direct individual Match URL copy button per fixture
 */
import { el, clearNode, randomId, m3Icon, copyText } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbSet, dbUpdate, dbRemove } from '../../core/firebase.js';
import { generateRoundRobinFixtures, FIXTURE_LIMITS } from '../../engine/engine.js';
import { openModal, confirmDialog, showSnackbar, emptyState, createSearchableTeamSelect } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';

export function mountAdminFixtures(container, { tid }) {
  clearNode(container);
  let destroyed = false;
  let meta = {};
  let groups = [];
  let teams = [];
  let fixtures = [];

  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  async function load() {
    const [m, gRaw, tRaw, fRaw] = await Promise.all([
      dbGet(`pub/${tid}/meta`),
      dbGet(`pub/${tid}/groups`),
      dbGet(`pub/${tid}/teams`),
      dbGet(`pub/${tid}/fixtures`)
    ]);
    if (destroyed) return;
    meta = m || {};
    groups = gRaw ? Object.entries(gRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    teams = tRaw ? Object.entries(tRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    fixtures = fRaw ? Object.entries(fRaw).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    render();
  }

  const teamName = (id) => teams.find((x) => x.id === id)?.name || id;
  const groupName = (id) => groups.find((x) => x.id === id)?.name || '';

  function openAddGroupModal() {
    const nameIn = el('input', { type: 'text', maxLength: 40, placeholder: 'e.g. Pool A, Group B' });
    openModal({
      title: 'Add Group / Pool',
      body: el('div', { class: 'field' }, el('label', {}, 'Group Name'), nameIn),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.add'),
          variant: 'filled',
          onClick: async (d) => {
            if (!nameIn.value.trim()) return;
            try {
              await dbUpdate({
                [`pub/${tid}/groups/${randomId('grp')}`]: { name: nameIn.value.trim(), order: groups.length + 1 },
                [`pub/${tid}/meta/useGroups`]: true
              });
              invalidateColdCache(`pub/${tid}`);
              d.close();
              load();
            } catch (err) { showSnackbar(err?.message || 'Could not add group.'); }
          }
        }
      ]
    });
  }

  async function runGuardedRoundRobin({ groupId = '', scopeName = 'Open League', teamIds = [] }) {
    if (teamIds.length < 2) {
      showSnackbar(`Need at least 2 teams in ${scopeName}.`);
      return;
    }
    const courts = Array.isArray(meta.courts) && meta.courts.length ? meta.courts : ['1'];
    const res = generateRoundRobinFixtures(teamIds, {
      groupId,
      court: courts[0],
      roundPrefix: scopeName,
      existingFixtures: fixtures,
      startOrder: fixtures.length + 1
    });

    if (res.blockedReason === 'ALL_PAIRS_EXIST') {
      showSnackbar(`All matchups for ${scopeName} already exist — duplicate generation prevented.`);
      return;
    }
    if (res.blockedReason && res.blockedReason.startsWith('MAX_TEAMS_EXCEEDED')) {
      showSnackbar(`Max ${FIXTURE_LIMITS.maxTeamsPerRoundRobin} teams allowed per auto Round-Robin. Split into smaller groups first.`);
      return;
    }
    if (res.blockedReason && res.blockedReason.startsWith('MAX_TOURNAMENT_FIXTURES')) {
      showSnackbar(`Tournament fixture limit (${FIXTURE_LIMITS.maxTotalFixturesPerTournament}) reached.`);
      return;
    }
    if (!res.fixtures.length) {
      showSnackbar('No new fixtures to generate.');
      return;
    }

    const updates = {};
    res.fixtures.forEach((fx, i) => {
      updates[`pub/${tid}/fixtures/${randomId('fx')}${i}`] = fx;
    });
    await dbUpdate(updates);
    invalidateColdCache(`pub/${tid}`);
    const extra = res.skippedCount > 0 ? ` (${res.skippedCount} existing matchups skipped)` : '';
    showSnackbar(`Generated ${res.fixtures.length} fixtures with blank date & time${extra}.`);
    load();
  }

  function openFixtureModal(existing = null) {
    if (!existing && fixtures.length >= FIXTURE_LIMITS.maxTotalFixturesPerTournament) {
      showSnackbar(`Maximum limit of ${FIXTURE_LIMITS.maxTotalFixturesPerTournament} fixtures per tournament reached.`);
      return;
    }
    let aId = existing?.aId || '';
    let bId = existing?.bId || '';
    const selA = createSearchableTeamSelect({ teams, value: aId, label: 'Team A', onChange: (v) => { aId = v; } });
    const selB = createSearchableTeamSelect({ teams, value: bId, label: 'Team B', onChange: (v) => { bId = v; } });
    const grpSel = el('select', {},
      el('option', { value: '' }, 'No Group / Knockout'),
      ...groups.map((g) => el('option', { value: g.id, selected: existing?.groupId === g.id }, g.name))
    );
    const labelIn = el('input', { type: 'text', value: existing?.label || `Match ${fixtures.length + 1}`, placeholder: 'Match 1 / Semi-Final 1' });
    const roundIn = el('input', { type: 'text', value: existing?.round || 'League', placeholder: 'Pool A / Quarter-Final' });
    const dateIn = el('input', { type: 'date', value: existing?.scheduledDate || '' });
    const timeIn = el('input', { type: 'text', value: existing?.scheduledTime || '', placeholder: 'Optional (e.g. 4:30 PM)' });
    const courts = Array.isArray(meta.courts) && meta.courts.length ? meta.courts.map(String) : ['1'];
    const courtSel = el('select', {}, ...courts.map((c) => el('option', { value: c, selected: String(existing?.court || '1') === c }, `${t('pub.court')} ${c}`)));
    const statusSel = el('select', {}, ...['scheduled', 'live', 'done'].map((s) => el('option', { value: s, selected: (existing?.status || 'scheduled') === s }, s.toUpperCase())));

    openModal({
      title: existing ? 'Edit Fixture' : 'Add Fixture',
      body: el('div', { class: 'stack-sm' },
        selA.node, selB.node,
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Label'), labelIn),
          el('div', { class: 'field' }, el('label', {}, 'Round'), roundIn)
        ),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Group'), grpSel),
          el('div', { class: 'field' }, el('label', {}, 'Court'), courtSel)
        ),
        el('div', { class: 'grid-2' },
          el('div', { class: 'field' }, el('label', {}, 'Date (Optional)'), dateIn),
          el('div', { class: 'field' }, el('label', {}, 'Time (Optional)'), timeIn)
        ),
        el('div', { class: 'field' }, el('label', {}, 'Status'), statusSel)
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'),
          variant: 'filled',
          onClick: async (d) => {
            if (!aId || !bId || aId === bId) { showSnackbar('Select two different teams.'); return; }
            try {
            const id = existing?.id || randomId('fx');
            await dbSet(`pub/${tid}/fixtures/${id}`, {
              aId, bId,
              groupId: grpSel.value,
              label: labelIn.value.trim(),
              round: roundIn.value.trim(),
              scheduledDate: dateIn.value.trim(),
              scheduledTime: timeIn.value.trim(),
              court: courtSel.value,
              status: statusSel.value,
              resultId: existing?.resultId || '',
              order: existing?.order || (fixtures.length + 1)
            });
            invalidateColdCache(`pub/${tid}`);
            showSnackbar(t('app.saved'));
            d.close();
            load();
            } catch (err) { showSnackbar(err?.message || 'Could not save fixture.'); }
          }
        }
      ]
    });
  }

  function render() {
    clearNode(root);

    // Groups section + No-Group Open League generator card
    const grpCards = el('div', { class: 'grid-2' });

    const openTeams = teams.filter((tm) => !tm.groupId || !groups.length);
    if (!groups.length || openTeams.length >= 2) {
      const openIds = (!groups.length ? teams : openTeams).map((x) => x.id);
      const preview = generateRoundRobinFixtures(openIds, { groupId: '', existingFixtures: fixtures });
      grpCards.appendChild(el('div', { class: 'card tonal stack-sm' },
        el('div', { class: 'row-between' },
          el('h3', {}, t('admin.noGroupOption')),
          el('span', { class: 'badge' }, `${openIds.length} teams`)
        ),
        el('p', { class: 'label muted' }, openIds.map((id) => teamName(id)).join(', ') || 'No unassigned teams'),
        el('div', { class: 'btn-row' },
          el('button', {
            type: 'button',
            class: 'btn filled sm',
            disabled: openIds.length < 2 || preview.blockedReason === 'ALL_PAIRS_EXIST',
            onClick: () => runGuardedRoundRobin({ groupId: '', scopeName: 'League', teamIds: openIds })
          }, preview.blockedReason === 'ALL_PAIRS_EXIST' ? 'All Matchups Generated' : `${t('admin.generateRR')} (+${preview.fixtures.length})`)
        )
      ));
    }

    for (const g of groups) {
      const members = teams.filter((tm) => tm.groupId === g.id);
      const ids = members.map((m) => m.id);
      const preview = generateRoundRobinFixtures(ids, { groupId: g.id, existingFixtures: fixtures });
      grpCards.appendChild(el('div', { class: 'card tonal stack-sm' },
        el('div', { class: 'row-between' },
          el('h3', {}, g.name),
          el('span', { class: 'badge' }, `${members.length} teams`)
        ),
        el('p', { class: 'label muted' }, members.map((m) => m.name).join(', ') || 'No teams assigned yet'),
        el('div', { class: 'btn-row' },
          el('button', {
            type: 'button',
            class: 'btn filled sm',
            disabled: ids.length < 2 || preview.blockedReason === 'ALL_PAIRS_EXIST',
            onClick: () => runGuardedRoundRobin({ groupId: g.id, scopeName: g.name, teamIds: ids })
          }, preview.blockedReason === 'ALL_PAIRS_EXIST' ? 'All Matchups Generated' : `${t('admin.generateRR')} (+${preview.fixtures.length})`),
          el('button', {
            type: 'button',
            class: 'btn danger-tonal sm',
            onClick: async () => {
              const ok = await confirmDialog({ title: `Delete ${g.name}?`, message: 'Teams remain in the registry as No Group.' });
              if (!ok) return;
              try {
                const updates = { [`pub/${tid}/groups/${g.id}`]: null };
                if (groups.length <= 1) updates[`pub/${tid}/meta/useGroups`] = false;
                await dbUpdate(updates);
                invalidateColdCache(`pub/${tid}`);
                load();
              } catch (err) { showSnackbar(err?.message || 'Could not delete group.'); }
            }
          }, t('app.delete'))
        )
      ));
    }

    root.append(
      el('div', { class: 'row-between' },
        el('h2', {}, 'Groups & Auto-Fixtures'),
        el('button', { type: 'button', class: 'btn tonal', onClick: openAddGroupModal }, '+ Add Group')
      ),
      grpCards,
      el('div', { class: 'row-between', style: { marginTop: '12px' } },
        el('div', { class: 'row' },
          el('h2', {}, `${t('nav.fixtures')} (${fixtures.length} / ${FIXTURE_LIMITS.maxTotalFixturesPerTournament})`)
        ),
        el('button', {
          type: 'button',
          class: 'btn filled',
          disabled: teams.length < 2 || fixtures.length >= FIXTURE_LIMITS.maxTotalFixturesPerTournament,
          onClick: () => openFixtureModal(null)
        }, '+ Add Fixture')
      )
    );

    if (!fixtures.length) {
      root.appendChild(emptyState({
        title: 'No fixtures scheduled yet',
        subtitle: teams.length < 2 ? 'Add at least 2 teams first.' : 'Generate Round-Robin matchups above (blank date & time) or add manually.'
      }));
      return;
    }

    const list = el('div', { class: 'stack-sm' });
    fixtures.forEach((f, idx) => {
      const badgeCls = f.status === 'live' ? 'live' : (f.status === 'done' ? 'completed' : 'upcoming');
      const sched = [f.scheduledDate, f.scheduledTime].filter(Boolean).join(' · ') || t('pub.timeTbd');
      const matchUrl = `${window.location.origin}${window.location.pathname}#/t/${encodeURIComponent(meta.slug || tid)}/match/${encodeURIComponent(f.id)}`;

      list.appendChild(el('div', { class: 'card row-between' },
        el('div', { class: 'stack-sm' },
          el('div', { class: 'row' },
            el('span', { class: `badge ${badgeCls}` }, f.status.toUpperCase()),
            el('span', { class: 'label muted' }, `${f.label || ''} · ${f.round || ''} ${groupName(f.groupId) ? '· ' + groupName(f.groupId) : ''} · ${t('pub.court')} ${f.court || '1'} · ${sched}`)
          ),
          el('strong', {}, `${teamName(f.aId)}  vs  ${teamName(f.bId)}`)
        ),
        el('div', { class: 'row' },
          el('button', {
            type: 'button', class: 'icon-btn tonal', 'aria-label': t('app.copyMatchLink'),
            onClick: async () => { const ok = await copyText(matchUrl); showSnackbar(ok ? t('app.copied') : matchUrl); }
          }, m3Icon('link')),
          el('button', {
            type: 'button', class: 'icon-btn', disabled: idx === 0,
            onClick: async () => {
              const prev = fixtures[idx - 1];
              await dbUpdate({ [`pub/${tid}/fixtures/${f.id}/order`]: idx, [`pub/${tid}/fixtures/${prev.id}/order`]: idx + 1 });
              load();
            }
          }, '↑'),
          el('button', {
            type: 'button', class: 'icon-btn', disabled: idx === fixtures.length - 1,
            onClick: async () => {
              const next = fixtures[idx + 1];
              await dbUpdate({ [`pub/${tid}/fixtures/${f.id}/order`]: idx + 2, [`pub/${tid}/fixtures/${next.id}/order`]: idx + 1 });
              load();
            }
          }, '↓'),
          el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openFixtureModal(f) }, t('app.edit')),
          el('button', {
            type: 'button', class: 'btn danger-tonal sm',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Delete fixture?', message: `${teamName(f.aId)} vs ${teamName(f.bId)}` });
              if (!ok) return;
              await dbRemove(`pub/${tid}/fixtures/${f.id}`);
              invalidateColdCache(`pub/${tid}`);
              load();
            }
          }, t('app.delete'))
        )
      ));
    });
    root.appendChild(list);
  }

  load();
  return () => { destroyed = true; };
}
