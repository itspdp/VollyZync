/**
 * Zero-dependency standards-compliant QR Code (Byte mode, ECC Level L, Versions 1-8)
 * Generates crisp scannable SVG QR codes completely offline.
 */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const factor = res[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return res.slice(data.length);
}

const VER_SPECS = [
  null,
  { ver: 1, total: 26, ec: 7, blocks: 1, align: [] },
  { ver: 2, total: 44, ec: 10, blocks: 1, align: [6, 18] },
  { ver: 3, total: 70, ec: 15, blocks: 1, align: [6, 22] },
  { ver: 4, total: 100, ec: 20, blocks: 1, align: [6, 26] },
  { ver: 5, total: 134, ec: 26, blocks: 1, align: [6, 30] },
  { ver: 6, total: 172, ec: 18, blocks: 2, align: [6, 34] },
  { ver: 7, total: 196, ec: 20, blocks: 2, align: [6, 22, 38] },
  { ver: 8, total: 242, ec: 24, blocks: 2, align: [6, 24, 42] }
];

function chooseSpec(byteLen) {
  for (let v = 1; v < VER_SPECS.length; v++) {
    const s = VER_SPECS[v];
    if (byteLen + 2 <= s.total - s.ec * s.blocks) return s;
  }
  return VER_SPECS[8];
}

function encodeMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const spec = chooseSpec(bytes.length);
  const dataCap = spec.total - spec.ec * spec.blocks;
  const payload = bytes.slice(0, Math.max(0, dataCap - 2));

  const bits = [];
  const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);
  pushBits(0, Math.min(4, dataCap * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataWords = new Uint8Array(dataCap);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i * 8 + j];
    dataWords[i] = v;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataCap; i++, p = (p + 1) & 1) dataWords[i] = padBytes[p];

  const blockSize = Math.floor(dataCap / spec.blocks);
  const dBlocks = [], eBlocks = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataWords.slice(b * blockSize, (b + 1) * blockSize);
    dBlocks.push(slice);
    eBlocks.push(rsRemainder(slice, spec.ec));
  }

  const codewords = [];
  for (let i = 0; i < blockSize; i++) for (let b = 0; b < spec.blocks; b++) codewords.push(dBlocks[b][i]);
  for (let i = 0; i < spec.ec; i++) for (let b = 0; b < spec.blocks; b++) codewords.push(eBlocks[b][i]);

  const size = spec.ver * 4 + 17;
  const grid = Array.from({ length: size }, () => new Int8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setMod = (r, c, dark, isFunc = true) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    grid[r][c] = dark ? 1 : -1;
    if (isFunc) reserved[r][c] = 1;
  };

  const drawFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r, cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = inOuter && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setMod(rr, cc, dark, true);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    setMod(6, i, i % 2 === 0, true);
    setMod(i, 6, i % 2 === 0, true);
  }

  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          setMod(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1, true);
        }
      }
    }
  }

  setMod(size - 8, 8, true, true);
  for (let i = 0; i < 9; i++) { if (i !== 6) { reserved[8][i] = 1; reserved[i][8] = 1; } }
  for (let i = size - 8; i < size; i++) { reserved[8][i] = 1; reserved[i][8] = 1; }

  if (spec.ver >= 7) {
    let rem = spec.ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    const vBits = (spec.ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >> i) & 1) === 1;
      const a = Math.floor(i / 3), b = size - 11 + (i % 3);
      setMod(a, b, dark, true);
      setMod(b, a, dark, true);
    }
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? (size - 1 - vert) : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (reserved[r][c]) continue;
        const byteIdx = bitIdx >> 3;
        const bit = byteIdx < codewords.length ? ((codewords[byteIdx] >> (7 - (bitIdx & 7))) & 1) : 0;
        bitIdx++;
        grid[r][c] = (((r + c) % 2 === 0) ? (bit ^ 1) : bit) ? 1 : -1;
      }
    }
    upward = !upward;
  }

  const fmt = 0x77c4;
  for (let i = 0; i < 6; i++) setMod(8, i, ((fmt >> (14 - i)) & 1) === 1, true);
  setMod(8, 7, ((fmt >> 8) & 1) === 1, true);
  setMod(8, 8, ((fmt >> 7) & 1) === 1, true);
  setMod(7, 8, ((fmt >> 6) & 1) === 1, true);
  for (let i = 0; i < 6; i++) setMod(5 - i, 8, ((fmt >> (5 - i)) & 1) === 1, true);
  for (let i = 0; i < 7; i++) setMod(size - 1 - i, 8, ((fmt >> (14 - i)) & 1) === 1, true);
  for (let i = 0; i < 8; i++) setMod(8, size - 8 + i, ((fmt >> (7 - i)) & 1) === 1, true);

  return { size, grid };
}

export function createQrSvg(text, pixelSize = 200) {
  const { size, grid } = encodeMatrix(text);
  const quiet = 3;
  const view = size + quiet * 2;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${view} ${view}`);
  svg.setAttribute('width', String(pixelSize));
  svg.setAttribute('height', String(pixelSize));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code');

  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', String(view));
  bg.setAttribute('height', String(view));
  bg.setAttribute('fill', '#ffffff');
  svg.appendChild(bg);

  let d = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c] === 1) d += `M${c + quiet},${r + quiet}h1v1h-1z`;
    }
  }
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#111111');
  svg.appendChild(path);
  return svg;
}
