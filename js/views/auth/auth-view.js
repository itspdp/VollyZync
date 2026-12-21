/**
 * Authentication, In-App Browser Guard, Volunteer Registration,
 * Waiting-for-Approval (live auto-redirect on approval) & Profile view.
 */
import { el, clearNode, detectInAppBrowser } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { session, getUserRoles, signInWithGoogle, registerUserProfile, signOutUser } from '../../core/firebase.js';
import { showSnackbar } from '../../core/ui.js';
import { navigate } from '../../core/router.js';

export function mountAuthView(container) {
  clearNode(container);

  if (detectInAppBrowser()) {
    container.appendChild(el('section', { class: 'card elevated stack', style: { maxWidth: '560px', margin: '24px auto' } },
      el('div', { class: 'badge warning' }, 'Browser Notice'),
      el('h1', {}, t('auth.inAppTitle')),
      el('p', {}, t('auth.inAppBody')),
      el('div', { class: 'btn-row' },
        el('button', {
          type: 'button',
          class: 'btn filled',
          onClick: async () => {
            try {
              await navigator.clipboard.writeText(window.location.href);
              showSnackbar(t('app.copied'));
            } catch {
              showSnackbar(window.location.href);
            }
          }
        }, t('app.copy'))
      )
    ));
    return () => {};
  }

  if (!session.user) {
    const signInBtn = el('button', {
      type: 'button',
      class: 'btn filled lg',
      onClick: async () => {
        signInBtn.disabled = true;
        try {
          await signInWithGoogle();
        } catch (err) {
          signInBtn.disabled = false;
          showSnackbar(err?.message || 'Sign-in cancelled or failed.');
        }
      }
    }, t('auth.signInGoogle'));

    container.appendChild(el('section', { class: 'card elevated stack', style: { maxWidth: '520px', margin: '28px auto', textAlign: 'center' } },
      el('h1', {}, t('auth.signIn')),
      el('p', { class: 'muted' }, t('auth.registerDesc')),
      el('div', { style: { display: 'flex', justifyContent: 'center', marginTop: '8px' } }, signInBtn)
    ));
    return () => {};
  }

  const roles = getUserRoles();
  if (roles.admin || session.profile?.status === 'approved') {
    const rolePills = [];
    if (roles.admin) rolePills.push(el('span', { class: 'badge success' }, 'Admin'));
    if (roles.scorer) rolePills.push(el('span', { class: 'badge upcoming' }, t('auth.roleScorer')));
    if (roles.organiser) rolePills.push(el('span', { class: 'badge completed' }, t('auth.roleOrganiser')));

    const workspaces = [];
    if (roles.admin) workspaces.push(el('a', { class: 'btn filled', href: '#/admin/tournaments' }, t('admin.title')));
    if (roles.scorer) workspaces.push(el('a', { class: 'btn tonal', href: '#/scorer' }, t('scorer.title')));
    if (roles.organiser) workspaces.push(el('a', { class: 'btn tonal', href: '#/organiser' }, t('org.title')));

    container.appendChild(el('section', { class: 'card elevated stack', style: { maxWidth: '600px', margin: '20px auto' } },
      el('h1', {}, session.profile?.displayName || session.user.displayName || t('auth.profile')),
      el('div', { class: 'row' }, ...rolePills),
      el('div', { class: 'btn-row' }, ...workspaces),
      el('div', { class: 'btn-row' },
        el('a', { class: 'btn outlined', href: '#/' }, t('nav.tournaments')),
        el('button', {
          type: 'button',
          class: 'btn text',
          onClick: async () => { await signOutUser(); navigate('#/'); }
        }, t('auth.signOut'))
      )
    ));
    return () => {};
  }

  if (session.profile) {
    const st = session.profile.status;
    let title = t('auth.waitingTitle');
    let desc = t('auth.waitingDesc');
    let badgeClass = 'warning';
    if (st === 'suspended') { title = t('auth.suspendedTitle'); desc = t('auth.suspendedDesc'); badgeClass = 'error'; }
    if (st === 'rejected') { title = t('auth.rejectedTitle'); desc = t('auth.rejectedDesc'); badgeClass = 'error'; }

    container.appendChild(el('section', { class: 'card elevated stack', style: { maxWidth: '560px', margin: '24px auto', textAlign: 'center' } },
      el('div', { style: { display: 'flex', justifyContent: 'center' } }, el('span', { class: `badge ${badgeClass}` }, st.toUpperCase())),
      el('h1', {}, title),
      el('p', { class: 'muted' }, desc),
      el('p', {}, el('strong', {}, session.profile.displayName), ' — ', session.profile.requestedRole),
      el('div', { class: 'btn-row', style: { justifyContent: 'center' } },
        el('a', { class: 'btn tonal', href: '#/' }, t('nav.tournaments'))
      )
    ));
    return () => {};
  }

  let selectedRole = 'scorer';
  const nameInput = el('input', {
    type: 'text',
    value: (session.user.displayName || '').slice(0, 40),
    maxLength: 40,
    required: true,
    placeholder: 'e.g. Priya Sharma'
  });
  const errEl = el('div', { class: 'err-msg' });

  const scorerCard = el('button', {
    type: 'button',
    class: 'card interactive',
    style: { textAlign: 'left', borderWidth: '2px' },
    onClick: () => selectRole('scorer')
  }, el('h3', {}, t('auth.roleScorer')), el('p', { class: 'muted' }, t('auth.roleScorerDesc')));

  const orgCard = el('button', {
    type: 'button',
    class: 'card interactive',
    style: { textAlign: 'left', borderWidth: '2px' },
    onClick: () => selectRole('organiser')
  }, el('h3', {}, t('auth.roleOrganiser')), el('p', { class: 'muted' }, t('auth.roleOrganiserDesc')));

  const selectRole = (r) => {
    selectedRole = r;
    scorerCard.style.borderColor = r === 'scorer' ? 'var(--md-primary)' : 'var(--md-outline-variant)';
    orgCard.style.borderColor = r === 'organiser' ? 'var(--md-primary)' : 'var(--md-outline-variant)';
  };
  selectRole('scorer');

  const submitBtn = el('button', { type: 'submit', class: 'btn filled lg' }, t('auth.submitRequest'));
  const form = el('form', {
    class: 'card elevated stack',
    style: { maxWidth: '640px', margin: '20px auto' },
    onSubmit: async (e) => {
      e.preventDefault();
      const dn = nameInput.value.trim();
      if (dn.length < 2) {
        errEl.textContent = 'Enter at least 2 characters.';
        nameInput.setAttribute('aria-invalid', 'true');
        return;
      }
      errEl.textContent = '';
      submitBtn.disabled = true;
      try {
        await registerUserProfile({ displayName: dn, requestedRole: selectedRole });
        showSnackbar(t('auth.waitingTitle'));
      } catch (err) {
        submitBtn.disabled = false;
        errEl.textContent = err?.message || 'Registration failed.';
      }
    }
  },
    el('h1', {}, t('auth.registerTitle')),
    el('p', { class: 'muted' }, t('auth.registerDesc')),
    el('div', { class: 'grid-2' }, scorerCard, orgCard),
    el('div', { class: 'field' }, el('label', {}, t('auth.displayName')), nameInput, errEl),
    submitBtn
  );

  container.appendChild(form);
  return () => {};
}
