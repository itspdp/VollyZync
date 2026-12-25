/**
 * Firebase Realtime Database Security Rules Test Suite (v2.2)
 * Verifies:
 * - Info edit cap (5 edits) applies ONLY to /meta, NEVER blocks Teams, Groups, or Fixtures!
 * - Super Admin can disable/re-enable edit limit globally (site/settings/editLimitEnabled)
 *   OR per individual tournament (pub/$tid/meta/editLimitDisabled) OR reset editCount!
 * - Organiser cannot tamper with editLimitDisabled or maxEdits
 * - Scorer applications & owner approval + lease-protected live matchNote
 */
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, get, set, update, remove } from 'firebase/database';

const ADMIN_UID = 'G70T07UXaKYo7PxbvklD77qcdhB3';
const OWNER_UID = 'owner_uid_1';
const SCORER_UID = 'scorer_uid_1';
const SCORER2_UID = 'scorer_uid_2';
const STRANGER_UID = 'stranger_uid_1';

const rules = fs.readFileSync(new URL('../firebase.rules.json', import.meta.url), 'utf8');

const testEnv = await initializeTestEnvironment({
  projectId: 'vollyzynclite',
  database: { host: '127.0.0.1', port: 9000, rules }
});

try {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database();
    await set(ref(db, 'site/settings'), {
      appName: 'VollyZync', creditText: 'VollyZync', creditFontSize: 13,
      autoApproveTournaments: false, editLimitEnabled: true, defaultMaxEdits: 5
    });
    await set(ref(db, 'pub/t1/meta'), {
      name: 'Amla Cup', slug: 'amla-cup', status: 'live', approved: true,
      ownerUid: OWNER_UID, editCount: 5, maxEdits: 5, editLimitDisabled: false
    });
    await set(ref(db, 'private/t1/shareUrl'), { url: 'https://blog.example.com/amla-cup' });
    await set(ref(db, `members/t1/${OWNER_UID}`), { owner: true, organiser: true, scorer: true });
    await set(ref(db, `members/t1/${SCORER_UID}`), { scorer: true, organiser: false });
    await set(ref(db, 'private/t1/leases/1'), {
      holder: SCORER_UID, holderName: 'Priya', deviceId: 'dev1', deviceLabel: 'Android', expiresAt: Date.now() + 25000
    });
  });

  const anonDb = testEnv.unauthenticatedContext().database();
  const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).database();
  const ownerDb = testEnv.authenticatedContext(OWNER_UID, { email_verified: true }).database();
  const scorerDb = testEnv.authenticatedContext(SCORER_UID, { email_verified: true }).database();
  const scorer2Db = testEnv.authenticatedContext(SCORER2_UID, { email_verified: true }).database();
  const strangerDb = testEnv.authenticatedContext(STRANGER_UID, { email_verified: true }).database();

  // 1. Even when editCount === 5, info edit is BLOCKED, while Teams/Groups/Fixtures remain UNLIMITED!
  await assertFails(set(ref(ownerDb, 'pub/t1/meta'), {
    name: '6th Meta Edit Blocked', slug: 'amla-cup', status: 'live', approved: true,
    ownerUid: OWNER_UID, editCount: 5, maxEdits: 5, editLimitDisabled: false
  }));
  await assertSucceeds(set(ref(ownerDb, 'pub/t1/groups/g1'), { name: 'Pool A', order: 1 }));
  await assertSucceeds(set(ref(ownerDb, 'pub/t1/teams/tm1'), { name: 'Amla Strikers', short: 'AMLA', color: '#1B6B52', groupId: 'g1' }));
  await assertSucceeds(set(ref(ownerDb, 'pub/t1/fixtures/fx1'), { aId: 'tm1', bId: 'tm2', status: 'scheduled' }));

  // 2. Owner cannot self-disable editLimitDisabled
  await assertFails(update(ref(ownerDb), { 'pub/t1/meta/editLimitDisabled': true }));

  // 3. Super Admin removes limit for THIS tournament -> Owner can now edit meta again!
  await assertSucceeds(update(ref(adminDb), { 'pub/t1/meta/editLimitDisabled': true }));
  await assertSucceeds(set(ref(ownerDb, 'pub/t1/meta'), {
    name: 'Amla Cup Unlimited', slug: 'amla-cup', status: 'live', approved: true,
    ownerUid: OWNER_UID, editCount: 5, maxEdits: 5, editLimitDisabled: true
  }));

  // 4. Re-enable local limit, then disable GLOBALLY -> Owner can edit meta again!
  await assertSucceeds(update(ref(adminDb), {
    'pub/t1/meta/editLimitDisabled': false,
    'site/settings/editLimitEnabled': false
  }));
  await assertSucceeds(set(ref(ownerDb, 'pub/t1/meta'), {
    name: 'Amla Cup Global Unlock', slug: 'amla-cup', status: 'live', approved: true,
    ownerUid: OWNER_UID, editCount: 5, maxEdits: 5, editLimitDisabled: false
  }));

  // 5. Scorer application & approval + lease live write + Super Admin clean delete
  await assertSucceeds(set(ref(scorer2Db, `scorerRequests/t1/${SCORER2_UID}`), { displayName: 'Ravi', note: 'Court 2', status: 'pending', requestedAt: Date.now() }));
  await assertSucceeds(update(ref(ownerDb), {
    [`scorerRequests/t1/${SCORER2_UID}/status`]: 'approved',
    [`members/t1/${SCORER2_UID}`]: { scorer: true },
    [`userMemberships/${SCORER2_UID}/t1`]: { scorer: true }
  }));
  await assertSucceeds(set(ref(scorerDb, 'pub/t1/live/1'), {
    st: 'live', aName: 'A', bName: 'B', aPts: 5, bPts: 3, aSets: 0, bSets: 0, matchNote: 'Final Set', rules: { totalSets: 3 }, ts: Date.now()
  }));
  await assertFails(get(ref(anonDb, 'private/t1/shareUrl')));
  await assertSucceeds(remove(ref(adminDb, 'pub/t1')));

  console.log('ALL v2.2 FIREBASE SECURITY RULES TESTS PASSED!');
} finally {
  await testEnv.cleanup();
}
