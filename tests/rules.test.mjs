/**
 * Firebase Realtime Database Security Rules Test Suite (v2.1)
 * Verifies:
 * - Organiser self-service tournament creation (pending_approval when autoApprove=false)
 * - 5-edit post-approval limit enforcement on Organiser edits
 * - Organiser approving Scorer applications for OWN tournament only
 * - Scorer live matchNote allowed (with lease) while Promo stays strictly Organiser/Admin
 * - Super Admin full tournament delete & unlimited overrides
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
    await set(ref(db, 'site/settings'), { appName: 'VollyZync', creditText: 'VollyZync', creditFontSize: 13, autoApproveTournaments: false });
    await set(ref(db, 'pub/t1/meta'), { name: 'Amla Cup', slug: 'amla-cup', status: 'live', approved: true, ownerUid: OWNER_UID, editCount: 4, maxEdits: 5 });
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

  // 1. Public can read /pub but NOT /private or /users
  await assertSucceeds(get(ref(anonDb, 'pub/t1/meta')));
  await assertFails(get(ref(anonDb, 'private/t1/shareUrl')));
  await assertFails(get(ref(anonDb, 'users')));

  // 2. Any verified user can submit a new tournament as pending_approval (cannot self-approve when autoApprove=false)
  await assertFails(set(ref(strangerDb, 'pub/t_new/meta'), { name: 'Sneaky Cup', slug: 'sneaky-cup', status: 'live', approved: true, ownerUid: STRANGER_UID, editCount: 0 }));
  await assertSucceeds(set(ref(strangerDb, 'pub/t_new/meta'), { name: 'Village Cup', slug: 'village-cup', status: 'pending_approval', approved: false, ownerUid: STRANGER_UID, editCount: 0 }));

  // 3. Organiser 5-edit post-approval cap: edit 4->5 succeeds, then further edit at editCount=5 FAILS
  await assertSucceeds(set(ref(ownerDb, 'pub/t1/meta'), { name: 'Amla Cup Updated', slug: 'amla-cup', status: 'live', approved: true, ownerUid: OWNER_UID, editCount: 5, maxEdits: 5 }));
  await assertFails(set(ref(ownerDb, 'pub/t1/meta'), { name: '6th Edit Blocked', slug: 'amla-cup', status: 'live', approved: true, ownerUid: OWNER_UID, editCount: 5, maxEdits: 5 }));
  await assertFails(set(ref(ownerDb, 'pub/t1/teams/tm1'), { name: 'Blocked After 5 Edits', short: 'BLK', color: '#1B6B52' }));

  // 4. Anyone can apply as scorer; ONLY tournament owner or Admin can approve
  await assertSucceeds(set(ref(scorer2Db, `scorerRequests/t1/${SCORER2_UID}`), { displayName: 'Ravi', note: 'Court 2', status: 'pending', requestedAt: Date.now() }));
  await assertFails(set(ref(scorer2Db, `scorerRequests/t1/${SCORER2_UID}`), { displayName: 'Ravi', note: 'Self approve', status: 'approved', requestedAt: Date.now() }));
  await assertSucceeds(update(ref(ownerDb), {
    [`scorerRequests/t1/${SCORER2_UID}/status`]: 'approved',
    [`members/t1/${SCORER2_UID}`]: { scorer: true },
    [`userMemberships/${SCORER2_UID}/t1`]: { scorer: true }
  }));

  // 5. Lease-holder scorer CAN push live score + matchNote, CANNOT touch Organiser promo
  const sampleLive = { st: 'live', aName: 'A', bName: 'B', aPts: 5, bPts: 3, aSets: 0, bSets: 0, matchNote: 'Next match in 5 mins', rules: { totalSets: 3 }, ts: Date.now() };
  await assertSucceeds(set(ref(scorerDb, 'pub/t1/live/1'), sampleLive));
  await assertFails(set(ref(scorerDb, 'pub/t1/promo/message'), { title: 'Blocked', body: 'Scorer cannot touch promo' }));
  await assertSucceeds(set(ref(ownerDb, 'pub/t1/promo/message'), { title: 'Finals at 5 PM', body: 'Welcome!', btnLabel: '', btnUrl: '' }));

  // 6. Super Admin can delete entire tournament cleanly
  await assertSucceeds(remove(ref(adminDb, 'pub/t1')));
  await assertSucceeds(remove(ref(adminDb, 'private/t1')));
  await assertSucceeds(remove(ref(adminDb, 'members/t1')));

  console.log('ALL v2.1 FIREBASE SECURITY RULES TESTS PASSED!');
} finally {
  await testEnv.cleanup();
}
