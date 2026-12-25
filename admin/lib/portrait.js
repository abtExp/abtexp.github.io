/* ========================================================================
   PORTRAIT — generates docs/src/js/portrait-data.js from the hero cutout
   ------------------------------------------------------------------------
   The hero animation (docs/src/js/app.js, heroShowcase) reads
   window.PORTRAIT_DATA:

     cutout     transparent PNG drawn in the detection scene and sampled
                for the ML-terms calligram
     points     [x, y, r, g, b, cluster], x/y on a 0..1000 grid over the image
     centroids  where each cluster's centroid settles (0..1)
     boxes      the four detection boxes (hair, glasses, face, shirt)
     aspect     width / height of the image

   Points, clusters and centroids are derived from the PNG here, so changing
   the image regenerates every effect. Boxes and their labels come from
   admin/content.json (hero.portraitBoxes). The admin finds them with a
   segmentation model when you upload a photo; you can drag them.
   Zero dependencies: PNGs are decoded with Node's zlib.
   ======================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const SITE_DIR = path.join(ROOT, 'docs');
const DATA_FILE = path.join(SITE_DIR, 'src', 'js', 'portrait-data.js');
const UPLOADS = path.join(ROOT, 'admin', '.uploads');   // photos not saved into docs/ yet (git-ignored)
const GENERATED_RE = /^portrait-[0-9a-f]{12}\.png$/;      // images the builder created (safe to clean up)
const IMAGE_DIR = 'resources/images/';

const POINTS = 3900;
const K = 5;
// Where each cluster's label sits relative to its centroid is fixed in app.js
// (labelAnchors). These are the centroid spots that layout was tuned for; new
// portraits pull their centroids towards them so labels land in the same places.
const SLOT_TARGETS = [[0.399, 0.169], [0.618, 0.399], [0.512, 0.508], [0.476, 0.707], [0.663, 0.861]];
const BOX_IDS = ['hair', 'glasses', 'face', 'shirt'];

// ------------------------------------------------------------------ PNG decode
function decodePng(buf) {
    const SIG = '89504e470d0a1a0a';
    if (!Buffer.isBuffer(buf) || buf.length < 33 || buf.subarray(0, 8).toString('hex') !== SIG) throw new Error('Not a PNG file');
    let off = 8, ihdr = null, palette = null, trns = null;
    const idat = [];
    while (off + 8 <= buf.length) {
        const len = buf.readUInt32BE(off);
        const type = buf.toString('latin1', off + 4, off + 8);
        const data = buf.subarray(off + 8, off + 8 + len);
        off += 12 + len;
        if (type === 'IHDR') {
            ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
        } else if (type === 'PLTE') palette = data;
        else if (type === 'tRNS') trns = data;
        else if (type === 'IDAT') idat.push(data);
        else if (type === 'IEND') break;
    }
    if (!ihdr) throw new Error('PNG has no header');
    const { width, height, depth, color, interlace } = ihdr;
    if (depth !== 8 || interlace !== 0 || ![0, 2, 3, 4, 6].includes(color)) {
        throw new Error('Unsupported PNG (needs 8-bit, non-interlaced). Upload it through the admin, which converts it.');
    }
    if (width * height > 40e6) throw new Error('PNG is too large');
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
    const stride = width * channels;
    const raw = zlib.inflateSync(Buffer.concat(idat));
    if (raw.length < (stride + 1) * height) throw new Error('PNG data is truncated');
    const px = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const src = y * (stride + 1) + 1, dst = y * stride, prev = dst - stride;
        for (let x = 0; x < stride; x++) {
            const a = x >= channels ? px[dst + x - channels] : 0;
            const b = y > 0 ? px[prev + x] : 0;
            const c = x >= channels && y > 0 ? px[prev + x - channels] : 0;
            let v = raw[src + x];
            if (filter === 1) v += a;
            else if (filter === 2) v += b;
            else if (filter === 3) v += (a + b) >> 1;
            else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
            px[dst + x] = v & 255;
        }
    }
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0, j = 0; i < width * height; i++, j += channels) {
        let r, g, b, a = 255;
        if (color === 6) { r = px[j]; g = px[j + 1]; b = px[j + 2]; a = px[j + 3]; }
        else if (color === 2) { r = px[j]; g = px[j + 1]; b = px[j + 2]; if (trns && trns.length >= 6 && r === trns[1] && g === trns[3] && b === trns[5]) a = 0; }
        else if (color === 0) { r = g = b = px[j]; if (trns && trns.length >= 2 && r === trns[1]) a = 0; }
        else if (color === 4) { r = g = b = px[j]; a = px[j + 1]; }
        else { const k = px[j]; r = palette[k * 3]; g = palette[k * 3 + 1]; b = palette[k * 3 + 2]; a = trns && k < trns.length ? trns[k] : 255; }
        rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = a;
    }
    return { width, height, data: rgba };
}

// ------------------------------------------------------------------ generation
function rng(seedHex) {
    let s = parseInt(seedHex.slice(0, 8), 16) >>> 0;
    return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

function permutations(n) {
    if (n === 1) return [[0]];
    const out = [];
    for (const p of permutations(n - 1)) for (let i = 0; i < n; i++) out.push([...p.slice(0, i), n - 1, ...p.slice(i)]);
    return out;
}

/** Points, clusters and centroids for a cutout PNG (deterministic per image). */
function generateFromPng(buf) {
    const hash = sha(buf);
    const { width, height, data } = decodePng(buf);
    const rand = rng(hash);

    // 1. sample opaque pixels onto the 0..1000 grid
    const opaque = [];
    for (let i = 0; i < width * height; i++) if (data[i * 4 + 3] >= 160) opaque.push(i);
    if (opaque.length < 500) throw new Error('The portrait has almost no opaque pixels. Is the background removal too aggressive?');
    const seen = new Set();
    const pts = [];
    for (let tries = 0; pts.length < POINTS && tries < POINTS * 30; tries++) {
        const i = opaque[Math.floor(rand() * opaque.length)];
        const px = i % width, py = Math.floor(i / width);
        const x = Math.min(1000, Math.round((px + 0.5) / width * 1000));
        const y = Math.min(1000, Math.round((py + 0.5) / height * 1000));
        const key = x * 1001 + y;
        if (seen.has(key)) continue;
        seen.add(key);
        pts.push([x, y, data[i * 4], data[i * 4 + 1], data[i * 4 + 2], 0]);
    }

    // 2. k-means on colour (k-means++ seeding)
    const dist2 = (p, c) => (p[2] - c[0]) ** 2 + (p[3] - c[1]) ** 2 + (p[4] - c[2]) ** 2;
    const cents = [pts[Math.floor(rand() * pts.length)].slice(2, 5)];
    while (cents.length < K) {
        const d = pts.map(p => Math.min(...cents.map(c => dist2(p, c))));
        let r = rand() * d.reduce((a, b) => a + b, 0), idx = 0;
        while (idx < d.length - 1 && (r -= d[idx]) > 0) idx++;
        cents.push(pts[idx].slice(2, 5));
    }
    for (let it = 0; it < 40; it++) {
        let moved = false;
        for (const p of pts) {
            let best = 0, bd = Infinity;
            for (let k = 0; k < K; k++) { const d = dist2(p, cents[k]); if (d < bd) { bd = d; best = k; } }
            if (p[5] !== best) { p[5] = best; moved = true; }
        }
        for (let k = 0; k < K; k++) {
            const m = pts.filter(p => p[5] === k);
            if (!m.length) { // empty cluster: restart it on the worst-fitting point
                const far = pts.reduce((a, p) => (dist2(p, cents[p[5]]) > dist2(a, cents[a[5]]) ? p : a));
                cents[k] = far.slice(2, 5); far[5] = k; moved = true; continue;
            }
            cents[k] = [0, 1, 2].map(c => m.reduce((s, p) => s + p[2 + c], 0) / m.length);
        }
        if (!moved && it > 2) break;
    }

    // 3. map clusters onto label slots, then place each centroid on its own pixels
    const aspect = width / height;
    const mean = [...Array(K)].map((_, k) => {
        const m = pts.filter(p => p[5] === k);
        return [m.reduce((s, p) => s + p[0], 0) / m.length / 1000, m.reduce((s, p) => s + p[1], 0) / m.length / 1000];
    });
    const d2xy = (a, b) => ((a[0] - b[0]) * aspect) ** 2 + (a[1] - b[1]) ** 2;
    let bestPerm = null, bestCost = Infinity;
    for (const perm of permutations(K)) { // perm[slot] = cluster
        const cost = perm.reduce((s, k, slot) => s + d2xy(mean[k], SLOT_TARGETS[slot]), 0);
        if (cost < bestCost) { bestCost = cost; bestPerm = perm; }
    }
    const slotOf = [];
    bestPerm.forEach((k, slot) => { slotOf[k] = slot; });
    const centroids = bestPerm.map((k, slot) => {
        const goal = [0.35 * mean[k][0] + 0.65 * SLOT_TARGETS[slot][0], 0.35 * mean[k][1] + 0.65 * SLOT_TARGETS[slot][1]];
        let best = goal, bd = Infinity;
        for (const p of pts) if (p[5] === k) { const q = [p[0] / 1000, p[1] / 1000]; const d = d2xy(q, goal); if (d < bd) { bd = d; best = q; } }
        return [round(best[0], 3), round(best[1], 3)];
    });
    pts.forEach(p => { p[5] = slotOf[p[5]]; });

    return { aspect: round(aspect, 4), points: pts, centroids, cutAspect: round(aspect, 4), source: hash.slice(0, 12) };
}

// ------------------------------------------------------------------ files
/** Absolute path of a site image: docs/ first, then the upload staging folder. */
function resolveImage(rel) {
    rel = String(rel || '');
    if (!rel.startsWith(IMAGE_DIR) || rel.includes('..') || !/\.png$/i.test(rel)) return null;
    const inDocs = path.join(SITE_DIR, rel);
    if (fs.existsSync(inDocs)) return inDocs;
    const base = path.basename(rel);
    const staged = path.join(UPLOADS, base);
    return GENERATED_RE.test(base) && fs.existsSync(staged) ? staged : null;
}

function readData(file = DATA_FILE) {
    try {
        const s = fs.readFileSync(file, 'utf8');
        return JSON.parse(s.slice(s.indexOf('=') + 1, s.lastIndexOf(';')));
    } catch (e) { return null; }
}

// JSON with non-ASCII escaped (\u00b7), matching the original file
const asciiJson = v => JSON.stringify(v).replace(/[\u007f-\uffff]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));

const cache = new Map();

/**
 * Build the portrait-data.js text for `content`. The current file's points are
 * kept while the image is unchanged, so editing only labels never reshuffles
 * the animation. Returns { js, data, regenerated, imagePath }.
 */
function portraitJs(content) {
    const hero = content.hero || {};
    const rel = hero.portraitImage;
    const file = resolveImage(rel);
    if (!file) throw new Error(`Portrait image not found: ${rel}`);
    const buf = fs.readFileSync(file);
    const hash = sha(buf).slice(0, 12);
    const existing = readData();
    let base, regenerated = false;
    if (existing && existing.points && existing.cutout === './' + rel && (!existing.source || existing.source === hash)) {
        base = existing;
    } else {
        if (!cache.has(hash)) cache.set(hash, generateFromPng(buf));
        base = cache.get(hash);
        regenerated = true;
    }
    const boxes = (hero.portraitBoxes || []).map((b, i) => ({
        id: BOX_IDS.includes(b.id) ? b.id : BOX_IDS[i] || 'face',
        box: (b.box || [0, 0, 1000, 1000]).map(n => Math.max(0, Math.min(1000, Math.round(+n || 0)))),
        label: String(b.label || ''),
        conf: Math.max(0, Math.min(0.99, round(+b.conf || 0, 2))),
        side: b.side === 'right' ? 'right' : 'left'
    }));
    const data = { aspect: base.aspect, points: base.points, centroids: base.centroids, cutout: './' + rel, boxes, cutAspect: base.cutAspect };
    if (base.source) data.source = base.source;
    return { js: 'window.PORTRAIT_DATA=' + asciiJson(data) + ';', data, regenerated, imagePath: file };
}

/** Write the data file, copy a staged upload into docs/, drop stale generated images. */
function writePortrait(content) {
    const out = portraitJs(content);
    const rel = content.hero.portraitImage;
    const dest = path.join(SITE_DIR, rel);
    const changed = [];
    if (!fs.existsSync(dest)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(out.imagePath, dest);
        changed.push('docs/' + rel);
    }
    const before = fs.existsSync(DATA_FILE) ? fs.readFileSync(DATA_FILE, 'utf8') : '';
    if (before !== out.js) { fs.writeFileSync(DATA_FILE, out.js); changed.push('docs/src/js/portrait-data.js'); }
    const dir = path.join(SITE_DIR, IMAGE_DIR);
    for (const f of fs.readdirSync(dir)) {
        if (GENERATED_RE.test(f) && IMAGE_DIR + f !== rel) { fs.unlinkSync(path.join(dir, f)); changed.push('docs/' + IMAGE_DIR + f + ' (removed)'); }
    }
    return changed;
}

/** Stage an uploaded PNG (already cut out by the admin). Returns its site path. */
function stageUpload(buf) {
    const { width, height, data } = decodePng(buf); // throws if unusable
    if (width < 64 || height < 64) throw new Error('Image is too small (min 64×64).');
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] >= 160) opaque++;
    if (opaque < 500) throw new Error('The cutout is empty: no person was found.');
    const name = `portrait-${sha(buf).slice(0, 12)}.png`;
    fs.mkdirSync(UPLOADS, { recursive: true });
    fs.writeFileSync(path.join(UPLOADS, name), buf);
    return { path: IMAGE_DIR + name, width, height };
}

module.exports = { decodePng, generateFromPng, portraitJs, writePortrait, stageUpload, resolveImage, readData, DATA_FILE, BOX_IDS, IMAGE_DIR };
