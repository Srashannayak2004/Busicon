/* Runtime app-icon generator — zero dependencies.
   Renders the Busicon mark (brand-blue rounded square, white geometric "b")
   straight to PNG using node:zlib. Called at boot; writes public/icons/*.png
   only if missing, so no binary files need to live in git. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

/* ---------- minimal PNG encoder (RGBA, 8-bit) ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++){
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf){
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data){
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}
function encodePng(w, h, rgba){
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++){
    raw[y * (w * 4 + 1)] = 0;                       // filter: none
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ---------- the Busicon mark ---------- */
/* Coverage test in unit space (0..1). Returns 0..1 alpha-ish membership. */
function sample(u, v, opts){
  const { cornerR, pad, glyphScale, opaqueBg } = opts;
  /* rounded-square background */
  let inBg;
  if (opaqueBg) inBg = true;
  else {
    const dx = Math.max(Math.abs(u - 0.5) - (0.5 - cornerR), 0);
    const dy = Math.max(Math.abs(v - 0.5) - (0.5 - cornerR), 0);
    inBg = (dx * dx + dy * dy) <= cornerR * cornerR;
  }
  if (!inBg) return { bg: false, glyph: false, v };
  /* geometric lowercase "b": stem + bowl annulus, scaled around center */
  const gx = (u - 0.5) / glyphScale + 0.5;
  const gy = (v - 0.5) / glyphScale + 0.5;
  const stemX1 = 0.335, stemX2 = 0.435, stemY1 = 0.20, stemY2 = 0.80;
  const inStem = gx >= stemX1 && gx <= stemX2 && gy >= stemY1 && gy <= stemY2;
  const cx = 0.52, cy = 0.615, rOut = 0.195, rIn = 0.095;
  const dd = (gx - cx) * (gx - cx) + (gy - cy) * (gy - cy);
  const inBowl = dd <= rOut * rOut && dd >= rIn * rIn && gx >= stemX1;
  return { bg: true, glyph: inStem || inBowl, v };
}
function lerp(a, b, t){ return Math.round(a + (b - a) * t); }

function renderIcon(size, { pad = 0, opaqueBg = false } = {}){
  const rgba = Buffer.alloc(size * size * 4);
  const SS = 3;                                      // 3×3 supersampling
  const top = [92, 126, 245], bottom = [43, 70, 190]; // brand gradient
  for (let py = 0; py < size; py++){
    for (let px = 0; px < size; px++){
      let bgHits = 0, glyphHits = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++){
        const u0 = (px + (sx + 0.5) / SS) / size;
        const v0 = (py + (sy + 0.5) / SS) / size;
        /* apply padding (maskable safe zone): shrink content toward center */
        const u = (u0 - 0.5) / (1 - pad * 2) + 0.5;
        const v = (v0 - 0.5) / (1 - pad * 2) + 0.5;
        const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
        const s = inside ? sample(u, v, { cornerR: 0.225, pad, glyphScale: 1, opaqueBg }) : { bg: opaqueBg, glyph: false, v: v0 };
        if (s.bg || opaqueBg) bgHits++;
        if (s.glyph) glyphHits++;
      }
      const total = SS * SS;
      const bgA = bgHits / total, glA = glyphHits / total;
      const i = (py * size + px) * 4;
      if (bgA <= 0 && !opaqueBg){ rgba[i + 3] = 0; continue; }
      const t = py / size;
      let r = lerp(top[0], bottom[0], t), g = lerp(top[1], bottom[1], t), b = lerp(top[2], bottom[2], t);
      /* blend glyph white over background */
      r = lerp(r, 255, glA); g = lerp(g, 255, glA); b = lerp(b, 255, glA);
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b;
      rgba[i + 3] = opaqueBg ? 255 : Math.round(bgA * 255);
    }
  }
  return encodePng(size, size, rgba);
}

function ensureIcons(dir){
  fs.mkdirSync(dir, { recursive: true });
  const targets = [
    ['icon-192.png',        () => renderIcon(192)],
    ['icon-512.png',        () => renderIcon(512)],
    ['maskable-512.png',    () => renderIcon(512, { pad: 0.12 })],
    ['apple-touch-icon.png',() => renderIcon(180, { opaqueBg: true })],
    ['favicon-64.png',      () => renderIcon(64)]
  ];
  let made = 0;
  for (const [name, gen] of targets){
    const p = path.join(dir, name);
    if (!fs.existsSync(p)){ fs.writeFileSync(p, gen()); made++; }
  }
  if (made) console.log('[icons] generated ' + made + ' app icon(s)');
}

module.exports = { ensureIcons };
