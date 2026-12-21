/**
 * Firebase Realtime Database Security Rules Test Suite (Section 8)
 * Run with: firebase emulators:exec --only database "npm run test:rules"
 */
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, get, set, remove } from 'firebase/database';

const ADMIN_UID = 'G70T07UXaKYo7PxbvklD77qcdhB3';
const SCORER_UID = 'scorer_uid_1';
const SCORER2_UID = 'scorer_uid_2';
const ORG_UID = 'org_uid_1';
const NEW_UID = 'new_user_uid';

const rules = fs.readFileSync(new URL('../firebase.rules.json', import.meta.url), 'utf8');

const testEnv = await initializeTestEnvironment({
  projectId: 'vollyzynclite',
  database: { host: '127.0.0.1', port: 9000, rules }
});

try {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database();
    await set(ref(db, 'pub/t1/meta'), { name: 'Amla Cup', slug: 'amla-cup', status: 'live' });
    await set(ref(db, 'private/t1/shareUrl'), { url: 'https://blog.example.com/amla-cup' });
    await set(ref(db, `users/${SCORER_UID}`), { displayName: 'Priya', requestedRole: 'scorer', status: 'approved' });
    await set(ref(db, `users/${SCORER2_UID}`), { displayName: 'Ravi', requestedRole: 'scorer', status: 'approved' });
    await set(ref(db, `users/${ORG_UID}`), { displayName: 'Kiran', requestedRole: 'organiser', status: 'approved' });
    await set(ref(db, `members/t1/${SCORER_UID}`), { scorer: true, organiser: false });
    await set(ref(db, `members/t1/${SCORER2_UID}`), { scorer: true, organiser: false });
    await set(ref(db, `members/t1/${ORG_UID}`), { scorer: false, organiser: true });
    await set(ref(db, 'private/t1/leases/1'), {
      holder: SCORER_UID, holderName: 'Priya', deviceId: 'dev1', deviceLabel: 'Android', expiresAt: Date.now() + 25000
    });
  });

  const anonDb = testEnv.unauthenticatedContext().database();
  const adminDb = testEnv.authenticatedContext(ADMIN_UID, { email_verified: true }).database();
  const scorerDb = testEnv.authenticatedContext(SCORER_UID, { email_verified: true }).database();
  const scorer2Db = testEnv.authenticatedContext(SCORER2_UID, { email_verified: true }).database();
  const orgDb = testEnv.authenticatedContext(ORG_UID, { email_verified: true }).database();
  const newDb = testEnv.authenticatedContext(NEW_UID, { email_verified: true }).database();

  // 1. Public can read /pub but NOT /private, /users, or /members
  await assertSucceeds(get(ref(anonDb, 'pub/t1/meta')));
  await assertFails(get(ref(anonDb, 'private/t1/shareUrl')));
  await assertFails(get(ref(anonDb, 'private/t1/leases/1')));
  await assertFails(get(ref(anonDb, 'users')));

  // 2. New volunteer cannot self-approve
  await assertFails(set(ref(newDb, `users/${NEW_UID}`), { displayName: 'Sneaky', requestedRole: 'scorer', status: 'approved' }));
  await assertSucceeds(set(ref(newDb, `users/${NEW_UID}`), { displayName: 'Honest', requestedRole: 'scorer', status: 'pending' }));

  // 3. Lease-holder scorer CAN write live; non-holder scorer CANNOT write live
  const sampleLive = { st: 'live', aName: 'A', bName: 'B', aPts: 5, bPts: 3, aSets: 0, bSets: 0, rules: { totalSets: 3 }, ts: Date.now() };
  await assertSucceeds(set(ref(scorerDb, 'pub/t1/live/1'), sampleLive));
  await assertFails(set(ref(scorer2Db, 'pub/t1/live/1'), sampleLive));

  // 4. Scorer can CREATE result, but CANNOT edit or delete it
  const sampleRes = { aId: 'a', bId: 'b', setsA: 2, setsB: 0, winnerId: 'a', finishedAt: Date.now() };
  await assertSucceeds(set(ref(scorerDb, 'pub/t1/results/r1'), sampleRes));
  await assertFails(set(ref(scorerDb, 'pub/t1/results/r1'), { ...sampleRes, setsA: 3 }));
  await assertFails(remove(ref(scorerDb, 'pub/t1/results/r1')));

  // 5. Organiser can write ONLY /pub/t1/promo & 24h promo media, NOT posters/live/teams/fixtures/other tournaments
  await assertSucceeds(set(ref(orgDb, 'pub/t1/promo/message'), { title: 'Finals at 5 PM', body: 'Join us!', btnLabel: '', btnUrl: '' }));
  await assertFails(set(ref(orgDb, 'pub/t1/promo/message'), { title: 'Bad URL', body: 'x', btnLabel: 'Click', btnUrl: 'http://insecure.example/x' }));
  await assertSucceeds(set(ref(orgDb, 'pub/t1/media/img1'), { dataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', kind: 'promo', expiresAt: Date.now() + 80000000 }));
  await assertFails(set(ref(orgDb, 'pub/t1/media/pst1'), { dataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', kind: 'poster', expiresAt: Date.now() + 800000000 }));
  await assertFails(set(ref(orgDb, 'pub/t1/teams/tm1'), { name: 'Hack', short: 'HK', color: '#000000' }));
  await assertFails(set(ref(orgDb, 'pub/t1/live/1'), sampleLive));
  await assertFails(set(ref(orgDb, 'pub/t2/promo/message'), { title: 'Wrong', body: 'x' }));

  // 6. Assigned members CAN read shareUrl; non-members CANNOT
  await assertSucceeds(get(ref(scorerDb, 'private/t1/shareUrl')));
  await assertSucceeds(get(ref(orgDb, 'private/t1/shareUrl')));
  await assertFails(get(ref(newDb, 'private/t1/shareUrl')));

  // 7. Admin can upload 10-day poster and edit/delete results
  await assertSucceeds(set(ref(adminDb, 'pub/t1/media/pst1'), { dataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', kind: 'poster', expiresAt: Date.now() + 860000000 }));
  await assertSucceeds(set(ref(adminDb, 'pub/t1/results/r1'), { ...sampleRes, setsA: 2, setsB: 1 }));
  await assertSucceeds(remove(ref(adminDb, 'pub/t1/results/r1')));

  console.log('ALL FIREBASE SECURITY RULES TESTS PASSED!');
} finally {
  await testEnv.cleanup();
}
