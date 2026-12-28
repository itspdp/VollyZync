import assert from 'node:assert/strict';
import {
  createMatchState,
  deriveMatch,
  addPoint,
  confirmSetWin,
  undoConfirmedSet,
  updateMatchRules,
  computeStandings,
  generateRoundRobinFixtures
} from '../js/engine/engine.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('Custom set target 11 with win-by-2 and deuce detection', () => {
  let s = createMatchState({ rules: { totalSets: 3, regularPoints: 11, decidingPoints: 7, winBy2: true } });
  for (let i = 0; i < 10; i++) s = addPoint(s, 'A');
  for (let i = 0; i < 10; i++) s = addPoint(s, 'B');
  let d = deriveMatch(s);
  assert.equal(d.isDeuce, true);
  assert.equal(d.setWinner, null);

  s = addPoint(s, 'A'); // 11-10
  d = deriveMatch(s);
  assert.equal(d.setWinner, null);
  assert.equal(d.setPoint, 'A');

  s = addPoint(s, 'A'); // 12-10
  d = deriveMatch(s);
  assert.equal(d.setWinner, 'A');
  assert.equal(s.st, 'pendingSet');
});

test('Custom set target 17 and hardCap 20 boundary (sudden death at 19-19)', () => {
  let s = createMatchState({ rules: { totalSets: 3, regularPoints: 17, decidingPoints: 15, winBy2: true, hardCap: 20 } });
  for (let i = 0; i < 19; i++) { s = addPoint(s, 'A'); s = addPoint(s, 'B'); }
  let d = deriveMatch(s);
  assert.equal(d.setWinner, null);
  assert.equal(d.setPoint, 'BOTH');
  assert.equal(d.isDeuce, false);

  s = addPoint(s, 'B'); // 19-20 hits hardCap
  assert.equal(deriveMatch(s).setWinner, 'B');
});

test('Custom set target 30 without win-by-2 wins immediately at 30-29', () => {
  let s = createMatchState({ rules: { totalSets: 3, regularPoints: 30, decidingPoints: 15, winBy2: false } });
  for (let i = 0; i < 29; i++) { s = addPoint(s, 'A'); s = addPoint(s, 'B'); }
  s = addPoint(s, 'A');
  assert.equal(deriveMatch(s).setWinner, 'A');
});

test('Deciding set derived from both teams being 1 set short + midpoint court switch', () => {
  let s = createMatchState({ rules: { totalSets: 3, regularPoints: 15, decidingPoints: 15, winBy2: true } });
  for (let i = 0; i < 15; i++) s = addPoint(s, 'A');
  s = confirmSetWin(s);
  assert.equal(deriveMatch(s).isDecidingSet, false);

  for (let i = 0; i < 15; i++) s = addPoint(s, 'B');
  s = confirmSetWin(s);
  const d = deriveMatch(s);
  assert.equal(d.setsA, 1);
  assert.equal(d.setsB, 1);
  assert.equal(d.isDecidingSet, true);
  assert.equal(d.switchPoint, 8);

  for (let i = 0; i < 8; i++) s = addPoint(s, 'A');
  assert.equal(deriveMatch(s).courtSwitchNow, true);
});

test('Mid-match rule edit from 5 sets to 3 sets preserves history and re-derives Match Won', () => {
  let s = createMatchState({ rules: { totalSets: 5, regularPoints: 15, decidingPoints: 15, winBy2: true } });
  for (let setIdx = 0; setIdx < 2; setIdx++) {
    for (let i = 0; i < 15; i++) s = addPoint(s, 'A');
    s = confirmSetWin(s);
  }
  assert.equal(deriveMatch(s).matchWinner, null);
  assert.equal(s.hist.length, 2);

  s = updateMatchRules(s, { totalSets: 3 });
  assert.equal(s.hist.length, 2);
  assert.equal(deriveMatch(s).matchWinner, 'A');
  assert.equal(s.st, 'matchWon');

  s = updateMatchRules(s, { totalSets: 5 });
  assert.equal(deriveMatch(s).matchWinner, null);
  assert.equal(s.st, 'live');
});

test('Undo after set confirmation restores previous set scores, serve, and removes history entry', () => {
  let s = createMatchState({ firstServe: 'A', rules: { totalSets: 3, regularPoints: 10, decidingPoints: 10, winBy2: true } });
  for (let i = 0; i < 10; i++) s = addPoint(s, 'A');
  s = confirmSetWin(s);
  assert.equal(s.hist.length, 1);
  assert.equal(s.setFirstServe, 'B');

  s = undoConfirmedSet(s);
  assert.equal(s.hist.length, 0);
  assert.equal(s.aPts, 10);
  assert.equal(s.setFirstServe, 'A');
  assert.equal(deriveMatch(s).setWinner, 'A');
});

test('Standings engine: Group-Wise AND No-Group modes, 3-2-1-0 points, adjustments, tie-breakers', () => {
  const teams = [
    { id: 't1', name: 'Alpha', short: 'ALP', color: '#111111', groupId: 'g1' },
    { id: 't2', name: 'Beta', short: 'BET', color: '#222222', groupId: 'g1' },
    { id: 't3', name: 'Gamma', short: 'GAM', color: '#333333', groupId: 'g1' },
    { id: 't4', name: 'Delta', short: 'DEL', color: '#444444', groupId: 'g1' }
  ];
  const results = [
    { aId: 't1', bId: 't2', setsA: 2, setsB: 0, sets: [{ a: 25, b: 18 }, { a: 25, b: 20 }], rules: { totalSets: 3 }, groupId: 'g1' },
    { aId: 't3', bId: 't1', setsA: 2, setsB: 1, sets: [{ a: 25, b: 23 }, { a: 20, b: 25 }, { a: 15, b: 12 }], rules: { totalSets: 3 }, groupId: 'g1' },
    { aId: 't2', bId: 't3', setsA: 2, setsB: 0, sets: [{ a: 25, b: 15 }, { a: 25, b: 15 }], rules: { totalSets: 3 }, groupId: 'g1' }
  ];
  const table = computeStandings({ teams, results, groupId: 'g1' });
  assert.equal(table.length, 4);
  assert.equal(table[0].teamId, 't1');
  assert.equal(table[0].points, 4);
  assert.equal(table[3].teamId, 't4');
  assert.equal(table[3].played, 0);

  // No-Group unified standings (groupId: null)
  const openTable = computeStandings({ teams, results, groupId: null });
  assert.equal(openTable.length, 4);
  assert.equal(openTable[0].teamId, 't1');

  // Penalty adjustment
  const adjusted = computeStandings({
    teams, results, groupId: 'g1',
    adjustments: [{ teamId: 't1', groupId: 'g1', pointsDelta: -2, reason: 'Late arrival' }]
  });
  assert.equal(adjusted[0].teamId, 't2');
});

test('Guarded Round-Robin generator: blank date/time, duplicate blocking, and max caps', () => {
  const r1 = generateRoundRobinFixtures(['a', 'b', 'c', 'd', 'e'], { groupId: '' });
  assert.equal(r1.fixtures.length, 10);
  assert.equal(r1.blockedReason, null);
  assert.equal(r1.fixtures[0].scheduledDate, '');
  assert.equal(r1.fixtures[0].scheduledTime, '');

  // Calling again with existing fixtures MUST be blocked (no unlimited fixture spam!)
  const r2 = generateRoundRobinFixtures(['a', 'b', 'c', 'd', 'e'], { groupId: '', existingFixtures: r1.fixtures });
  assert.equal(r2.fixtures.length, 0);
  assert.equal(r2.blockedReason, 'ALL_PAIRS_EXIST');

  // Adding a 6th team generates ONLY the 5 new matchups, skipping existing 10
  const r3 = generateRoundRobinFixtures(['a', 'b', 'c', 'd', 'e', 'f'], { groupId: '', existingFixtures: r1.fixtures });
  assert.equal(r3.fixtures.length, 5);
  assert.equal(r3.skippedCount, 10);

  // Exceeding 16-team cap is blocked cleanly
  const tooMany = Array.from({ length: 18 }, (_, i) => `t${i}`);
  const r4 = generateRoundRobinFixtures(tooMany);
  assert.equal(r4.fixtures.length, 0);
  assert.ok(r4.blockedReason.startsWith('MAX_TEAMS_EXCEEDED'));
});

test('1-set match uses regularPoints (not decidingPoints) and no court switch', () => {
  let s = createMatchState({ rules: { totalSets: 1, regularPoints: 25, decidingPoints: 15, winBy2: true } });
  const d = deriveMatch(s);
  assert.equal(d.isDecidingSet, false);
  assert.equal(d.targetPoints, 25);
  for (let i = 0; i < 8; i++) s = addPoint(s, 'A');
  assert.equal(deriveMatch(s).courtSwitchNow, false);
});

test('Knockout matches between same-pool teams do not pollute pool standings', () => {
  const teams = [
    { id: 't1', name: 'Alpha', short: 'ALP', color: '#111111', groupId: 'g1' },
    { id: 't2', name: 'Beta', short: 'BET', color: '#222222', groupId: 'g1' }
  ];
  const results = [
    { aId: 't1', bId: 't2', setsA: 2, setsB: 0, sets: [{ a: 25, b: 18 }, { a: 25, b: 18 }], rules: { totalSets: 3 }, groupId: 'g1' },
    { aId: 't2', bId: 't1', setsA: 2, setsB: 0, sets: [{ a: 25, b: 15 }, { a: 25, b: 15 }], rules: { totalSets: 3 }, groupId: '', round: 'Final', isKnockout: true }
  ];
  const table = computeStandings({ teams, results, groupId: 'g1' });
  assert.equal(table[0].teamId, 't1');
  assert.equal(table[0].played, 1);
});

console.log(`\nALL ${passed} ENGINE TESTS PASSED!`);
