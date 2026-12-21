/**
 * 700-Viewer Adaptive Polling Load Test Simulator (Section 9)
 * Usage:
 *   node load-test.mjs --mock --viewers 700 --duration 10
 *   node load-test.mjs --url https://vollyzynclite-default-rtdb.asia-southeast1.firebasedatabase.app/pub/t1/live.json --viewers 700 --duration 15
 */
import http from 'node:http';

const args = Object.fromEntries(
  process.argv.slice(2).map((a, i, arr) => a.startsWith('--') ? [a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true'] : null).filter(Boolean)
);

const VIEWERS = parseInt(args.viewers || '700', 10);
const DURATION_SEC = parseInt(args.duration || '10', 10);
const INTERVAL_MS = parseInt(args.interval || '5000', 10);
const USE_MOCK = args.mock === 'true' || !args.url;

let mockServer = null;
let targetUrl = args.url || '';

if (USE_MOCK) {
  let version = 1;
  const payload = () => JSON.stringify({
    1: { st: 'live', aName: 'Amla Strikers', bName: 'Betul Eagles', aPts: 14 + (version % 10), bPts: 12, aSets: 1, bSets: 0, srv: 'A', coldVer: 1, ts: Date.now() }
  });
  let currentEtag = `"v${version}"`;
  const bump = setInterval(() => { version += 1; currentEtag = `"v${version}"`; }, 4000);
  bump.unref();

  mockServer = http.createServer((req, res) => {
    if (req.headers['if-none-match'] === currentEtag) {
      res.writeHead(304, { ETag: currentEtag });
      res.end();
      return;
    }
    const body = payload();
    res.writeHead(200, { 'Content-Type': 'application/json', ETag: currentEtag });
    res.end(body);
  });
  await new Promise((r) => mockServer.listen(0, '127.0.0.1', r));
  const { port } = mockServer.address();
  targetUrl = `http://127.0.0.1:${port}/pub/demo/live.json`;
}

console.log(`Starting ${VIEWERS}-viewer simulation for ${DURATION_SEC}s against ${targetUrl} ...`);

let totalReq = 0, ok200 = 0, hit304 = 0, errors = 0, totalBytes = 0, totalLatency = 0;
let running = true;

async function runViewer() {
  let etag = null;
  await new Promise((r) => setTimeout(r, Math.random() * INTERVAL_MS));
  while (running) {
    const t0 = performance.now();
    try {
      const headers = { 'X-Firebase-ETag': 'true' };
      if (etag) headers['If-None-Match'] = etag;
      const res = await fetch(targetUrl, { headers });
      totalLatency += (performance.now() - t0);
      totalReq += 1;
      if (res.status === 304) {
        hit304 += 1;
        totalBytes += 320;
      } else if (res.ok) {
        ok200 += 1;
        etag = res.headers.get('etag') || etag;
        const txt = await res.text();
        totalBytes += Buffer.byteLength(txt, 'utf8') + 380;
      } else {
        errors += 1;
      }
    } catch {
      errors += 1;
    }
    const jitter = Math.round(INTERVAL_MS * (0.85 + Math.random() * 0.3));
    await new Promise((r) => setTimeout(r, jitter));
  }
}

const viewers = Array.from({ length: VIEWERS }, () => runViewer());
await new Promise((r) => setTimeout(r, DURATION_SEC * 1000));
running = false;
await Promise.allSettled(viewers);
if (mockServer) mockServer.close();

const rps = (totalReq / DURATION_SEC).toFixed(1);
const avgMs = totalReq ? (totalLatency / totalReq).toFixed(1) : '0';
const mbPerHr = ((totalBytes / DURATION_SEC) * 3600 / 1e6).toFixed(2);
const gb24Hr = (((totalBytes / DURATION_SEC) * 3600 * 24) / 1e9).toFixed(2);

console.log(`
=== 700-Viewer Simulation Report ===
Requests sent : ${totalReq} (${rps} req/sec)
200 OK        : ${ok200}
304 Cached    : ${hit304} (${totalReq ? ((hit304 / totalReq) * 100).toFixed(1) : 0}% cache hit)
Errors        : ${errors}
Avg Latency   : ${avgMs} ms
Est Bandwidth : ${mbPerHr} MB/hour -> ${gb24Hr} GB per 24-hour peak tournament
`);
