/* ========================================================================
   PORTRAIT TOOLS — turn any photo into the hero's animated portrait
   ------------------------------------------------------------------------
   1. Background removal + part finding with MediaPipe's multiclass selfie
      segmenter (runs in this browser tab: hair, face skin, body skin,
      clothes, accessories). The library and model download on first use
      (~20 MB, then cached by the browser).
      Already-transparent PNGs keep their own alpha; if the model can't be
      loaded (offline) a simple plain-backdrop remover is used instead.
   2. Crop to the person, cap the size, and guess the four detection boxes
      (hair, glasses, face, shirt) on the site's 0..1000 grid.
   The admin uploads the PNG; the build (admin/lib/portrait.js) regenerates
   the points, k-means clusters and centroids from it.
   ======================================================================== */
(() => {
    'use strict';

    const MP_VERSION = '1.5.0';
    const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
    const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
    const CLS = { background: 0, hair: 1, bodySkin: 2, faceSkin: 3, clothes: 4, other: 5 };
    const MAX_INPUT = 1600;   // px, longest side analysed
    const MAX_OUTPUT = 760;   // px, longest side of the saved cutout (~2x its on-screen size)

    let segmenterPromise = null;
    function getSegmenter() {
        if (!segmenterPromise) {
            segmenterPromise = (async () => {
                const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
                const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
                return vision.ImageSegmenter.createFromOptions(fileset, {
                    baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' },
                    runningMode: 'IMAGE',
                    outputCategoryMask: true,
                    outputConfidenceMasks: true
                });
            })();
            segmenterPromise.catch(() => { segmenterPromise = null; }); // allow a retry later
        }
        return segmenterPromise;
    }

    function canvas(w, h) {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        return c;
    }

    async function loadImage(file) {
        const url = URL.createObjectURL(file);
        try {
            const img = new Image();
            img.decoding = 'async';
            img.src = url;
            await img.decode();
            return img;
        } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }

    // ------------------------------------------------------------ masks
    /** Keep only the largest connected blob of `mask` (Uint8 0/1). */
    function largestComponent(mask, w, h) {
        const label = new Int32Array(w * h);
        const queue = new Int32Array(w * h);
        let best = 0, bestSize = 0, next = 0;
        for (let i = 0; i < w * h; i++) {
            if (!mask[i] || label[i]) continue;
            next++;
            let head = 0, tail = 0, size = 0;
            queue[tail++] = i; label[i] = next;
            while (head < tail) {
                const p = queue[head++]; size++;
                const x = p % w, y = (p / w) | 0;
                if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = next; queue[tail++] = p - 1; }
                if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = next; queue[tail++] = p + 1; }
                if (y > 0 && mask[p - w] && !label[p - w]) { label[p - w] = next; queue[tail++] = p - w; }
                if (y < h - 1 && mask[p + w] && !label[p + w]) { label[p + w] = next; queue[tail++] = p + w; }
            }
            if (size > bestSize) { bestSize = size; best = next; }
        }
        const out = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) out[i] = label[i] === best ? 1 : 0;
        return { mask: out, size: bestSize };
    }

    /**
     * Fallback for photos on a plain backdrop: flood-fill in from the edges,
     * taking only pixels close to a colour actually seen on the border, so a
     * low-contrast outline doesn't let the fill leak into the person.
     */
    function plainBackdropAlpha(px, w, h, tolerance = 26) {
        const border = [];
        const take = i => border.push([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
        const step = Math.max(1, Math.round((w + h) / 400));
        for (let x = 0; x < w; x += step) take(x);                          // top
        for (let y = 0; y < h; y += step) { take(y * w); take(y * w + w - 1); } // sides
        const seeds = [];
        for (let x = 0; x < w; x += step) seeds.push(x);
        for (let y = 0; y < h; y += step) seeds.push(y * w, y * w + w - 1);
        const tol2 = tolerance * tolerance;
        const nearBorder = q => {
            const r = px[q * 4], g = px[q * 4 + 1], b = px[q * 4 + 2];
            for (const c of border) { const dr = r - c[0], dg = g - c[1], db = b - c[2]; if (dr * dr + dg * dg + db * db <= tol2) return true; }
            return false;
        };
        const bg = new Uint8Array(w * h);
        const queue = new Int32Array(w * h);
        let head = 0, tail = 0;
        for (const s of seeds) if (!bg[s] && nearBorder(s)) { bg[s] = 1; queue[tail++] = s; }
        while (head < tail) {
            const p = queue[head++];
            const x = p % w, y = (p / w) | 0;
            for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
                if (q >= 0 && !bg[q] && nearBorder(q)) { bg[q] = 1; queue[tail++] = q; }
            }
        }
        const alpha = new Float32Array(w * h);
        for (let i = 0; i < w * h; i++) alpha[i] = bg[i] ? 0 : 1;
        return alpha;
    }

    // ------------------------------------------------------------ boxes
    /** Robust bbox (2nd–98th percentile) of pixels where test(i) is true; null if too few. */
    function bbox(w, h, test, minCount) {
        const xs = [], ys = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (test(y * w + x, x, y)) { xs.push(x); ys.push(y); }
        if (xs.length < minCount) return null;
        xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
        const q = (a, t) => a[Math.min(a.length - 1, Math.floor(a.length * t))];
        return { x0: q(xs, 0.02), y0: q(ys, 0.02), x1: q(xs, 0.98), y1: q(ys, 0.98), n: xs.length };
    }
    const union = (a, b) => (!a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

    /** Silhouette-only guess (no part classes): head on top, shirt from the neck down. */
    function boxesFromSilhouette(alpha, w, h) {
        const rows = [];
        for (let y = 0; y < h; y++) {
            let x0 = -1, x1 = -1;
            for (let x = 0; x < w; x++) if (alpha[y * w + x] > 0.5) { if (x0 < 0) x0 = x; x1 = x; }
            rows.push(x0 < 0 ? null : [x0, x1]);
        }
        const top = rows.findIndex(Boolean);
        const width = y => (rows[y] ? rows[y][1] - rows[y][0] : 0);
        // neck = narrowest row between 30% and 75% of the figure
        let neck = Math.round(top + (h - top) * 0.55), nw = Infinity;
        for (let y = Math.round(top + (h - top) * 0.3); y < top + (h - top) * 0.75; y++) if (rows[y] && width(y) < nw) { nw = width(y); neck = y; }
        let hx0 = w, hx1 = 0;
        for (let y = top; y < neck; y++) if (rows[y]) { hx0 = Math.min(hx0, rows[y][0]); hx1 = Math.max(hx1, rows[y][1]); }
        const headH = neck - top;
        const head = { x0: hx0, y0: top, x1: hx1, y1: neck };
        const face = { x0: hx0 + (hx1 - hx0) * 0.1, y0: top + headH * 0.3, x1: hx1 - (hx1 - hx0) * 0.1, y1: neck };
        let sx0 = w, sx1 = 0;
        for (let y = neck; y < h; y++) if (rows[y]) { sx0 = Math.min(sx0, rows[y][0]); sx1 = Math.max(sx1, rows[y][1]); }
        return {
            hair: { x0: head.x0, y0: top, x1: head.x1, y1: top + headH * 0.42 },
            face,
            glasses: { x0: face.x0 - (face.x1 - face.x0) * 0.05, y0: face.y0 + (face.y1 - face.y0) * 0.22, x1: face.x1 + (face.x1 - face.x0) * 0.05, y1: face.y0 + (face.y1 - face.y0) * 0.45 },
            shirt: { x0: sx0, y0: neck + (h - neck) * 0.05, x1: sx1, y1: h - 1 }
        };
    }

    function boxesFromClasses(cat, alpha, w, h) {
        const inside = i => alpha[i] > 0.5;
        const min = Math.max(40, w * h * 0.002);
        const sil = boxesFromSilhouette(alpha, w, h);
        let skin = bbox(w, h, i => inside(i) && cat[i] === CLS.faceSkin, min);
        if (!skin) return sil;
        const fh = skin.y1 - skin.y0, fw = skin.x1 - skin.x0;
        // beards are classed as hair: below the eyes and within the face columns they belong to the face
        const beard = bbox(w, h, (i, x, y) => inside(i) && cat[i] === CLS.hair && y > skin.y0 + fh * 0.5 && x > skin.x0 - fw * 0.1 && x < skin.x1 + fw * 0.1, min * 0.5);
        const face = union(skin, beard);
        const hair = bbox(w, h, (i, x, y) => inside(i) && cat[i] === CLS.hair && y < skin.y0 + fh * 0.45, min) || sil.hair;
        const accessories = bbox(w, h, (i, x, y) => inside(i) && cat[i] === CLS.other && y > face.y0 && y < face.y0 + (face.y1 - face.y0) * 0.65 && x > face.x0 - fw * 0.2 && x < face.x1 + fw * 0.2, min * 0.3);
        const ffh = face.y1 - face.y0;
        const glasses = accessories && (accessories.x1 - accessories.x0) > fw * 0.5
            ? { x0: accessories.x0, y0: accessories.y0, x1: accessories.x1, y1: accessories.y1 }
            : { x0: face.x0 - fw * 0.05, y0: face.y0 + ffh * 0.24, x1: face.x1 + fw * 0.05, y1: face.y0 + ffh * 0.5 }; // eye band
        const shirt = bbox(w, h, (i, x, y) => inside(i) && cat[i] === CLS.clothes && y > face.y0 + ffh * 0.6, min) || sil.shirt;
        return { hair, glasses, face, shirt };
    }

    function toGrid(b, w, h) {
        const c = (v, d) => Math.max(0, Math.min(1000, Math.round(v / d * 1000)));
        const r = [c(b.x0, w), c(b.y0, h), c(b.x1 + 1, w), c(b.y1 + 1, h)];
        if (r[2] - r[0] < 20) r[2] = Math.min(1000, r[0] + 20);
        if (r[3] - r[1] < 20) r[3] = Math.min(1000, r[1] + 20);
        return r;
    }

    // ------------------------------------------------------------ main
    /**
     * Process a photo. Returns { png (data URL), width, height, boxes: {hair,glasses,face,shirt} (0..1000), method, note }.
     */
    async function processPhoto(file, onStatus = () => {}) {
        onStatus('Reading the photo…');
        const img = await loadImage(file);
        const scale = Math.min(1, MAX_INPUT / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
        const src = canvas(w, h);
        const sctx = src.getContext('2d', { willReadFrequently: true });
        sctx.drawImage(img, 0, 0, w, h);
        const px = sctx.getImageData(0, 0, w, h).data;
        let transparent = 0;
        for (let i = 3; i < px.length; i += 4) if (px[i] < 250) transparent++;
        const hasAlpha = transparent > w * h * 0.03;

        let alpha = new Float32Array(w * h), cat = null, method, note = '';
        try {
            onStatus('Loading the segmentation model (first time only, ~20 MB)…');
            const seg = await getSegmenter();
            onStatus('Finding you in the photo…');
            // the model expects an opaque image: put transparent photos on white
            const flat = canvas(w, h);
            const fctx = flat.getContext('2d');
            fctx.fillStyle = '#fff'; fctx.fillRect(0, 0, w, h); fctx.drawImage(src, 0, 0);
            const result = seg.segment(flat);
            const bgConf = result.confidenceMasks[CLS.background].getAsFloat32Array();
            cat = new Uint8Array(result.categoryMask.getAsUint8Array());
            for (let i = 0; i < w * h; i++) {
                alpha[i] = hasAlpha ? px[i * 4 + 3] / 255 : Math.max(0, Math.min(1, ((1 - bgConf[i]) - 0.3) / 0.4));
            }
            if (result.close) result.close();
            method = hasAlpha ? 'your transparency + AI part detection' : 'AI background removal';
        } catch (e) {
            console.warn('Segmentation model unavailable:', e);
            if (hasAlpha) {
                for (let i = 0; i < w * h; i++) alpha[i] = px[i * 4 + 3] / 255;
                method = 'your transparency';
            } else {
                alpha = plainBackdropAlpha(px, w, h);
                method = 'simple backdrop removal';
                note = 'The AI model could not be loaded (offline?), so a plain-backdrop remover was used. For best results, upload a PNG with a transparent background, or try again online.';
            }
            if (!note) note = 'The AI model could not be loaded, so the boxes were estimated from your outline. Drag them into place.';
        }

        onStatus('Cropping and placing the detection boxes…');
        const hard = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) hard[i] = alpha[i] > 0.5 ? 1 : 0;
        const { mask: body, size } = largestComponent(hard, w, h);
        if (size < w * h * 0.02) {
            throw new Error(method === 'simple backdrop removal'
                ? 'Without the AI model (it could not be loaded) the background could not be separated from you. Try again online, or upload a PNG with a transparent background.'
                : 'No person found in the photo. Try a clearer, front-facing photo.');
        }
        // drop stray blobs, keep soft edges near the body
        for (let i = 0; i < w * h; i++) if (!body[i] && alpha[i] > 0.5) alpha[i] = 0;

        let x0 = w, y0 = h, x1 = 0, y1 = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (body[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        // the simple remover can't tell clothes from a similar wall: a head-and-shoulders
        // cutout should reach the bottom of the photo and fill most of its height
        if (method === 'simple backdrop removal' && (y1 < h * 0.95 || y1 - y0 < h * 0.5)) {
            throw new Error('Without the AI model (it could not be loaded) your outline could not be separated from the background. Try again online, or upload a PNG with a transparent background.');
        }
        const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.01);
        x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
        const cw = x1 - x0 + 1, ch = y1 - y0 + 1;

        // cutout at analysis resolution
        const cut = canvas(cw, ch);
        const cctx = cut.getContext('2d');
        const out = cctx.createImageData(cw, ch);
        const cropAlpha = new Float32Array(cw * ch);
        const cropCat = cat ? new Uint8Array(cw * ch) : null;
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
            const si = (y + y0) * w + (x + x0), di = y * cw + x;
            out.data[di * 4] = px[si * 4]; out.data[di * 4 + 1] = px[si * 4 + 1]; out.data[di * 4 + 2] = px[si * 4 + 2];
            out.data[di * 4 + 3] = Math.round(alpha[si] * 255);
            cropAlpha[di] = alpha[si];
            if (cropCat) cropCat[di] = cat[si];
        }
        cctx.putImageData(out, 0, 0);

        const parts = cropCat ? boxesFromClasses(cropCat, cropAlpha, cw, ch) : boxesFromSilhouette(cropAlpha, cw, ch);
        const boxes = {};
        for (const k of ['hair', 'glasses', 'face', 'shirt']) boxes[k] = toGrid(parts[k], cw, ch);

        // final size
        const s = Math.min(1, MAX_OUTPUT / Math.max(cw, ch));
        const fw = Math.round(cw * s), fh = Math.round(ch * s);
        const fin = canvas(fw, fh);
        const fin2 = fin.getContext('2d');
        fin2.imageSmoothingQuality = 'high';
        fin2.drawImage(cut, 0, 0, fw, fh);
        return { png: fin.toDataURL('image/png'), width: fw, height: fh, boxes, method, note };
    }

    window.PortraitTools = { processPhoto, BOX_COLORS: { hair: '#2bb36f', glasses: '#7d6bff', face: '#ff6b4a', shirt: '#4dabf7' } };
})();
