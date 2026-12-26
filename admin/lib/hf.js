/* ========================================================================
   HUGGING FACE — checks for live project demos
   ------------------------------------------------------------------------
   Projects can use a Hugging Face Space (embedded app) or a model that runs
   in the visitor's browser (Transformers.js) as their live demo. The admin
   uses these checks to tell you, before you publish, whether visitors will
   actually be able to use them: the Space exists, is public and running;
   the model is public, has browser-ready ONNX weights, and how big the
   download is. Public data only; no token is sent.
   ======================================================================== */
'use strict';

const API = 'https://huggingface.co/api';

// Tasks the site's in-browser demo screens support (docs/src/js/live-demos.js).
const BROWSER_TASKS = [
    { value: 'object-detection', label: 'Object detection (image → boxes)', kind: 'vision' },
    { value: 'image-classification', label: 'Image classification (image → labels)', kind: 'vision' },
    { value: 'automatic-speech-recognition', label: 'Speech recognition (audio → text)', kind: 'audio' },
    { value: 'audio-classification', label: 'Audio classification (audio → labels)', kind: 'audio' },
    { value: 'text-generation', label: 'Text generation (prompt → text)', kind: 'text' },
    { value: 'text2text-generation', label: 'Text-to-text (e.g. T5, translation)', kind: 'text' },
    { value: 'summarization', label: 'Summarization (text → summary)', kind: 'text' },
    { value: 'text-classification', label: 'Text classification (text → labels)', kind: 'text' },
    { value: 'token-classification', label: 'Named entities (text → tagged words)', kind: 'text' }
];
const DTYPES = [
    { value: 'q8', label: '8-bit (smallest that works everywhere)' },
    { value: 'q4', label: '4-bit (smaller, slightly less accurate)' },
    { value: 'fp16', label: 'fp16 (half size, full quality)' },
    { value: 'fp32', label: 'fp32 (full size)' }
];
const WARN_MB = 100, MAX_MB = 300; // download size limits for in-browser models
const DTYPE_SUFFIX = { fp32: '', fp16: '_fp16', q8: '_quantized', q4: '_q4' };

const ID = '[A-Za-z0-9][\\w.-]*';

/** "owner/name" from "owner/name" or a huggingface.co/spaces/... link; null if neither. */
function parseSpaceId(input) {
    const s = String(input || '').trim().replace(/\/+$/, '');
    let m = s.match(new RegExp(`^https?://(?:www\\.)?huggingface\\.co/spaces/(${ID})/(${ID})(?:[/?#].*)?$`));
    if (m) return `${m[1]}/${m[2]}`;
    m = s.match(new RegExp(`^(${ID})/(${ID})$`));
    return m ? `${m[1]}/${m[2]}` : null;
}

/** "owner/name" from "owner/name" or a huggingface.co/<owner>/<name> link; null if neither. */
function parseModelId(input) {
    const s = String(input || '').trim().replace(/\/+$/, '');
    let m = s.match(new RegExp(`^https?://(?:www\\.)?huggingface\\.co/(${ID})/(${ID})(?:[/?#].*)?$`));
    if (m && !['spaces', 'datasets', 'docs', 'blog', 'papers', 'models'].includes(m[1])) return `${m[1]}/${m[2]}`;
    m = s.match(new RegExp(`^(${ID})/(${ID})$`));
    return m ? `${m[1]}/${m[2]}` : null;
}

/** The address a Space's app is served from: https://<owner>-<name>.hf.space */
function spaceHost(id) {
    return `https://${id.replace('/', '-').toLowerCase().replace(/[^a-z0-9-]/g, '-')}.hf.space`;
}

const cache = new Map();
async function getJson(url, ms = 7000) {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < 60000) return hit.value;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    let value;
    try {
        const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
        value = { status: res.status, json: res.ok ? await res.json() : null };
    } catch (e) {
        value = { status: 0, json: null, error: e.name === 'AbortError' ? 'timed out' : e.message };
    } finally { clearTimeout(timer); }
    if (value.status) cache.set(url, { at: Date.now(), value });
    return value;
}

const unreachable = r => ({ ok: null, level: 'unknown', message: `Couldn't reach Hugging Face to check this (${r.error || 'network error'}). It will still be published as entered.` });

async function checkSpace(input) {
    const id = parseSpaceId(input);
    if (!id) return { ok: false, level: 'error', message: 'Enter the Space as owner/name (e.g. abtExp/crowd-counting) or paste its huggingface.co/spaces/… link.' };
    const r = await getJson(`${API}/spaces/${id}`);
    const page = `https://huggingface.co/spaces/${id}`;
    if (!r.status) return { ...unreachable(r), id, page, url: spaceHost(id) };
    if (r.status === 401 || r.status === 403 || r.status === 404) {
        return { ok: false, level: 'error', id, page, message: 'Space not found, or it is private. Visitors can only use public Spaces.' };
    }
    if (!r.json) return { ok: null, level: 'unknown', id, page, message: `Hugging Face answered ${r.status}.` };
    const j = r.json;
    const stage = (j.runtime && j.runtime.stage) || 'UNKNOWN';
    const hardware = j.runtime && j.runtime.hardware && (j.runtime.hardware.current || j.runtime.hardware.requested);
    const host = j.host || (j.subdomain ? `https://${j.subdomain}.hf.space` : spaceHost(id));
    const base = { id, page, url: host, sdk: j.sdk, stage, hardware };
    if (j.private) return { ...base, ok: false, level: 'error', message: 'This Space is private. Make it public so visitors can use it.' };
    if (host.replace(/\/$/, '') !== spaceHost(id)) {
        return { ...base, ok: false, level: 'error', message: `This Space is served from ${host}, which the site can't derive from its name. Use "Embedded URL" with that address instead.` };
    }
    if (/^RUNNING/.test(stage)) return { ...base, ok: true, level: 'ok', message: `Running (${j.sdk || 'app'}${hardware ? ' on ' + hardware : ''}).` };
    if (stage === 'SLEEPING' || stage === 'STOPPED') {
        return { ...base, ok: true, level: 'warn', message: 'Sleeping. It wakes when a visitor opens the demo; on free hardware that can take 30 s to a few minutes, and the site shows a "waking up" message meanwhile.' };
    }
    if (stage === 'BUILDING' || stage === 'APP_STARTING') return { ...base, ok: true, level: 'warn', message: 'Building / starting right now. Check again in a minute.' };
    if (stage === 'PAUSED') return { ...base, ok: false, level: 'error', message: 'Paused by its owner. Visitors will get the fallback until you restart it.' };
    return { ...base, ok: false, level: 'error', message: `Not working (${stage.toLowerCase().replace(/_/g, ' ')}). Fix it on Hugging Face; visitors get the fallback meanwhile.` };
}

const sameTask = (a, b) => a === b || (new Set(['text2text-generation', 'summarization', 'translation']).has(a) && new Set(['text2text-generation', 'summarization', 'translation']).has(b));

async function checkModel(input, task, dtype = 'q8') {
    const id = parseModelId(input);
    if (!id) return { ok: false, level: 'error', message: 'Enter the model as owner/name (e.g. Xenova/detr-resnet-50, or openai-community/gpt2 rather than gpt2) or paste its huggingface.co link.' };
    const page = `https://huggingface.co/${id}`;
    const r = await getJson(`${API}/models/${id}`);
    if (!r.status) return { ...unreachable(r), id, page };
    if (r.status === 401 || r.status === 403 || r.status === 404) return { ok: false, level: 'error', id, page, message: 'Model not found, or it is private. Visitors can only download public models.' };
    if (!r.json) return { ok: null, level: 'unknown', id, page, message: `Hugging Face answered ${r.status}.` };
    const j = r.json;
    if (j.private) return { ok: false, level: 'error', id, page, message: 'This model is private. Make it public so visitors can download it.' };
    if (j.gated) return { ok: false, level: 'error', id, page, message: 'This model is gated (needs sign-in / accepting terms), so visitors can\'t download it in the browser.' };

    const tree = await getJson(`${API}/models/${id}/tree/main/onnx`);
    const files = tree.status === 200 && Array.isArray(tree.json) ? tree.json.filter(f => f.type === 'file') : [];
    const onnx = files.filter(f => /\.onnx(_data(_\d+)?)?$/.test(f.path));
    const pipelineTag = j.pipeline_tag || null;
    const base = { id, page, pipelineTag, library: j.library_name || null };
    if (!onnx.length) {
        return { ...base, ok: false, level: 'error', message: 'No browser-ready weights (no onnx/ folder), so it can\'t run in the browser. Look for a Transformers.js version of it (e.g. under onnx-community/ or Xenova/), or export it to ONNX.' };
    }
    const sizeOf = f => (f.lfs && f.lfs.size) || f.size || 0;
    const known = Object.values(DTYPE_SUFFIX).filter(Boolean);
    // "onnx/decoder_model_merged_quantized.onnx_data" → { base: "decoder_model_merged", dtype: "q8" }
    const parsed = onnx.map(f => {
        const stem = f.path.replace(/^onnx\//, '').replace(/\.onnx(_data(_\d+)?)?$/, '');
        const d = Object.keys(DTYPE_SUFFIX).find(k => DTYPE_SUFFIX[k] && stem.endsWith(DTYPE_SUFFIX[k]));
        if (d) return { f, dtype: d, base: stem.slice(0, -DTYPE_SUFFIX[d].length) };
        if (/_(int8|uint8|bnb4|q4f16)$/.test(stem) || known.some(k => stem.endsWith(k))) return null; // other formats
        return { f, dtype: 'fp32', base: stem };
    }).filter(Boolean);
    // Only the files Transformers.js actually loads: the single "model", or an
    // encoder plus the merged decoder (not every alternative export in the repo).
    const needed = d => {
        const bases = new Set(parsed.filter(x => x.dtype === d).map(x => x.base));
        if (bases.has('model')) return ['model'];
        const dec = bases.has('decoder_model_merged') ? 'decoder_model_merged' : bases.has('decoder_model') ? 'decoder_model' : null;
        if (dec) return (bases.has('encoder_model') ? ['encoder_model'] : []).concat(dec);
        return [...bases];
    };
    const forDtype = d => { const want = needed(d); return parsed.filter(x => x.dtype === d && want.includes(x.base)).map(x => x.f); };
    const available = DTYPES.map(d => d.value).filter(d => forDtype(d).length);
    const chosen = forDtype(dtype);
    if (!chosen.length) {
        return { ...base, ok: false, level: 'error', available, message: `No ${dtype} weights in this model. Available: ${available.join(', ') || 'none of the standard ones'}. Pick one of those under "Precision".` };
    }
    const mb = Math.round(chosen.reduce((s, f) => s + sizeOf(f), 0) / 1e6);
    const size = { id, page, pipelineTag, available, sizeMB: mb };
    const notes = [];
    let level = 'ok';
    if (pipelineTag && task && !sameTask(pipelineTag, task)) { level = 'warn'; notes.push(`It's tagged "${pipelineTag}", not "${task}"; check the task.`); }
    // Browser demos are for small models; anything bigger belongs in a Space.
    if (mb > MAX_MB) { level = 'error'; notes.push(`Too big for a browser demo: every new visitor would download ${mb} MB. Use a smaller model or precision, or host it as a Space.`); }
    else if (mb > WARN_MB) { if (level === 'ok') level = 'warn'; notes.push(`That's on the heavy side for a browser demo (aim for under ${WARN_MB} MB). A smaller precision, or a Space, would load faster.`); }
    const lead = level === 'error' ? `${mb} MB (${dtype}).` : `Runs in the browser · ${mb} MB download (${dtype}) · cached after the first visit.`;
    return { ...size, ok: level !== 'error', level, message: [lead].concat(notes).join(' ') };
}

/** Checks for every live demo in the content (used by the review screen). */
async function checkDemos(content) {
    const projects = (content.portfolio && content.portfolio.projects) || [];
    const jobs = projects.map(async (p, i) => {
        const name = `P.${String(i + 1).padStart(2, '0')} ${p.shortTitle}`;
        if (p.demoType === 'space') return { project: name, index: i, kind: 'Space', ...(await checkSpace(p.demoSpace)) };
        if (p.demoType === 'model') return { project: name, index: i, kind: 'Model', ...(await checkModel(p.demoModel, p.demoTask, p.demoDtype)) };
        return null;
    });
    return (await Promise.all(jobs)).filter(Boolean);
}

module.exports = { BROWSER_TASKS, DTYPES, parseSpaceId, parseModelId, spaceHost, checkSpace, checkModel, checkDemos };
