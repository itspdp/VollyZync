/**
 * VollyZync v2 — Pure Volleyball Scoring & Standings Engine
 * Zero DOM / browser dependencies. Safe to import in browsers and Node.js tests.
 * Includes:
 * - Custom targets before & mid-match without history corruption
 * - Deciding set derived purely from setsA === setsNeeded-1 && setsB === setsNeeded-1
 * - Group-wise AND No-Group standings computation
 * - Anti-spam guarded Round-Robin fixture generator (blank date/time, pair deduplication, max caps)
 */

export const DEFAULT_RULES = Object.freeze({
  totalSets: 3,
  regularPoints: 25,
  decidingPoints: 15,
  winBy2: true,
  hardCap: null,
  timeoutsPerSet: 2
});

export const DEFAULT_POINTS_SYSTEM = Object.freeze({
  mode: 'volleyball3210',
  winClear: 3,
  winClose: 2,
  lossClose: 1,
  lossClear: 0
});

export const DEFAULT_TIE_BREAKERS = Object.freeze([
  'points',
  'wins',
  'setRatio',
  'ptRatio',
  'headToHead'
]);

export const FIXTURE_LIMITS = Object.freeze({
  maxTeamsPerRoundRobin: 16,
  maxFixturesPerRun: 120,
  maxTotalFixturesPerTournament: 250
});

export function normalizeRules(raw = {}) {
  let totalSets = parseInt(raw.totalSets, 10);
  if (!Number.isFinite(totalSets) || totalSets < 1) totalSets = DEFAULT_RULES.totalSets;
  if (totalSets % 2 === 0) totalSets += 1;

  let regularPoints = parseInt(raw.regularPoints, 10);
  if (!Number.isFinite(regularPoints) || regularPoints < 1) regularPoints = DEFAULT_RULES.regularPoints;

  let decidingPoints = parseInt(raw.decidingPoints, 10);
  if (!Number.isFinite(decidingPoints) || decidingPoints < 1) decidingPoints = DEFAULT_RULES.decidingPoints;

  const winBy2 = raw.winBy2 !== undefined ? Boolean(raw.winBy2) : true;

  let hardCap = raw.hardCap === '' || raw.hardCap === null || raw.hardCap === undefined
    ? null
    : parseInt(raw.hardCap, 10);
  if (hardCap !== null && (!Number.isFinite(hardCap) || hardCap < 1)) hardCap = null;

  let timeoutsPerSet = parseInt(raw.timeoutsPerSet, 10);
  if (!Number.isFinite(timeoutsPerSet) || timeoutsPerSet < 0) timeoutsPerSet = DEFAULT_RULES.timeoutsPerSet;

  return { totalSets, regularPoints, decidingPoints, winBy2, hardCap, timeoutsPerSet };
}

export function createMatchState({
  aId = 'teamA',
  bId = 'teamB',
  aName = 'Team A',
  bName = 'Team B',
  aShort = 'TMA',
  bShort = 'TMB',
  aCol = '#1B6B52',
  bCol = '#1D4ED8',
  aLogo = '',
  bLogo = '',
  firstServe = 'A',
  fixId = '',
  court = '1',
  rules = DEFAULT_RULES
} = {}) {
  const normRules = normalizeRules(rules);
  const serve = firstServe === 'B' ? 'B' : 'A';
  return {
    st: 'live',
    fixId,
    court: String(court || '1'),
    aId,
    bId,
    aName,
    bName,
    aShort,
    bShort,
    aCol,
    bCol,
    aLogo,
    bLogo,
    aPts: 0,
    bPts: 0,
    aSets: 0,
    bSets: 0,
    aTo: 0,
    bTo: 0,
    srv: serve,
    setFirstServe: serve,
    hist: [],
    rules: normRules,
    pause: null,
    toTimer: null,
    courtSwitchAck: false,
    winBannerAt: 0,
    lastSetWin: null,
    matchNote: '',
    coldVer: 1,
    ts: Date.now()
  };
}

export function checkSetWinner(aPts, bPts, target, winBy2, hardCap) {
  const cap = hardCap !== null && hardCap !== undefined && hardCap >= target ? hardCap : null;
  const aWins = (aPts >= target && (!winBy2 || (aPts - bPts) >= 2)) || (cap !== null && aPts >= cap && aPts > bPts);
  const bWins = (bPts >= target && (!winBy2 || (bPts - aPts) >= 2)) || (cap !== null && bPts >= cap && bPts > aPts);
  if (aWins && !bWins) return 'A';
  if (bWins && !aWins) return 'B';
  return null;
}

export function deriveMatch(state) {
  const rules = normalizeRules(state?.rules || DEFAULT_RULES);
  const hist = Array.isArray(state?.hist) ? state.hist : [];
  const setsA = hist.reduce((acc, s) => acc + (s.w === 'A' ? 1 : 0), 0);
  const setsB = hist.reduce((acc, s) => acc + (s.w === 'B' ? 1 : 0), 0);
  const setsNeeded = Math.ceil(rules.totalSets / 2);

  const matchWinner = setsA >= setsNeeded ? 'A' : (setsB >= setsNeeded ? 'B' : null);
  const currentSet = hist.length + 1;

  // Deciding set = both teams are one set short of setsNeeded
  const isDecidingSet = !matchWinner && rules.totalSets > 1 && (setsA === setsNeeded - 1) && (setsB === setsNeeded - 1);
  const targetPoints = isDecidingSet ? rules.decidingPoints : rules.regularPoints;
  const effectiveCap = rules.hardCap !== null && rules.hardCap >= targetPoints ? rules.hardCap : null;

  const aPts = Number(state?.aPts || 0);
  const bPts = Number(state?.bPts || 0);

  const setWinner = matchWinner ? null : checkSetWinner(aPts, bPts, targetPoints, rules.winBy2, effectiveCap);

  let setPoint = null;
  let matchPoint = null;
  if (!matchWinner && !setWinner) {
    const aNextWins = checkSetWinner(aPts + 1, bPts, targetPoints, rules.winBy2, effectiveCap) === 'A';
    const bNextWins = checkSetWinner(aPts, bPts + 1, targetPoints, rules.winBy2, effectiveCap) === 'B';
    if (aNextWins && !bNextWins) {
      setPoint = 'A';
      if (setsA + 1 >= setsNeeded) matchPoint = 'A';
    } else if (bNextWins && !aNextWins) {
      setPoint = 'B';
      if (setsB + 1 >= setsNeeded) matchPoint = 'B';
    } else if (aNextWins && bNextWins) {
      setPoint = 'BOTH';
      if (setsA + 1 >= setsNeeded && setsB + 1 >= setsNeeded) matchPoint = 'BOTH';
      else if (setsA + 1 >= setsNeeded) matchPoint = 'A';
      else if (setsB + 1 >= setsNeeded) matchPoint = 'B';
    }
  }

  const isAtCapSuddenDeath = effectiveCap !== null && aPts >= effectiveCap - 1 && bPts >= effectiveCap - 1;
  const isDeuce = !matchWinner && !setWinner && rules.winBy2 && !isAtCapSuddenDeath && aPts === bPts && aPts >= Math.max(1, targetPoints - 1);

  const switchPoint = Math.ceil(targetPoints / 2);
  const courtSwitchNow = isDecidingSet && !setWinner && !state?.courtSwitchAck && Math.max(aPts, bPts) === switchPoint;

  const pendingMatchWinner = setWinner
    ? ((setWinner === 'A' && setsA + 1 >= setsNeeded) ? 'A' : (setWinner === 'B' && setsB + 1 >= setsNeeded ? 'B' : null))
    : matchWinner;

  let derivedStatus = state?.st || 'idle';
  if (derivedStatus !== 'idle') {
    if (matchWinner) derivedStatus = 'matchWon';
    else if (setWinner) derivedStatus = 'pendingSet';
    else if (state?.pause) derivedStatus = 'paused';
    else derivedStatus = 'live';
  }

  return {
    rules,
    setsA,
    setsB,
    setsNeeded,
    currentSet,
    isDecidingSet,
    targetPoints,
    effectiveCap,
    setWinner,
    matchWinner,
    pendingMatchWinner,
    setPoint,
    matchPoint,
    isDeuce,
    switchPoint,
    courtSwitchNow,
    derivedStatus
  };
}

function cloneState(s) {
  return JSON.parse(JSON.stringify(s));
}

export function addPoint(state, team, now = Date.now()) {
  const next = cloneState(state);
  const d0 = deriveMatch(next);
  if (d0.matchWinner || d0.setWinner) return next;

  if (team === 'A') {
    next.aPts += 1;
    next.srv = 'A';
  } else if (team === 'B') {
    next.bPts += 1;
    next.srv = 'B';
  } else {
    return next;
  }

  next.pause = null;
  next.toTimer = null;
  const d1 = deriveMatch(next);
  next.aSets = d1.setsA;
  next.bSets = d1.setsB;
  next.st = d1.derivedStatus;
  if (d1.setWinner) {
    next.lastSetWin = {
      setNo: d1.currentSet,
      winner: d1.setWinner,
      winnerName: d1.setWinner === 'A' ? next.aName : next.bName,
      a: next.aPts,
      b: next.bPts,
      at: now
    };
    next.winBannerAt = now;
  }
  next.ts = now;
  return next;
}

export function confirmSetWin(state, now = Date.now()) {
  const next = cloneState(state);
  const d = deriveMatch(next);
  if (!d.setWinner) return next;

  const entry = {
    a: next.aPts,
    b: next.bPts,
    w: d.setWinner,
    aTo: next.aTo || 0,
    bTo: next.bTo || 0,
    firstServe: next.setFirstServe || 'A'
  };
  next.hist = Array.isArray(next.hist) ? [...next.hist, entry] : [entry];
  next.lastSetWin = {
    setNo: next.hist.length,
    winner: d.setWinner,
    winnerName: d.setWinner === 'A' ? next.aName : next.bName,
    a: entry.a,
    b: entry.b,
    at: now
  };
  next.winBannerAt = now;

  const dAfter = deriveMatch(next);
  next.aSets = dAfter.setsA;
  next.bSets = dAfter.setsB;

  if (dAfter.matchWinner) {
    next.st = 'matchWon';
  } else {
    next.aPts = 0;
    next.bPts = 0;
    next.aTo = 0;
    next.bTo = 0;
    next.courtSwitchAck = false;
    next.pause = null;
    next.toTimer = null;
    const nextServe = (next.setFirstServe === 'A') ? 'B' : 'A';
    next.setFirstServe = nextServe;
    next.srv = nextServe;
    next.st = 'live';
  }
  next.ts = now;
  return next;
}

export function undoConfirmedSet(state, now = Date.now()) {
  const next = cloneState(state);
  if (!Array.isArray(next.hist) || next.hist.length === 0) return next;
  const last = next.hist.pop();
  next.aPts = last.a;
  next.bPts = last.b;
  next.aTo = last.aTo || 0;
  next.bTo = last.bTo || 0;
  next.setFirstServe = last.firstServe || 'A';
  next.srv = last.w === 'A' ? 'A' : 'B';
  const d = deriveMatch(next);
  next.aSets = d.setsA;
  next.bSets = d.setsB;
  next.st = d.derivedStatus;
  next.ts = now;
  return next;
}

export function setManualScore(state, aPts, bPts, now = Date.now()) {
  const next = cloneState(state);
  next.aPts = Math.max(0, parseInt(aPts, 10) || 0);
  next.bPts = Math.max(0, parseInt(bPts, 10) || 0);
  const d = deriveMatch(next);
  next.aSets = d.setsA;
  next.bSets = d.setsB;
  next.st = d.derivedStatus;
  if (d.setWinner) {
    next.lastSetWin = {
      setNo: d.currentSet,
      winner: d.setWinner,
      winnerName: d.setWinner === 'A' ? next.aName : next.bName,
      a: next.aPts,
      b: next.bPts,
      at: now
    };
    next.winBannerAt = now;
  }
  next.ts = now;
  return next;
}

export function updateMatchRules(state, patchRules, now = Date.now()) {
  const next = cloneState(state);
  next.rules = normalizeRules({ ...(next.rules || DEFAULT_RULES), ...patchRules });
  const d = deriveMatch(next);
  next.aSets = d.setsA;
  next.bSets = d.setsB;
  next.st = d.derivedStatus;
  if (d.setWinner && !d.matchWinner) {
    next.lastSetWin = {
      setNo: d.currentSet,
      winner: d.setWinner,
      winnerName: d.setWinner === 'A' ? next.aName : next.bName,
      a: next.aPts,
      b: next.bPts,
      at: now
    };
    next.winBannerAt = now;
  }
  next.ts = now;
  return next;
}

export function callTimeout(state, team, now = Date.now(), durationMs = 30000) {
  const next = cloneState(state);
  const maxTo = normalizeRules(next.rules).timeoutsPerSet;
  if (team === 'A' && (next.aTo || 0) < maxTo) {
    next.aTo = (next.aTo || 0) + 1;
    next.toTimer = { team: 'A', untilTs: now + durationMs };
  } else if (team === 'B' && (next.bTo || 0) < maxTo) {
    next.bTo = (next.bTo || 0) + 1;
    next.toTimer = { team: 'B', untilTs: now + durationMs };
  }
  next.ts = now;
  return next;
}

export function buildResultRecord(state, { groupId = '', round = '', label = '' } = {}, now = Date.now()) {
  const d = deriveMatch(state);
  const setsA = d.setsA;
  const setsB = d.setsB;
  const winnerSide = setsA >= setsB ? 'A' : 'B';
  return {
    aId: state.aId,
    bId: state.bId,
    aName: state.aName,
    bName: state.bName,
    setsA,
    setsB,
    winnerSide,
    winnerId: winnerSide === 'A' ? state.aId : state.bId,
    sets: (state.hist || []).map((s) => ({ a: Number(s.a), b: Number(s.b), w: s.w })),
    rules: normalizeRules(state.rules),
    fixId: state.fixId || '',
    court: state.court || '1',
    groupId,
    round,
    label,
    finishedAt: now
  };
}

export function matchPointsForResult(res, pointsSystem = DEFAULT_POINTS_SYSTEM) {
  const ps = { ...DEFAULT_POINTS_SYSTEM, ...(pointsSystem || {}) };
  const sA = Number(res.setsA || 0);
  const sB = Number(res.setsB || 0);
  const totalSets = Number(res?.rules?.totalSets || Math.max(3, sA + sB));
  const setsNeeded = Math.ceil(totalSets / 2);
  const wentDeciding = totalSets > 1 && ((sA === setsNeeded && sB === setsNeeded - 1) || (sB === setsNeeded && sA === setsNeeded - 1));

  if (ps.mode === 'simple2') {
    if (sA > sB) return { a: 2, b: 0 };
    if (sB > sA) return { a: 0, b: 2 };
    return { a: 1, b: 1 };
  }

  const winClear = Number(ps.winClear ?? 3);
  const winClose = Number(ps.winClose ?? 2);
  const lossClose = Number(ps.lossClose ?? 1);
  const lossClear = Number(ps.lossClear ?? 0);

  if (sA > sB) {
    return wentDeciding ? { a: winClose, b: lossClose } : { a: winClear, b: lossClear };
  }
  if (sB > sA) {
    return wentDeciding ? { a: lossClose, b: winClose } : { a: lossClear, b: winClear };
  }
  return { a: 0, b: 0 };
}

/**
 * Compute standings automatically from Teams registry, Results, and optional Adjustments.
 * Supports both Group-wise filtering (groupId = 'grp_...') AND No-Group unified mode (groupId = null).
 */
export function computeStandings({
  teams = [],
  results = [],
  adjustments = [],
  pointsSystem = DEFAULT_POINTS_SYSTEM,
  tieBreakers = DEFAULT_TIE_BREAKERS,
  groupId = null
} = {}) {
  const filteredTeams = groupId
    ? teams.filter((t) => (t.groupId || '') === groupId)
    : teams;

  const teamSet = new Set(filteredTeams.map((t) => t.id));
  const map = new Map();

  for (const t of filteredTeams) {
    map.set(t.id, {
      teamId: t.id,
      name: t.name,
      short: t.short || t.name.slice(0, 3).toUpperCase(),
      color: t.color || '#1B6B52',
      logoUrl: t.logoUrl || '',
      groupId: t.groupId || '',
      played: 0,
      won: 0,
      lost: 0,
      setsWon: 0,
      setsLost: 0,
      ptsFor: 0,
      ptsAgainst: 0,
      adjPoints: 0,
      adjReasons: [],
      points: 0,
      setRatio: 0,
      ptRatio: 0
    });
  }

  const h2h = new Map();
  const addH2H = (winnerId, loserId) => {
    const k1 = `${winnerId}|${loserId}`;
    const k2 = `${loserId}|${winnerId}`;
    h2h.set(k1, (h2h.get(k1) || 0) + 1);
    h2h.set(k2, (h2h.get(k2) || 0) - 1);
  };

  for (const r of results) {
    if (!r || !teamSet.has(r.aId) || !teamSet.has(r.bId)) continue;
    if (groupId) {
      if (r.isKnockout === true || r.groupId === '__knockout__') continue;
      if (r.groupId && r.groupId !== groupId) continue;
      if (!r.groupId && r.round && /\b(quarter|semi|final|knockout|playoff|3rd)\b/i.test(String(r.round))) continue;
    }

    const rowA = map.get(r.aId);
    const rowB = map.get(r.bId);
    const sA = Number(r.setsA || 0);
    const sB = Number(r.setsB || 0);

    rowA.played += 1;
    rowB.played += 1;
    rowA.setsWon += sA;
    rowA.setsLost += sB;
    rowB.setsWon += sB;
    rowB.setsLost += sA;

    if (sA > sB) {
      rowA.won += 1;
      rowB.lost += 1;
      addH2H(r.aId, r.bId);
    } else if (sB > sA) {
      rowB.won += 1;
      rowA.lost += 1;
      addH2H(r.bId, r.aId);
    }

    const setsArr = Array.isArray(r.sets) ? r.sets : [];
    for (const s of setsArr) {
      const pa = Number(s.a || 0);
      const pb = Number(s.b || 0);
      rowA.ptsFor += pa;
      rowA.ptsAgainst += pb;
      rowB.ptsFor += pb;
      rowB.ptsAgainst += pa;
    }

    const pts = matchPointsForResult(r, pointsSystem);
    rowA.points += pts.a;
    rowB.points += pts.b;
  }

  for (const adj of adjustments) {
    if (!adj || !map.has(adj.teamId)) continue;
    if (groupId && adj.groupId && adj.groupId !== groupId) continue;
    const row = map.get(adj.teamId);
    const delta = Number(adj.pointsDelta || 0);
    row.adjPoints += delta;
    row.points += delta;
    if (adj.reason) row.adjReasons.push(`${delta > 0 ? '+' : ''}${delta}: ${adj.reason}`);
  }

  const rows = Array.from(map.values()).map((r) => {
    r.setRatio = r.setsLost === 0 ? (r.setsWon > 0 ? Infinity : 0) : r.setsWon / r.setsLost;
    r.ptRatio = r.ptsAgainst === 0 ? (r.ptsFor > 0 ? Infinity : 0) : r.ptsFor / r.ptsAgainst;
    return r;
  });

  const order = Array.isArray(tieBreakers) && tieBreakers.length ? tieBreakers : DEFAULT_TIE_BREAKERS;

  const cmpRatio = (x, y) => {
    if (x === y) return 0;
    if (x === Infinity) return -1;
    if (y === Infinity) return 1;
    return y - x;
  };

  rows.sort((a, b) => {
    for (const key of order) {
      let diff = 0;
      if (key === 'points') diff = b.points - a.points;
      else if (key === 'wins') diff = b.won - a.won;
      else if (key === 'setRatio') diff = cmpRatio(a.setRatio, b.setRatio);
      else if (key === 'ptRatio') diff = cmpRatio(a.ptRatio, b.ptRatio);
      else if (key === 'headToHead') diff = -(h2h.get(`${a.teamId}|${b.teamId}`) || 0);
      if (diff !== 0) return diff;
    }
    return a.name.localeCompare(b.name);
  });

  return rows.map((r, idx) => ({ ...r, rank: idx + 1 }));
}

/**
 * Guarded single Round-Robin fixture generator (works for Group-wise OR No-Group):
 * - Leaves scheduledDate and scheduledTime BLANK by default
 * - Prevents duplicate/unlimited fixture generation by skipping already-existing pairings
 *   and enforcing hard team/fixture caps.
 */
export function generateRoundRobinFixtures(teamIds, {
  groupId = '',
  court = '1',
  roundPrefix = 'League',
  existingFixtures = [],
  startOrder = 1,
  maxFixtures = FIXTURE_LIMITS.maxFixturesPerRun,
  maxTotalFixtures = FIXTURE_LIMITS.maxTotalFixturesPerTournament
} = {}) {
  const uniqueIds = Array.from(new Set(teamIds.filter(Boolean)));
  if (uniqueIds.length < 2) {
    return { fixtures: [], skippedCount: 0, blockedReason: 'NEED_TWO_TEAMS' };
  }
  if (uniqueIds.length > FIXTURE_LIMITS.maxTeamsPerRoundRobin) {
    return {
      fixtures: [],
      skippedCount: 0,
      blockedReason: `MAX_TEAMS_EXCEEDED:${FIXTURE_LIMITS.maxTeamsPerRoundRobin}`
    };
  }

  // Build unordered pair key set of existing fixtures in this scope to prevent repeat generation
  const existingPairs = new Set();
  for (const fx of existingFixtures) {
    if (!fx || !fx.aId || !fx.bId) continue;
    if ((fx.groupId || '') !== (groupId || '')) continue;
    existingPairs.add([fx.aId, fx.bId].sort().join('|'));
  }

  const remainingBudget = Math.max(0, maxTotalFixtures - existingFixtures.length);
  if (remainingBudget <= 0) {
    return { fixtures: [], skippedCount: 0, blockedReason: `MAX_TOURNAMENT_FIXTURES:${maxTotalFixtures}` };
  }

  const list = [...uniqueIds];
  if (list.length % 2 === 1) list.push(null);

  const n = list.length;
  const rounds = n - 1;
  const half = n / 2;
  const fixtures = [];
  let skippedCount = 0;
  let order = Math.max(1, startOrder);
  const runCap = Math.min(maxFixtures, remainingBudget);

  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < half; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (!a || !b) continue;
      const pairKey = [a, b].sort().join('|');
      if (existingPairs.has(pairKey)) {
        skippedCount += 1;
        continue;
      }
      if (fixtures.length >= runCap) {
        return { fixtures, skippedCount, blockedReason: `CAP_REACHED:${runCap}` };
      }
      existingPairs.add(pairKey);
      fixtures.push({
        aId: a,
        bId: b,
        groupId: groupId || '',
        court: String(court || '1'),
        round: `${roundPrefix} R${r + 1}`,
        label: `Match ${order}`,
        scheduledDate: '',
        scheduledTime: '',
        status: 'scheduled',
        resultId: '',
        order
      });
      order += 1;
    }
    const last = list.pop();
    list.splice(1, 0, last);
  }

  return {
    fixtures,
    skippedCount,
    blockedReason: fixtures.length === 0 && skippedCount > 0 ? 'ALL_PAIRS_EXIST' : null
  };
}
