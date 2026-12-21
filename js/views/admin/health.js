/**
 * Admin System Health Check, Quota Guidance & Temporary Media Cleanup (Section 6.5 & 9).
 */
import { el, clearNode } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { getFirebaseConfig, getSiteConfig, session, dbGet } from '../../core/firebase.js';
import { purgeExpiredMedia } from '../../core/media.js';
import { showSnackbar } from '../../core/ui.js';

export function mountAdminHealth(container) {
  clearNode(container);
  const root = el('div', { class: 'stack' });
  container.appendChild(root);

  (async () => {
    const fb = getFirebaseConfig() || {};
    const st = getSiteConfig() || {};
    const checks = [];

    checks.push({
      name: 'Firebase Config Loaded',
      ok: Boolean(fb.apiKey && fb.databaseURL && fb.projectId),
      detail: fb.databaseURL || 'Missing databaseURL in firebase-config.json'
    });

    const host = window.location.hostname;
    const isLocal = host === 'localhost' || host === '127.0.0.1';
    checks.push({
      name: 'Authorized Auth Domain Check',
      ok: true,
      detail: `Current host: ${host}. Ensure "${host}" is listed under Firebase Console -> Authentication -> Settings -> Authorized domains${isLocal ? ' (localhost is allowed by default)' : ''}.`
    });

    checks.push({
      name: 'Admin Bootstrap UID Match',
      ok: Boolean(session.isAdmin),
      detail: `Signed-in UID: ${session.user?.uid || 'none'} | Bootstrap UID: ${st.adminBootstrapUid || 'unset'}`
    });

    let rtdbOk = false;
    let rtdbMsg = '';
    try {
      const s = await dbGet('site/settings');
      rtdbOk = true;
      rtdbMsg = s ? 'Connected and reading /site/settings.' : 'Connected (using default settings until saved).';
    } catch (e) {
      rtdbMsg = e?.message || 'Permission or network failure.';
    }
    checks.push({ name: 'RTDB Connectivity & Rules Read', ok: rtdbOk, detail: rtdbMsg });

    const purgeBtn = el('button', {
      type: 'button',
      class: 'btn tonal',
      onClick: async () => {
        purgeBtn.disabled = true;
        try {
          const idx = (await dbGet('pub/index')) || {};
          let removed = 0;
          for (const tid of Object.keys(idx)) {
            removed += await purgeExpiredMedia(tid, { includePosters: true });
          }
          showSnackbar(removed > 0 ? `Cleaned up ${removed} expired image(s).` : 'No expired images found.');
        } finally {
          purgeBtn.disabled = false;
        }
      }
    }, 'Purge All Expired Temp Images Now');

    root.append(
      el('h2', {}, t('nav.health')),
      el('div', { class: 'stack-sm' }, ...checks.map((c) => el('div', { class: 'card row-between' },
        el('div', {},
          el('strong', {}, c.name),
          el('div', { class: 'label muted' }, c.detail)
        ),
        el('span', { class: `badge ${c.ok ? 'success' : 'error'}` }, c.ok ? 'OK' : 'ACTION NEEDED')
      ))),
      el('div', { class: 'card tonal stack-sm' },
        el('h3', {}, 'Temporary Media Auto-Expiry Maintenance'),
        el('p', {}, 'Promo images (< 500 KB) expire automatically after 24 hours; Tournament Posters (<= 5 MB) expire after 10 days. Public views hide expired images instantly and Admin/Organiser sessions purge them from RTDB.'),
        el('div', {}, purgeBtn)
      ),
      el('div', { class: 'card tonal stack-sm' },
        el('h3', {}, 'Spark Plan Quota Playbook (200–700 Viewers)'),
        el('p', {}, '1. Keep Viewer Transport Mode on "Spark-Safe Hybrid" so public viewers poll over REST while Scorers and OBS Overlays stay safely inside Spark’s 100-connection WebSocket limit.'),
        el('p', {}, '2. Monitor Firebase Console -> Realtime Database -> Usage during multi-day events. If monthly download approaches 80% of 10 GB, raise the Live Polling Interval in Site Settings from 5000ms to 8000–10000ms.'),
        el('p', {}, '3. Keep Tournament Posters compressed and remove unused promo banners so cold page loads stay tiny.')
      )
    );
  })();

  return () => {};
}
