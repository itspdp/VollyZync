/**
 * Super Admin Tournaments Control (v2.2)
 * - Pending Approval Queue (highlighted when opened from WhatsApp ?review=<tid>)
 * - Per-tournament Apply / Remove / Reset Edit Limit controls (unlimited or custom cap)
 * - Full clean Delete across pub, private, members, scorerRequests & userMemberships
 */
import { el, clearNode, randomId, isValidHttpsUrl, isValidImageRef, safeImg, m3Icon, buildWhatsappUrl, sanitizePhoneDigits } from '../../core/dom.js';
import { resolveImageRef } from '../../core/media.js';
import { t } from '../../core/i18n.js';
import { session, dbGet, dbUpdate } from '../../core/firebase.js';
import { DEFAULT_POINTS_SYSTEM } from '../../engine/engine.js';
import { openModal, confirmDialog, showSnackbar, emptyState, createImagePicker } from '../../core/ui.js';
import { invalidateColdCache } from '../../core/transport.js';
import { defaultLayoutSections } from '../organiser/create-tournament.js';
import { navigate } from '../../core/router.js';

export { defaultLayoutSections };

export function mountAdminTournaments(container, { autoCreate = false, reviewTid = '', siteSettings = {}, onSelectTid = null } = {}) {
  clearNode(container);
  let destroyed = false;
  let items = [];
  let metasMap = {};

  if (autoCreate) { navigate('#/create'); return () => {}; }

  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  const defaultMax = () => Number(siteSettings?.defaultMaxEdits || 5);

  async function load() {
    clearNode(root);
    root.appendChild(el('div', { class: 'skeleton', style: { height: '140px' } }));
    const raw = (await dbGet('pub/index')) || {};
    if (destroyed) return;
    items = Object.entries(raw).map(([id, v]) => ({ id, ...v }));
    const metaPairs = await Promise.all(items.map(async (it) => [it.id, await dbGet(`pub/${it.id}/meta`).catch(() => null)]));
    if (destroyed) return;
    metasMap = Object.fromEntries(metaPairs);
    render();
  }

  async function approveTournament(item) {
    const cap = defaultMax();
    await dbUpdate({
      [`pub/${item.id}/meta/approved`]: true,
      [`pub/${item.id}/meta/status`]: 'upcoming',
      [`pub/${item.id}/meta/editCount`]: 0,
      [`pub/${item.id}/meta/maxEdits`]: cap,
      [`pub/${item.id}/meta/editLimitDisabled`]: false,
      [`pub/index/${item.id}/approved`]: true,
      [`pub/index/${item.id}/status`]: 'upcoming'
    });
    invalidateColdCache(`pub/${item.id}`);
    invalidateColdCache('pub/index');
    showSnackbar(`"${item.name}" approved and published!`);
    load();
  }

  async function resetEdits(item) {
    await dbUpdate({ [`pub/${item.id}/meta/editCount`]: 0 });
    invalidateColdCache(`pub/${item.id}`);
    showSnackbar(`Reset info edits to 0 for "${item.name}".`);
    load();
  }

  async function toggleTournamentLimit(item, currentlyDisabled) {
    const nextDisabled = !currentlyDisabled;
    const updates = { [`pub/${item.id}/meta/editLimitDisabled`]: nextDisabled };
    if (!nextDisabled && !metasMap[item.id]?.maxEdits) updates[`pub/${item.id}/meta/maxEdits`] = defaultMax();
    await dbUpdate(updates);
    invalidateColdCache(`pub/${item.id}`);
    showSnackbar(nextDisabled ? `"${item.name}" now has UNLIMITED edits.` : `Edit limit re-enabled for "${item.name}".`);
    load();
  }

  async function openEditModal(tid) {
    const [meta, shareObj] = await Promise.all([
      dbGet(`pub/${tid}/meta`),
      dbGet(`private/${tid}/shareUrl`).catch(() => null)
    ]);
    if (!meta) return;

    let nextPosterRef = meta.posterRef || '';
    let nextThumbRef = meta.thumbRef || '';

    const nameIn = el('input', { type: 'text', value: meta.name || '', maxLength: 80 });
    const statusSel = el('select', {}, ...['pending_approval', 'draft', 'upcoming', 'live', 'completed', 'archived'].map((st) =>
      el('option', { value: st, selected: meta.status === st }, st.toUpperCase())
    ));
    const approvedSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(meta.approved !== false) });
    const limitDisabledSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: Boolean(meta.editLimitDisabled) });
    const useGroupsSw = el('input', { type: 'checkbox', class: 'm3-switch', checked: meta.useGroups !== false });
    const editCountIn = el('input', { type: 'number', min: '0', max: '99', value: String(meta.editCount || 0) });
    const maxEditsIn = el('input', { type: 'number', min: '1', max: '99', value: String(meta.maxEdits || defaultMax()) });
    const descIn = el('textarea', { rows: 4, maxLength: 1000, value: meta.description || meta.aboutEn || '' });
    const venueIn = el('input', { type: 'text', value: meta.venue || '' });
    const mapIn = el('input', { type: 'url', value: meta.mapUrl || '', placeholder: 'https://maps.google.com/...' });
    const startIn = el('input', { type: 'date', value: meta.startDate || '' });
    const endIn = el('input', { type: 'date', value: meta.endDate || '' });
    const courtsIn = el('input', { type: 'text', value: (meta.courts || ['1']).join(', ') });
    const colIn = el('input', { type: 'color', value: meta.accentColor || '#1B6B52', style: { width: '64px', height: '44px', padding: '2px' } });
    const shareIn = el('input', { type: 'url', value: shareObj?.url || '', placeholder: 'https://yourblog.blogspot.com/...' });
    const psSel = el('select', {},
      el('option', { value: 'volleyball3210', selected: meta.pointsSystem?.mode !== 'simple2' }, 'Volleyball 3-2-1-0'),
      el('option', { value: 'simple2', selected: meta.pointsSystem?.mode === 'simple2' }, 'Simple Win 2 / Loss 0')
    );

    const contacts = Array.isArray(meta.contacts) && meta.contacts.length === 3
      ? meta.contacts
      : [{ role: 'whatsapp', name: '', phone: '' }, { role: 'committee', name: '', phone: '' }, { role: 'committee', name: '', phone: '' }];
    const cInputs = contacts.map((c, idx) => ({
      role: idx === 0 ? 'whatsapp' : 'committee',
      nIn: el('input', { type: 'text', maxLength: 50, value: c.name || '' }),
      pIn: el('input', { type: 'text', maxLength: 18, value: c.phone || '' })
    }));

    const posterPicker = createImagePicker({
      tid, value: nextPosterRef, policyKey: 'poster',
      label: t('create.posterLabel'),
      onChange: (ref, thb) => { nextPosterRef = ref; nextThumbRef = thb || ref; }
    });

    const body = el('div', { class: 'stack-sm' },
      el('div', { class: 'field' }, el('label', {}, 'Name'), nameIn),
      el('div', { class: 'field' }, el('label', {}, 'Status'), statusSel),
      el('div', { class: 'switch-row' }, el('span', { class: 'label' }, 'Approved (Visible Publicly)'), approvedSw),
      el('div', { class: 'switch-row' }, el('span', { class: 'label' }, 'Disable Info Edit Limit (Unlimited for this tournament)'), limitDisabledSw),
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, 'Edits Used'), editCountIn),
        el('div', { class: 'field' }, el('label', {}, 'Max Info Edits'), maxEditsIn)
      ),
      el('div', { class: 'switch-row' }, el('span', { class: 'label' }, 'Use Groups / Pools'), useGroupsSw),
      el('div', { class: 'field' }, el('label', {}, 'Description (max 1000 chars)'), descIn),
      el('div', { class: 'field' }, el('label', {}, 'Public Score Link (Blogger URL — members-only)'), shareIn),
      posterPicker.node,
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, 'Start Date'), startIn),
        el('div', { class: 'field' }, el('label', {}, 'End Date'), endIn)
      ),
      el('div', { class: 'field' }, el('label', {}, 'Venue'), venueIn),
      el('div', { class: 'field' }, el('label', {}, 'Map URL (https://)'), mapIn),
      el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, 'Courts'), courtsIn),
        el('div', { class: 'field' }, el('label', {}, 'Accent Colour'), colIn)
      ),
      el('div', { class: 'field' }, el('label', {}, 'Points System'), psSel),
      el('strong', {}, '3 Committee Contacts (Public)'),
      ...cInputs.map(({ nIn, pIn }, i) => el('div', { class: 'grid-2' },
        el('div', { class: 'field' }, el('label', {}, i === 0 ? 'Primary WhatsApp Name' : `Member ${i + 1} Name`), nIn),
        el('div', { class: 'field' }, el('label', {}, i === 0 ? 'Primary WhatsApp Phone' : `Member ${i + 1} Phone`), pIn)
      ))
    );

    openModal({
      title: `Edit: ${meta.name}`,
      body,
      actions: [
        { label: t('app.cancel'), variant: 'text', onClick: (d) => d.close() },
        {
          label: t('app.save'), variant: 'filled',
          onClick: async (d) => {
            if (!isValidHttpsUrl(mapIn.value) || !isValidHttpsUrl(shareIn.value) || !isValidImageRef(nextPosterRef)) {
              showSnackbar('URLs must start with https://');
              return;
            }
            const courts = courtsIn.value.split(',').map((s) => s.trim()).filter(Boolean);
            if (!courts.length) courts.push('1');
            const updatedContacts = cInputs.map(({ role, nIn, pIn }) => ({ role, name: nIn.value.trim(), phone: pIn.value.trim() }));
            const ownerUid = meta.ownerUid || session.user?.uid || 'admin';
            const updatedMeta = {
              ...meta,
              ownerUid,
              name: nameIn.value.trim(),
              status: statusSel.value,
              approved: approvedSw.checked,
              editLimitDisabled: limitDisabledSw.checked,
              editCount: Math.max(0, parseInt(editCountIn.value, 10) || 0),
              maxEdits: Math.max(1, parseInt(maxEditsIn.value, 10) || defaultMax()),
              useGroups: useGroupsSw.checked,
              description: descIn.value.trim().slice(0, 1000),
              aboutEn: descIn.value.trim().slice(0, 1000),
              contacts: updatedContacts,
              posterRef: nextPosterRef,
              thumbRef: nextThumbRef,
              startDate: startIn.value,
              endDate: endIn.value,
              venue: venueIn.value.trim(),
              mapUrl: mapIn.value.trim(),
              courts,
              accentColor: colIn.value,
              pointsSystem: { ...(meta.pointsSystem || DEFAULT_POINTS_SYSTEM), mode: psSel.value }
            };
            const datesStr = [startIn.value, endIn.value].filter(Boolean).join(' – ');
            try {
            await dbUpdate({
              [`pub/${tid}/meta`]: updatedMeta,
              [`pub/index/${tid}`]: {
                slug: meta.slug, name: updatedMeta.name, dates: datesStr, venue: updatedMeta.venue,
                status: updatedMeta.status, approved: updatedMeta.approved, ownerUid,
                accentColor: updatedMeta.accentColor, posterRef: nextPosterRef, thumbRef: nextThumbRef,
                activeCourts: courts.length
              },
              [`private/${tid}/shareUrl`]: { url: shareIn.value.trim(), updatedAt: Date.now() }
            });
            invalidateColdCache(`pub/${tid}`);
            invalidateColdCache('pub/index');
            showSnackbar(t('app.saved'));
            d.close();
            load();
            } catch (err) { showSnackbar(err?.message || 'Could not save tournament.'); }
          }
        }
      ]
    });
  }

  async function duplicateTournament(srcTid) {
    const [meta, layout] = await Promise.all([dbGet(`pub/${srcTid}/meta`), dbGet(`pub/${srcTid}/layout`)]);
    if (!meta) return;
    const newTid = randomId('t');
    const newSlug = `${meta.slug}-copy-${Math.random().toString(36).slice(2, 5)}`;
    const newName = `${meta.name} (Copy)`;
    const ownerUid = meta.ownerUid || session.user?.uid || 'admin';
    const clonedMeta = { ...meta, ownerUid, name: newName, slug: newSlug, status: 'draft', approved: false, editCount: 0, editLimitDisabled: false, posterRef: '', thumbRef: '' };
    await dbUpdate({
      [`pub/slugs/${newSlug}`]: newTid,
      [`pub/index/${newTid}`]: {
        slug: newSlug, name: newName, dates: '', venue: meta.venue || '',
        status: 'draft', approved: false, ownerUid,
        accentColor: meta.accentColor || '#1B6B52', posterRef: '', thumbRef: '',
        activeCourts: (meta.courts || ['1']).length
      },
      [`pub/${newTid}/meta`]: clonedMeta,
      [`pub/${newTid}/layout`]: layout || { sections: defaultLayoutSections() }
    });
    showSnackbar('Tournament duplicated as Draft.');
    load();
  }

  async function deleteTournament(item) {
    const ok = await confirmDialog({
      title: `Delete "${item.name}"?`,
      message: t('admin.deleteConfirmPrompt', { slug: item.slug }),
      confirmLabel: t('app.delete'),
      danger: true,
      requireTypedText: item.slug
    });
    if (!ok) return;

    const members = (await dbGet(`members/${item.id}`).catch(() => null)) || {};
    const updates = {
      [`pub/index/${item.id}`]: null,
      [`pub/slugs/${item.slug}`]: null,
      [`pub/${item.id}`]: null,
      [`private/${item.id}`]: null,
      [`members/${item.id}`]: null,
      [`scorerRequests/${item.id}`]: null
    };
    for (const uid of Object.keys(members)) updates[`userMemberships/${uid}/${item.id}`] = null;
    if (item.ownerUid) updates[`userMemberships/${item.ownerUid}/${item.id}`] = null;

    await dbUpdate(updates);
    invalidateColdCache('pub/index');
    invalidateColdCache(`pub/${item.id}`);
    showSnackbar('Tournament deleted.');
    load();
  }

  function renderTournamentCard(item, isPending = false) {
    const meta = metasMap[item.id] || {};
    const isHighlighted = reviewTid && reviewTid === item.id;
    const isUnlimited = siteSettings?.editLimitEnabled === false || Boolean(meta.editLimitDisabled);
    const cap = Number(meta.maxEdits || defaultMax());
    const used = Number(meta.editCount || 0);

    const posterSlot = el('div');
    const refToLoad = item.thumbRef || item.posterRef;
    if (refToLoad) {
      resolveImageRef(item.id, refToLoad).then((src) => {
        if (destroyed || !src) return;
        const img = safeImg(src, { alt: item.name, className: 'tourney-card-poster' });
        if (img) posterSlot.appendChild(img);
      });
    }

    const primaryContact = Array.isArray(meta.contacts) ? meta.contacts[0] : null;
    const waContactHref = primaryContact?.phone && sanitizePhoneDigits(primaryContact.phone).length >= 10
      ? buildWhatsappUrl(primaryContact.phone, `Hello ${primaryContact.name}, your tournament "${item.name}" on VollyZync has been reviewed!`)
      : '';

    return el('article', {
      class: `card stack-sm ${isHighlighted ? 'elevated' : ''}`,
      style: {
        borderTop: `5px solid ${item.accentColor || 'var(--md-primary)'}`,
        outline: isHighlighted ? '3px solid var(--md-primary)' : 'none'
      }
    },
      posterSlot,
      el('div', { class: 'row-between' },
        el('span', { class: `badge ${isPending ? 'warning' : item.status}` }, isPending ? 'PENDING APPROVAL' : item.status.toUpperCase()),
        el('span', { class: 'label muted' }, isUnlimited ? `/${item.slug} · Unlimited` : `/${item.slug} · Edits ${used}/${cap}`)
      ),
      el('h3', {}, item.name),
      item.venue ? el('p', { class: 'muted' }, item.venue) : null,
      primaryContact ? el('p', { class: 'label muted' }, `Organiser: ${primaryContact.name} (${primaryContact.phone})`) : null,
      el('div', { class: 'btn-row' },
        isPending ? el('button', { type: 'button', class: 'btn filled sm', onClick: () => approveTournament(item) }, t('admin.approveTourney')) : null,
        !isPending ? el('button', {
          type: 'button', class: 'btn outlined sm',
          onClick: () => toggleTournamentLimit(item, Boolean(meta.editLimitDisabled))
        }, meta.editLimitDisabled ? t('admin.applyLimitOne') : t('admin.removeLimitOne')) : null,
        (!isPending && used > 0) ? el('button', { type: 'button', class: 'btn tonal sm', onClick: () => resetEdits(item) }, t('admin.resetEdits')) : null,
        el('button', { type: 'button', class: 'btn tonal sm', onClick: () => openEditModal(item.id) }, t('app.edit')),
        el('a', { class: 'btn outlined sm', href: `#/t/${encodeURIComponent(item.slug)}` }, 'View'),
        waContactHref ? el('a', { class: 'btn whatsapp sm', href: waContactHref, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp') : null,
        el('button', { type: 'button', class: 'btn outlined sm', onClick: () => duplicateTournament(item.id) }, 'Duplicate'),
        el('button', { type: 'button', class: 'btn danger-tonal sm', onClick: () => deleteTournament(item) }, t('app.delete'))
      )
    );
  }

  function render() {
    clearNode(root);
    root.appendChild(el('div', { class: 'row-between' },
      el('h2', {}, t('nav.tournaments')),
      el('a', { class: 'btn filled sm', href: '#/create' }, m3Icon('plus'), t('admin.newTournament'))
    ));

    const pending = items.filter((i) => i.status === 'pending_approval' || i.approved === false);
    const active = items.filter((i) => i.status !== 'pending_approval' && i.approved !== false);

    if (pending.length) {
      root.append(
        el('h2', {}, `${t('admin.pendingTourneys')} (${pending.length})`),
        el('div', { class: 'grid-2' }, ...pending.map((it) => renderTournamentCard(it, true)))
      );
    }

    if (!active.length && !pending.length) {
      root.appendChild(emptyState({
        title: 'No tournaments created yet',
        subtitle: 'Create a tournament or approve submissions from organisers.',
        actionLabel: t('admin.newTournament'),
        onAction: () => navigate('#/create')
      }));
      return;
    }

    if (active.length) {
      root.append(
        el('h2', { style: { marginTop: '6px' } }, `Approved Tournaments (${active.length})`),
        el('div', { class: 'grid-2' }, ...active.map((it) => renderTournamentCard(it, false)))
      );
    }
  }

  load();
  return () => { destroyed = true; };
}
