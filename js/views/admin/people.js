/**
 * Admin People Management (Section 6.2)
 * Pending approval queue + multi-role (Scorer + Organiser) & multi-tournament assignment.
 * Private email displayed ONLY inside this Admin-only screen.
 */
import { el, clearNode } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { dbGet, dbUpdate } from '../../core/firebase.js';
import { openModal, showSnackbar, emptyState } from '../../core/ui.js';

export function mountAdminPeople(container, { tournaments = [] } = {}) {
  clearNode(container);
  let destroyed = false;
  let users = [];
  let userMemberships = {};

  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  async function load() {
    const [uRaw, umRaw] = await Promise.all([dbGet('users'), dbGet('userMemberships')]);
    if (destroyed) return;
    users = uRaw ? Object.entries(uRaw).map(([uid, v]) => ({ uid, ...v })) : [];
    userMemberships = umRaw || {};
    render();
  }

  function openAssignModal(person) {
    const curMemb = JSON.parse(JSON.stringify(userMemberships[person.uid] || {}));
    const roleScorer = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(person.roles?.scorer || person.requestedRole === 'scorer') });
    const roleOrg = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(person.roles?.organiser || person.requestedRole === 'organiser') });

    const tourneyRows = el('div', { class: 'stack-sm' });
    const checks = {};
    for (const tr of tournaments) {
      const m = curMemb[tr.id] || {};
      const cSc = el('input', { type: 'checkbox', checked: Boolean(m.scorer) });
      const cOr = el('input', { type: 'checkbox', checked: Boolean(m.organiser) });
      checks[tr.id] = { cSc, cOr };
      tourneyRows.appendChild(el('div', { class: 'card tonal row-between' },
        el('strong', {}, tr.name),
        el('div', { class: 'row' },
          el('label', { class: 'row', style: { gap: '6px' } }, cSc, 'Scorer'),
          el('label', { class: 'row', style: { gap: '6px' } }, cOr, 'Organiser')
        )
      ));
    }

    openModal({
      title: `Approve & Assign: ${person.displayName}`,
      body: el('div', { class: 'stack' },
        person.email ? el('div', { class: 'label muted' }, `Account: ${person.email}`) : null,
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, 'Scorer Role'), roleScorer),
        el('div', { class: 'switch-row' }, el('span', { class: 'label' }, 'Organiser Role'), roleOrg),
        el('h3', {}, 'Tournament Assignments'),
        tournaments.length ? tourneyRows : el('p', { class: 'muted' }, 'No tournaments created yet.')
      ),
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: 'Save & Approve',
          variant: 'filled',
          onClick: async (d) => {
            const updates = {
              [`users/${person.uid}/status`]: 'approved',
              [`users/${person.uid}/roles`]: { scorer: roleScorer.checked, organiser: roleOrg.checked }
            };
            for (const tr of tournaments) {
              const sc = checks[tr.id].cSc.checked;
              const or = checks[tr.id].cOr.checked;
              const val = (sc || or) ? { scorer: sc, organiser: or } : null;
              updates[`members/${tr.id}/${person.uid}`] = val;
              updates[`userMemberships/${person.uid}/${tr.id}`] = val;
            }
            await dbUpdate(updates);
            showSnackbar(`${person.displayName} approved and updated.`);
            d.close();
            load();
          }
        }
      ]
    });
  }

  async function setStatus(person, status) {
    await dbUpdate({ [`users/${person.uid}/status`]: status });
    showSnackbar(`${person.displayName} marked ${status}.`);
    load();
  }

  function renderPersonCard(p) {
    const memb = userMemberships[p.uid] || {};
    const assignedNames = Object.entries(memb).map(([tid, roles]) => {
      const tn = tournaments.find((x) => x.id === tid)?.name || tid;
      const r = [roles?.scorer ? 'Scorer' : '', roles?.organiser ? 'Organiser' : ''].filter(Boolean).join('+');
      return `${tn} (${r})`;
    });

    const badgeCls = p.status === 'approved' ? 'success' : (p.status === 'pending' ? 'warning' : 'error');
    return el('div', { class: 'card stack-sm' },
      el('div', { class: 'row-between' },
        el('div', {},
          el('strong', {}, p.displayName),
          p.email ? el('div', { class: 'label muted' }, p.email) : null
        ),
        el('span', { class: `badge ${badgeCls}` }, `${p.status.toUpperCase()} · ${p.requestedRole}`)
      ),
      assignedNames.length ? el('div', { class: 'label muted' }, 'Assigned: ', assignedNames.join(' | ')) : null,
      el('div', { class: 'btn-row' },
        el('button', { type: 'button', class: 'btn filled sm', onClick: () => openAssignModal(p) }, p.status === 'pending' ? t('admin.approve') : 'Edit Roles & Tournaments'),
        p.status === 'pending' ? el('button', { type: 'button', class: 'btn danger-tonal sm', onClick: () => setStatus(p, 'rejected') }, t('admin.reject')) : null,
        p.status === 'approved' ? el('button', { type: 'button', class: 'btn danger-tonal sm', onClick: () => setStatus(p, 'suspended') }, t('admin.suspend')) : null,
        p.status === 'suspended' ? el('button', { type: 'button', class: 'btn tonal sm', onClick: () => setStatus(p, 'approved') }, t('admin.restore')) : null
      )
    );
  }

  function render() {
    clearNode(root);
    const pending = users.filter((u) => u.status === 'pending');
    const others = users.filter((u) => u.status !== 'pending');

    root.appendChild(el('h2', {}, `${t('admin.pendingApprovals')} (${pending.length})`));
    if (pending.length) root.appendChild(el('div', { class: 'grid-2' }, ...pending.map(renderPersonCard)));
    else root.appendChild(el('p', { class: 'muted' }, 'No pending volunteer requests.'));

    root.appendChild(el('h2', { style: { marginTop: '12px' } }, `${t('admin.approvedPeople')} (${others.length})`));
    if (others.length) root.appendChild(el('div', { class: 'grid-2' }, ...others.map(renderPersonCard)));
    else root.appendChild(emptyState({ title: 'No volunteers registered yet', subtitle: 'Share the portal link so scorers and organisers can register.' }));
  }

  load();
  return () => { destroyed = true; };
}
