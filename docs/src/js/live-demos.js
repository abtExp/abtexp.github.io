/* ========================================================================
   LIVE DEMOS — real projects inside the demo modal
   ------------------------------------------------------------------------
   Loaded by app.js the first time someone opens a live demo. Configured
   per project in the admin builder (Work / Projects → Live demo):

     mountSpace  a Hugging Face Space (Gradio / Streamlit / Docker app),
                 embedded in the modal. Sleeping Spaces show a "waking up"
                 state; broken / paused ones offer the built-in animation.
     mountModel  a Hugging Face model that runs in the visitor's browser
                 with Transformers.js: downloaded once, cached, no server.
                 Image, audio and text tasks each get a small demo screen.

   Built only from the demo styles style.css already has (demo-stage,
   demo-hud, demo-controls, demo-btn, demo-hint, codegen-*, plate-readout,
   vad-state), so live demos look like the built-in ones.
   ======================================================================== */

const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const SPACE_API = 'https://huggingface.co/api/spaces/';
const COLORS = ['57,252,155', '255,107,74', '125,107,255', '255,179,71', '77,171,247', '45,212,191'];

const TASK_KIND = {
    'object-detection': 'vision', 'image-classification': 'vision',
    'automatic-speech-recognition': 'audio', 'audio-classification': 'audio',
    'text-generation': 'text', 'text2text-generation': 'text', 'summarization': 'text',
    'text-classification': 'text', 'token-classification': 'text'
};

// ------------------------------------------------------------------ helpers
function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
}
const isDark = () => document.body.classList.contains('dark-theme');
const small = () => window.matchMedia('(max-width: 576px)').matches;
const fmtMs = ms => (ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s');
const bar = (label, score, width) => `${String(label).padEnd(width)} ${'█'.repeat(Math.max(1, Math.round(score * 20)))} ${score.toFixed(2)}`;

function button(text, ghost, onClick) {
    const b = el('button', 'demo-btn' + (ghost ? ' demo-btn-ghost' : ''), text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
}

/** The demo HUD (top-left info box): fixed rows plus replaceable result rows. */
function hud(parent, rows) {
    const box = el('div', 'demo-hud');
    const vals = {};
    for (const [key, label] of rows) {
        const row = el('div', 'hud-row');
        row.append(el('span', 'hud-label mono dim', label));
        vals[key] = row.appendChild(el('span', 'hud-val mono', '–'));
        box.append(row);
    }
    let extra = [];
    parent.append(box);
    return {
        el: box,
        set(key, text) { if (vals[key]) vals[key].textContent = text; },
        results(list) {
            extra.forEach(r => r.remove());
            extra = list.map(([label, value]) => {
                const row = el('div', 'hud-row');
                row.append(el('span', 'hud-label mono dim', label), el('span', 'hud-val mono', value));
                box.append(row);
                return row;
            });
        }
    };
}

/** Status pill (the VAD demo's style): active = mint, otherwise grey. */
function statusPill(parent) {
    const pill = el('div', 'vad-state silence');
    pill.append(el('span', 'state-dot'));
    const text = pill.appendChild(el('span', 'state-text mono', 'LOADING'));
    parent.append(pill);
    return (label, active) => { text.textContent = label; pill.classList.toggle('silence', !active); };
}

// ------------------------------------------------------------------ Spaces
/**
 * Embed a Hugging Face Space. Its status comes from the public Hub API:
 * running → show it; sleeping / building → load it (which wakes it) and
 * show "waking up" until it runs; paused / broken / private → message,
 * link, and the built-in animation if one is configured.
 */
export function mountSpace(body, ds, { fallback }) {
    const id = ds.demoSpace;
    const host = ds.demoHost;
    const page = 'https://huggingface.co/spaces/' + id;
    const stage = el('div', 'demo-stage');
    body.append(stage);
    const info = hud(stage, [['space', 'space'], ['status', 'status']]);
    info.set('space', id);
    info.set('status', 'checking…');
    const hint = el('div', 'demo-hint mono', 'connecting to hugging face…');
    stage.append(hint);

    let frame = null, loaded = false, running = false, dead = false, waitStart = 0;
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
    const src = () => host + (host.includes('?') ? '&' : '?') + '__theme=' + (isDark() ? 'dark' : 'light');

    function reveal() { // the app is up: get the overlays out of its way
        info.el.remove();
        hint.remove();
    }
    function load() {
        loaded = false;
        if (!frame) {
            frame = document.createElement('iframe');
            frame.title = ds.demoTitle || 'Live demo';
            frame.width = '100%';
            frame.height = small() ? '360' : '460';
            frame.setAttribute('frameborder', '0');
            frame.allow = 'accelerometer; autoplay; camera; clipboard-write; encrypted-media; microphone; fullscreen';
            frame.addEventListener('load', () => { loaded = true; if (running) later(reveal, 600); });
            stage.prepend(frame);
        }
        frame.src = src();
    }
    function unavailable(reason) {
        if (frame) { frame.remove(); frame = null; }
        info.set('status', 'unavailable');
        hint.textContent = reason;
        const controls = el('div', 'demo-controls');
        if (ds.demoFallback) controls.append(button('show simulation', false, () => fallback(ds.demoFallback)));
        controls.append(button('open on hugging face ↗', true, () => window.open(page, '_blank', 'noopener')));
        stage.append(controls);
    }
    async function status() {
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 6000);
            const res = await fetch(SPACE_API + id, { signal: ctrl.signal });
            clearTimeout(t);
            if (res.status === 401 || res.status === 403 || res.status === 404) return 'PRIVATE';
            if (!res.ok) return 'UNKNOWN';
            const j = await res.json();
            if (j.private) return 'PRIVATE';
            return (j.runtime && j.runtime.stage) || 'UNKNOWN';
        } catch (e) { return 'UNKNOWN'; }
    }
    async function check(first) {
        const s = await status();
        if (dead) return;
        if (/^RUNNING/.test(s)) {
            const wasWaking = !running && !first;
            running = true;
            info.set('status', 'running');
            if (!frame || wasWaking) load(); // reload once it has woken up
            else if (loaded) reveal();
            return;
        }
        if (s === 'UNKNOWN') { // couldn't ask the Hub: just show the app
            running = true;
            info.set('status', 'connecting…');
            load();
            return;
        }
        if (['SLEEPING', 'STOPPED', 'BUILDING', 'APP_STARTING'].includes(s)) {
            if (!frame) load(); // opening it is what wakes it up
            if (!waitStart) waitStart = Date.now();
            const secs = Math.round((Date.now() - waitStart) / 1000);
            info.set('status', s === 'BUILDING' ? 'building…' : 'waking up…');
            hint.textContent = `free spaces sleep when idle · starting the model · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
            if (secs > 360) return unavailable('the space is taking too long to start. try again in a minute.');
            later(() => check(false), 4000);
            return;
        }
        unavailable(s === 'PRIVATE' ? 'this demo is not public right now.'
            : s === 'PAUSED' ? 'this demo is paused right now.'
                : 'the live demo is down right now (' + s.toLowerCase().replace(/_/g, ' ') + ').');
    }
    check(true);
    // tick the waiting clock between status polls
    const tick = setInterval(() => {
        if (waitStart && !running && !dead && hint.isConnected) {
            const secs = Math.round((Date.now() - waitStart) / 1000);
            hint.textContent = hint.textContent.replace(/\d+:\d\d$/, `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`);
        }
    }, 1000);

    return {
        cleanup() {
            dead = true;
            timers.forEach(clearTimeout);
            clearInterval(tick);
            if (frame) frame.src = 'about:blank';
        }
    };
}

// ------------------------------------------------------------------ models
let libPromise = null;
const pipes = new Map(); // task|model|dtype → { promise, listeners }

function loadLib() {
    if (!libPromise) {
        libPromise = import(TRANSFORMERS_URL);
        libPromise.catch(() => { libPromise = null; });
    }
    return libPromise;
}

/** One pipeline per model per page; later opens reuse it (and its progress). */
function getPipe(task, model, dtype, onProgress) {
    const key = [task, model, dtype].join('|');
    let entry = pipes.get(key);
    if (!entry) {
        entry = { listeners: new Set(), files: new Map() };
        entry.promise = loadLib().then(T => T.pipeline(task, model, {
            dtype,
            device: 'wasm',
            progress_callback: e => {
                if (e.status === 'progress' && e.file) entry.files.set(e.file, { loaded: e.loaded || 0, total: e.total || 0 });
                if (e.status === 'done' && e.file && entry.files.has(e.file)) { const f = entry.files.get(e.file); f.loaded = f.total; }
                let loaded = 0, total = 0;
                entry.files.forEach(f => { loaded += f.loaded; total += f.total; });
                entry.listeners.forEach(fn => fn(loaded, total));
            }
        }).then(pipe => ({ pipe, T })));
        entry.promise.catch(() => pipes.delete(key));
        pipes.set(key, entry);
    }
    entry.listeners.add(onProgress);
    return { promise: entry.promise, stop: () => entry.listeners.delete(onProgress) };
}

const mb = n => (n / 1e6).toFixed(n > 1e8 ? 0 : 1);

/**
 * Run a Transformers.js model in the browser. The screen depends on the
 * task's kind: image (upload / camera / example), audio (record / upload /
 * example) or text (editable prompt).
 */
export function mountModel(body, ds, { fallback }) {
    const kind = TASK_KIND[ds.demoTask] || 'text';
    const ui = (kind === 'vision' ? visionUI : kind === 'audio' ? audioUI : textUI)(body, ds);
    let dead = false;
    ui.setStatus('loading model…', false);
    const job = getPipe(ds.demoTask, ds.demoModel, ds.demoDtype || 'q8', (loaded, total) => {
        if (!dead && total) ui.setStatus(`downloading ${Math.floor(loaded / total * 100)}% · ${mb(loaded)}/${mb(total)} MB`, false);
    });
    job.promise.then(({ pipe, T }) => {
        if (dead) return;
        ui.ready(pipe, T);
    }).catch(err => {
        if (dead) return;
        console.error('Live demo failed to load:', err);
        ui.setStatus('could not load the model', false);
        ui.failed(String((err && err.message) || err).slice(0, 160), ds.demoFallback ? () => fallback(ds.demoFallback) : null);
    });
    return { cleanup() { dead = true; job.stop(); ui.cleanup(); } };
}

// ---------------------------------------------------------------- image tasks
function visionUI(body, ds) {
    const task = ds.demoTask;
    const stage = el('div', 'demo-stage');
    const canvas = el('canvas', 'crowd-canvas');
    stage.append(canvas);
    const info = hud(stage, [['model', 'model'], ['status', 'status'], ['time', 'time']]);
    info.set('model', ds.demoModel.split('/').pop());
    const controls = el('div', 'demo-controls');
    const hint = el('div', 'demo-hint mono', 'loading…');
    stage.append(controls, hint);
    body.append(stage);

    const ctx = canvas.getContext('2d');
    const file = el('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    stage.append(file);

    let pipe = null, lib = null, busy = false, current = null, boxes = [], stream = null, video = null, loop = 0, dead = false;
    const fit = () => {
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, stage.clientWidth * dpr);
        canvas.height = Math.max(1, stage.clientHeight * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(stage);

    function draw() {
        const w = stage.clientWidth, h = stage.clientHeight;
        ctx.clearRect(0, 0, w, h);
        if (!current) return;
        const iw = current.videoWidth || current.naturalWidth || current.width, ih = current.videoHeight || current.naturalHeight || current.height;
        if (!iw || !ih) return;
        const s = Math.min(w / iw, h / ih), dw = iw * s, dh = ih * s, ox = (w - dw) / 2, oy = (h - dh) / 2;
        ctx.drawImage(current, ox, oy, dw, dh);
        ctx.font = '600 11px "JetBrains Mono", monospace';
        boxes.forEach((d, i) => {
            const c = COLORS[i % COLORS.length];
            const x = ox + d.box.xmin * dw, y = oy + d.box.ymin * dh, bw = (d.box.xmax - d.box.xmin) * dw, bh = (d.box.ymax - d.box.ymin) * dh;
            ctx.strokeStyle = `rgba(${c},0.95)`;
            ctx.lineWidth = 2;
            ctx.strokeRect(x, y, bw, bh);
            const text = `${d.label} ${d.score.toFixed(2)}`;
            const tw = ctx.measureText(text).width + 10;
            ctx.fillStyle = `rgba(${c},0.95)`;
            ctx.fillRect(x - 1, Math.max(0, y - 18), tw, 18);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(text, x + 4, Math.max(13, y - 5));
        });
    }

    async function run(input, frameSource) {
        if (!pipe || busy) return;
        busy = true;
        info.set('status', 'running');
        const t0 = performance.now();
        try {
            const out = task === 'object-detection'
                ? await pipe(input, { threshold: 0.5, percentage: true })
                : await pipe(input, { top_k: 3 });
            if (dead) return;
            info.set('time', fmtMs(performance.now() - t0));
            if (task === 'object-detection') {
                boxes = out;
                info.results([['objects', String(out.length)]]);
            } else {
                boxes = [];
                info.results(out.slice(0, 3).map(r => [String(r.label).slice(0, 18), r.score.toFixed(2)]));
            }
            if (frameSource) current = frameSource;
            info.set('status', 'ready');
            draw();
        } catch (e) {
            console.error(e);
            info.set('status', 'error');
            hint.textContent = 'could not read that image: ' + String(e.message || e).slice(0, 80);
        } finally { busy = false; }
    }

    function showImage(src) {
        stopCamera();
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => { current = img; boxes = []; info.results([]); draw(); run(src); };
        img.onerror = () => { hint.textContent = 'could not load that image'; };
        img.src = src;
        hint.textContent = 'drop an image here, upload one, or use your camera';
    }

    async function toggleCamera(btn) {
        if (stream) { stopCamera(); btn.textContent = 'camera'; return; }
        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        } catch (e) { hint.textContent = 'camera not available: ' + (e.message || e.name); return; }
        btn.textContent = 'stop camera';
        video = el('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await video.play();
        current = video;
        boxes = [];
        const grab = document.createElement('canvas');
        const step = () => {
            if (!stream) return;
            draw();
            if (!busy && pipe && video.videoWidth) {
                grab.width = video.videoWidth; grab.height = video.videoHeight;
                grab.getContext('2d').drawImage(video, 0, 0);
                run(lib.RawImage.fromCanvas(grab));
            }
            loop = requestAnimationFrame(step);
        };
        loop = requestAnimationFrame(step);
        hint.textContent = 'live camera · inference runs on your device';
    }
    function stopCamera() {
        cancelAnimationFrame(loop);
        if (stream) stream.getTracks().forEach(t => t.stop());
        stream = null;
        if (video) { video.srcObject = null; video = null; }
    }

    file.addEventListener('change', () => { if (file.files[0]) showImage(URL.createObjectURL(file.files[0])); file.value = ''; });
    stage.addEventListener('dragover', e => e.preventDefault());
    stage.addEventListener('drop', e => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f && f.type.startsWith('image/')) showImage(URL.createObjectURL(f));
    });

    return {
        setStatus(text) { info.set('status', text.split(' ·')[0]); hint.textContent = text; },
        ready(p, T) {
            pipe = p;
            lib = T;
            info.set('status', 'ready');
            if (ds.demoSample) controls.append(button('example', true, () => showImage(new URL(ds.demoSample, document.baseURI).href)));
            controls.append(button('upload', false, () => file.click()));
            if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
                const cam = button('camera', true, () => toggleCamera(cam));
                controls.append(cam);
            }
            hint.textContent = 'drop an image here, upload one, or use your camera';
            if (ds.demoSample) showImage(new URL(ds.demoSample, document.baseURI).href);
        },
        failed(message, onFallback) {
            hint.textContent = message;
            if (onFallback) controls.append(button('show simulation', false, onFallback));
        },
        cleanup() { dead = true; stopCamera(); ro.disconnect(); }
    };
}

// ---------------------------------------------------------------- audio tasks
function audioUI(body, ds) {
    const task = ds.demoTask;
    const stage = el('div', 'demo-stage codegen-stage');
    const prompt = el('div', 'codegen-prompt mono');
    prompt.append(el('span', 'dim', 'audio > '));
    const line = prompt.appendChild(el('span', null, 'record a few seconds or upload a clip'));
    prompt.append(el('span', 'caret'));
    const out = el('pre', 'codegen-out mono');
    const code = out.appendChild(el('code'));
    const toolbar = el('div', 'plate-readout');
    const modelName = el('span', 'plate-result mono', ds.demoModel);
    const time = el('span', 'plate-conf mono', '');
    toolbar.append(modelName, time);
    const file = el('input');
    file.type = 'file';
    file.accept = 'audio/*';
    file.hidden = true;
    stage.append(prompt, out, toolbar, file);
    const setPill = statusPill(stage);
    body.append(stage);

    let pipe = null, busy = false, recorder = null, chunks = [], dead = false, stopTimer = 0;
    const opts = /whisper/i.test(ds.demoModel) ? { chunk_length_s: 30, stride_length_s: 5 } : {};

    async function run(src, label) {
        if (!pipe || busy) return;
        busy = true;
        line.textContent = label;
        code.textContent = '';
        setPill('RUNNING', true);
        const t0 = performance.now();
        try {
            const res = task === 'automatic-speech-recognition' ? await pipe(src, opts) : await pipe(src, { top_k: 5 });
            if (dead) return;
            if (task === 'automatic-speech-recognition') code.textContent = (res.text || '').trim() || '(no speech detected)';
            else {
                const w = Math.max(...res.map(r => String(r.label).length));
                code.textContent = res.map(r => bar(r.label, r.score, w)).join('\n');
            }
            time.textContent = fmtMs(performance.now() - t0);
            setPill('READY', true);
        } catch (e) {
            console.error(e);
            code.textContent = 'could not process that audio: ' + String(e.message || e).slice(0, 120);
            setPill('ERROR', false);
        } finally { busy = false; }
    }

    async function toggleRecord(btn) {
        if (recorder) { recorder.stop(); return; }
        let stream;
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
        catch (e) { line.textContent = 'microphone not available: ' + (e.message || e.name); return; }
        chunks = [];
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = e => chunks.push(e.data);
        recorder.onstop = () => {
            clearTimeout(stopTimer);
            stream.getTracks().forEach(t => t.stop());
            recorder = null;
            btn.textContent = 'record';
            if (dead) return;
            run(URL.createObjectURL(new Blob(chunks, { type: chunks[0] ? chunks[0].type : 'audio/webm' })), 'your recording');
        };
        recorder.start();
        btn.textContent = 'stop';
        line.textContent = 'recording… (up to 15 s)';
        setPill('RECORDING', true);
        stopTimer = setTimeout(() => { if (recorder) recorder.stop(); }, 15000);
    }

    file.addEventListener('change', () => { const f = file.files[0]; if (f) run(URL.createObjectURL(f), f.name); file.value = ''; });

    return {
        setStatus(text) { setPill(text.toUpperCase().replace('DOWNLOADING', 'LOADING'), false); },
        ready(p) {
            pipe = p;
            setPill('READY', true);
            const buttons = [];
            if (navigator.mediaDevices && window.MediaRecorder) { const rec = button('record', false, () => toggleRecord(rec)); buttons.push(rec); }
            buttons.push(button('upload', true, () => file.click()));
            if (ds.demoSample) {
                const sample = new URL(ds.demoSample, document.baseURI).href;
                buttons.push(button('example', true, () => run(sample, 'example clip')));
            }
            toolbar.prepend(...buttons);
            if (ds.demoSample) run(new URL(ds.demoSample, document.baseURI).href, 'example clip');
        },
        failed(message, onFallback) {
            code.textContent = message;
            setPill('UNAVAILABLE', false);
            if (onFallback) toolbar.prepend(button('show simulation', false, onFallback));
        },
        cleanup() { dead = true; clearTimeout(stopTimer); if (recorder) recorder.stop(); }
    };
}

// ---------------------------------------------------------------- text tasks
function textUI(body, ds) {
    const task = ds.demoTask;
    const stage = el('div', 'demo-stage codegen-stage');
    const prompt = el('div', 'codegen-prompt mono');
    prompt.append(el('span', 'dim', 'prompt > '));
    const input = prompt.appendChild(el('span', null, ds.demoSample || ''));
    input.contentEditable = 'plaintext-only';
    if (input.contentEditable !== 'plaintext-only') input.contentEditable = 'true';
    input.spellcheck = false;
    input.setAttribute('role', 'textbox');
    input.setAttribute('aria-label', 'Prompt');
    prompt.append(el('span', 'caret'));
    const out = el('pre', 'codegen-out mono');
    const code = out.appendChild(el('code'));
    const toolbar = el('div', 'plate-readout');
    toolbar.append(el('span', 'plate-result mono', ds.demoModel));
    const time = toolbar.appendChild(el('span', 'plate-conf mono', ''));
    stage.append(prompt, out, toolbar);
    const setPill = statusPill(stage);
    body.append(stage);

    let pipe = null, T = null, busy = false, dead = false;

    async function run() {
        const text = input.textContent.trim();
        if (!pipe || busy || !text) return;
        busy = true;
        code.textContent = '';
        setPill('RUNNING', true);
        const t0 = performance.now();
        try {
            if (task === 'text-classification') {
                const res = await pipe(text, { top_k: 5 });
                const w = Math.max(...res.map(r => String(r.label).length));
                code.textContent = res.map(r => bar(r.label, r.score, w)).join('\n');
            } else if (task === 'token-classification') {
                const res = await pipe(text);
                code.textContent = res.length ? res.map(r => `${r.word.replace(/^##/, '').padEnd(16)} → ${r.entity} ${r.score.toFixed(2)}`).join('\n') : '(no entities found)';
            } else {
                // generation: stream tokens into the output as they arrive
                let streamed = '';
                const streamer = new T.TextStreamer(pipe.tokenizer, {
                    skip_prompt: true,
                    skip_special_tokens: true,
                    callback_function: t => { if (dead) return; streamed += t; code.textContent = streamed; out.scrollTop = out.scrollHeight; }
                });
                const chat = task === 'text-generation' && pipe.tokenizer && pipe.tokenizer.chat_template;
                const res = await pipe(chat ? [{ role: 'user', content: text }] : text, { max_new_tokens: 160, do_sample: false, streamer });
                const r = res[0] || {};
                const g = r.generated_text;
                const final = Array.isArray(g) ? (g[g.length - 1] || {}).content : (r.summary_text || r.translation_text || g || '');
                if (!streamed.trim() && final) code.textContent = task === 'text-generation' && !chat && final.startsWith(text) ? final.slice(text.length) : final;
            }
            if (dead) return;
            time.textContent = fmtMs(performance.now() - t0);
            setPill('READY', true);
        } catch (e) {
            console.error(e);
            code.textContent = 'error: ' + String(e.message || e).slice(0, 160);
            setPill('ERROR', false);
        } finally { busy = false; }
    }

    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); } });

    return {
        setStatus(text) { setPill(text.toUpperCase().replace('DOWNLOADING', 'LOADING'), false); },
        ready(p, lib) {
            pipe = p;
            T = lib;
            setPill('READY', true);
            toolbar.prepend(button('run ↵', false, run), button('clear', true, () => { input.textContent = ''; code.textContent = ''; input.focus(); }));
            if (input.textContent.trim()) run();
            else input.focus();
        },
        failed(message, onFallback) {
            code.textContent = message;
            setPill('UNAVAILABLE', false);
            if (onFallback) toolbar.prepend(button('show simulation', false, onFallback));
        },
        cleanup() { dead = true; }
    };
}
