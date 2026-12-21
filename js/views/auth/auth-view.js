/**
 * Authentication, In-App Browser Guard, Volunteer Registration & Profile view.
 */
import { el, clearNode, detectInAppBrowser, m3Icon } from '../../core/dom.js';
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
          type: 'button', class: 'btn filled',
          onClick: async () => {
            try { await navigator.clipboard.writeText(window.location.href); showSnackbar(t('app.copied')); }
            catch { showSnackbar(window.location.href); }
          }
        }, t('app.copy'))
      )
    ));
    return () => {};
  }

  if (!session.user) {
    const signInBtn = el('button', {
      type: 'button', class: 'btn filled lg',
      onClick: async () => {
        signInBtn.disabled = true;
        try { await signInWithGoogle(); }
        catch (err) { signInBtn.disabled = false; showSnackbar(err?.message || 'Sign-in cancelled or failed.'); }
      }
    }, t('auth.signInGoogle'));

    container.appendChild(el('section', { class: 'card elevated stack', style: { maxWidth: '520px', margin: '28px auto', textAlign: 'center' } },
      el('div', { style: { display: 'flex', justifyContent: 'center' } }, el('span', { class: 'badge success' }, t('home.freeBadge'))),
      el('h1', {}, t('auth.signIn')),
      el('p', { class: 'muted' }, 'Sign in with Google to create your own free tournament, apply as a scorer, or manage assigned events.'),
      el('div', { style: { display: 'flex', justifyContent: 'center', marginTop: '8px' } }, signInBtn)
    ));
    return () => {};
  }

  const roles = getUserRoles();
  const rolePills = [];
  if (roles.admin) rolePills.push(el('span', { class: 'badge success' }, 'Super Admin'));
  if (roles.organiser) rolePills.push(el('span', { class: 'badge completed' }, t('auth.roleOrganiser')));
  if (roles.scorer) rolePills.push(el('span', { class: 'badge upcoming' }, t('auth.roleScorer')));

  const workspaces = [
    el('a', { class: 'btn filled', href: '#/create' }, m3Icon('plus'), t('home.createTournament'))
  ];
  if (roles.admin) workspaces.push(el('a', { class: 'btn tonal', href: '#/admin/tournaments' }, t('admin.title')));
  if (roles.organiser) workspaces.push(el('a', { class: 'btn tonal', href: '#/organiser' }, t('org.title')));
  if (roles.scorer) workspaces.push(el('a', { class: 'btn tonal', href: '#/scorer' }, t('scorer.title')));

  const wrapper = el('div', { class: 'stack', style: { maxWidth: '640px', margin: '18px auto' } },
    el('section', { class: 'card elevated stack' },
      el('h1', {}, session.profile?.displayName || session.user.displayName || t('auth.profile')),
      rolePills.length ? el('div', { class: 'row' }, ...rolePills) : null,
      el('div', { class: 'btn-row' }, ...workspaces),
      el('div', { class: 'btn-row' },
        el('a', { class: 'btn outlined', href: '#/' }, t('nav.tournaments')),
        el('button', { type: 'button', class: 'btn text', onClick: async () => { await signOutUser(); navigate('#/'); } }, t('auth.signOut'))
      )
    )
  );

  // Optional global volunteer registration for non-admin users who haven't submitted a profile yet
  if (!roles.admin && !session.profile) {
    let selectedRole = 'scorer';
    const nameInput = el('input', { type: 'text', value: (session.user.displayName || '').slice(0, 40), maxLength: 40, required: true, placeholder: 'e.g. Priya Sharma' });
    const errEl = el('div', { class: 'err-msg' });
    const scBtn = el('button', { type: 'button', class: 'card interactive', style: { textAlign: 'left', borderWidth: '2px' }, onClick: () => selectRole('scorer') }, el('h3', {}, t('auth.roleScorer')), el('p', { class: 'muted' }, t('auth.roleScorerDesc')));
    const orBtn = el('button', { type: 'button', class: 'card interactive', style: { textAlign: 'left', borderWidth: '2px' }, onClick: () => selectRole('organiser') }, el('h3', {}, t('auth.roleOrganiser')), el('p', { class: 'muted' }, t('auth.roleOrganiserDesc')));
    const selectRole = (r) => {
      selectedRole = r;
      scBtn.style.borderColor = r === 'scorer' ? 'var(--md-primary)' : 'var(--md-outline-variant)';
      orBtn.style.borderColor = r === 'organiser' ? 'var(--md-primary)' : 'var(--md-outline-variant)';
    };
    selectRole('scorer');

    const submitBtn = el('button', { type: 'submit', class: 'btn tonal' }, t('auth.submitRequest'));
    wrapper.appendChild(el('form', {
      class: 'card stack',
      onSubmit: async (e) => {
        e.preventDefault();
        const dn = nameInput.value.trim();
        if (dn.length < 2) { errEl.textContent = 'Enter at least 2 characters.'; return; }
        submitBtn.disabled = true;
        try { await registerUserProfile({ displayName: dn, requestedRole: selectedRole }); showSnackbar(t('auth.waitingTitle')); }
        catch (err) { submitBtn.disabled = false; errEl.textContent = err?.message || 'Registration failed.'; }
      }
    },
      el('h2', {}, t('auth.registerTitle')),
      el('p', { class: 'muted' }, 'You can already create a free tournament above or apply as a scorer on any tournament page. Optionally request a platform-wide volunteer profile below:'),
      el('div', { class: 'grid-2' }, scBtn, orBtn),
      el('div', { class: 'field' }, el('label', {}, t('auth.displayName')), nameInput, errEl),
      submitBtn
    ));
  } else if (!roles.admin && session.profile && session.profile.status !== 'approved') {
    const st = session.profile.status;
    wrapper.appendChild(el('div', { class: 'card tonal stack-sm' },
      el('span', { class: `badge ${st === 'pending' ? 'warning' : 'error'}` }, st.toUpperCase()),
      el('strong', {}, st === 'pending' ? t('auth.waitingTitle') : (st === 'suspended' ? t('auth.suspendedTitle') : t('auth.rejectedTitle'))),
      el('p', { class: 'muted' }, st === 'pending' ? t('auth.waitingDesc') : t('auth.suspendedDesc'))
    ));
  }

  container.appendChild(wrapper);
  return () => {};
}
