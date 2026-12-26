/* ========================================================================
   COMPONENT FACTORY — admin UI
   Schema-driven "detail filler": every form below is generated from
   admin/lib/schema.js. Edits update a draft, the server renders the draft
   with the same component factory used for the real build, and the preview
   iframe shows the result before anything is written to docs/.
   ======================================================================== */
(() => {
    'use strict';

    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

    const state = {
        schema: [],
        content: null,
        savedJSON: '',
        active: localStorage.getItem('factory-active') || 'experience',
        open: new Set(),       // expanded list items, by path string
        focus: null,           // { section, list, index, field } of the last edit
        touched: new Set(),    // sections changed since the last publish
        problems: [],
        git: null
    };

    // Preview element for each list, so edits can be located in the iframe.
    const PREVIEW_TARGETS = {
        'experience.items': '#experience .etl-node',
        'portfolio.projects': '#portfolio .pastel-card',
        'about.cards': '#about .about-card',
        'contact.channels': '#contact .channel',
        'contact.pairs': '#contact-terminal',
        'skills.rows': '#skills .mc-chips',
        'skills.domains': '#skills .mc-pill',
        'hero.socials': '#home .social-pill',
        'hero.clusterLabels': '#home .skill-label',
        'hero.portraitBoxes': '#portrait-stage'
    };
    // Lists whose items all live in one element on the page.
    const SINGLE_TARGET = ['#contact-terminal', '#portrait-stage'];
    const SECTION_ANCHOR_FALLBACK = { site: null, ticker: '#data-ticker' };

    const SWATCH = { mint: '#39fc9b', coral: '#ff6b4a', violet: '#7d6bff', amber: '#ffb347', azure: '#4dabf7', teal: '#2dd4bf' };

    const ICONS = ['fa-solid fa-building', 'fa-solid fa-briefcase', 'fa-solid fa-laptop-code', 'fa-solid fa-chart-line',
        'fa-solid fa-graduation-cap', 'fa-solid fa-flask', 'fa-solid fa-brain', 'fa-solid fa-robot', 'fa-solid fa-microchip',
        'fa-solid fa-database', 'fa-solid fa-server', 'fa-solid fa-cloud', 'fa-solid fa-gears', 'fa-solid fa-rocket',
        'fa-solid fa-eye', 'fa-solid fa-camera', 'fa-solid fa-image', 'fa-solid fa-video', 'fa-solid fa-wave-square',
        'fa-solid fa-microphone', 'fa-solid fa-headphones', 'fa-solid fa-language', 'fa-solid fa-comments', 'fa-solid fa-code',
        'fa-solid fa-terminal', 'fa-solid fa-cube', 'fa-solid fa-cubes', 'fa-solid fa-layer-group', 'fa-solid fa-network-wired',
        'fa-solid fa-diagram-project', 'fa-solid fa-magnifying-glass-chart', 'fa-solid fa-bolt', 'fa-solid fa-shield-halved',
        'fa-solid fa-car', 'fa-solid fa-users', 'fa-solid fa-heart-pulse', 'fa-solid fa-globe', 'fa-solid fa-link',
        'fa-solid fa-envelope', 'fa-solid fa-file-arrow-down', 'fa-solid fa-trophy', 'fa-solid fa-award', 'fa-solid fa-book',
        'fa-solid fa-pen-nib', 'fa-solid fa-chart-pie', 'fa-solid fa-table', 'fa-solid fa-mobile-screen', 'fa-solid fa-gamepad',
        'fa-brands fa-docker', 'fa-brands fa-aws', 'fa-brands fa-google', 'fa-brands fa-python', 'fa-brands fa-github',
        'fa-brands fa-linkedin-in', 'fa-brands fa-x-twitter', 'fa-brands fa-kaggle', 'fa-brands fa-medium', 'fa-brands fa-youtube',
        'fa-brands fa-hugging-face', 'fa-brands fa-js', 'fa-brands fa-react', 'fa-brands fa-node-js', 'fa-brands fa-microsoft'];

    // ================================================================ utils
    const clone = v => JSON.parse(JSON.stringify(v));
    const getIn = (obj, path) => path.reduce((o, k) => (o == null ? o : o[k]), obj);
    function setIn(obj, path, value) {
        const last = path[path.length - 1];
        const parent = getIn(obj, path.slice(0, -1));
        parent[last] = value;
    }
    const pathKey = path => path.join('.');

    function h(tag, attrs = {}, ...children) {
        const el = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs || {})) {
            if (v == null || v === false) continue;
            if (k === 'class') el.className = v;
            else if (k === 'text') el.textContent = v;
            else if (k === 'html') el.innerHTML = v;
            else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
            else el.setAttribute(k, v === true ? '' : v);
        }
        for (const c of children.flat()) {
            if (c == null || c === false) continue;
            el.append(c instanceof Node ? c : document.createTextNode(String(c)));
        }
        return el;
    }

    const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

    async function api(method, url, body) {
        const res = await fetch(url, {
            method,
            headers: body ? { 'Content-Type': 'application/json', 'X-Factory': '1' } : { 'X-Factory': '1' },
            body: body ? JSON.stringify(body) : undefined
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { const e = new Error(data.error || res.statusText); Object.assign(e, data); throw e; }
        return data;
    }

    let toastTimer;
    function toast(msg, opts = {}) {
        const el = $('#toast');
        el.innerHTML = '';
        el.className = 'toast show' + (opts.kind ? ' ' + opts.kind : '');
        el.append(h('span', { text: msg }));
        if (opts.action) el.append(h('button', { class: 'toast-action', text: opts.action.label, onclick: () => { opts.action.run(); el.classList.remove('show'); } }));
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('show'), opts.ms || 3200);
    }

    function summary(tpl, item) {
        const s = String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (item && item[k] != null ? String(item[k]) : '')).trim();
        return s.replace(/^[·:\s]+|[·:\s]+$/g, '') || 'Untitled';
    }

    // ================================================================ dirty / status
    const isDirty = () => JSON.stringify(state.content) !== state.savedJSON;

    function updateStatus(text, kind) {
        const pill = $('#status-pill');
        const dirty = isDirty();
        pill.className = 'status-pill ' + (kind || (dirty ? 'dirty' : 'clean'));
        $('#status-text').textContent = text || (dirty ? 'unsaved changes' : 'saved · site is up to date');
        $('#save-btn').disabled = !dirty;
        $('#revert-btn').disabled = !dirty;
        try {
            if (dirty) localStorage.setItem('factory-draft', JSON.stringify({ base: state.savedJSON, json: JSON.stringify(state.content) }));
            else localStorage.removeItem('factory-draft');
        } catch (e) { /* storage full or disabled */ }
    }

    function renderProblems() {
        const btn = $('#problems-btn');
        const panel = $('#problems-panel');
        const errs = state.problems.filter(p => p.level === 'error').length;
        const warns = state.problems.length - errs;
        if (!state.problems.length) { btn.hidden = true; panel.hidden = true; return; }
        btn.hidden = false;
        btn.className = 'problems-btn ' + (errs ? 'error' : 'warn');
        btn.innerHTML = `<i class="fa-solid ${errs ? 'fa-circle-exclamation' : 'fa-triangle-exclamation'}"></i> ${errs ? errs + ' error' + (errs > 1 ? 's' : '') : ''}${errs && warns ? ', ' : ''}${warns ? warns + ' warning' + (warns > 1 ? 's' : '') : ''}`;
        panel.innerHTML = '';
        state.problems.forEach(p => panel.append(h('div', { class: 'problem ' + p.level }, h('i', { class: p.level === 'error' ? 'fa-solid fa-circle-exclamation' : 'fa-solid fa-triangle-exclamation' }), p.msg)));
    }

    function updatePublishBadge() {
        const g = state.git;
        const badge = $('#publish-badge');
        if (!g || !g.available) { badge.hidden = true; return; }
        const n = g.changes.length + (g.ahead || 0);
        badge.hidden = n === 0;
        badge.textContent = n;
    }

    // ================================================================ rail
    function renderRail() {
        const rail = $('#rail');
        rail.innerHTML = '';
        rail.append(h('div', { class: 'rail-title mono', text: 'sections' }));
        for (const s of state.schema) {
            const list = s.fields.find(f => f.type === 'list' && !f.fixed);
            const count = list ? (state.content[s.key][list.key] || []).length : null;
            rail.append(h('button', {
                class: 'rail-item' + (s.key === state.active ? ' active' : '') + (state.touched.has(s.key) ? ' touched' : ''),
                onclick: () => selectSection(s.key)
            },
            h('i', { class: s.icon }),
            h('span', { class: 'rail-label', text: s.label }),
            count != null ? h('span', { class: 'rail-count mono', text: count }) : null));
        }
        rail.append(h('div', { class: 'rail-title mono', text: 'quick add' }));
        rail.append(
            h('button', { class: 'rail-quick', onclick: () => quickAdd('experience', 'items') }, h('i', { class: 'fa-solid fa-plus' }), 'Work experience'),
            h('button', { class: 'rail-quick', onclick: () => quickAdd('portfolio', 'projects') }, h('i', { class: 'fa-solid fa-plus' }), 'Project')
        );
        rail.append(h('div', { class: 'rail-help' },
            h('div', { class: 'mono rail-title', text: 'syntax' }),
            h('p', {}, h('code', { text: '*text*' }), ' → highlighted serif italic'),
            h('p', {}, h('code', { text: '{Count}' }), ' → number of projects (Work title)'),
            h('p', {}, h('kbd', { text: '⌘/Ctrl S' }), ' save & build')));
    }

    function selectSection(key) {
        state.active = key;
        localStorage.setItem('factory-active', key);
        renderRail();
        renderEditor(true);
        scrollPreviewToSection(key);
    }

    function quickAdd(section, listKey) {
        if (state.active !== section) { state.active = section; localStorage.setItem('factory-active', section); }
        const s = state.schema.find(x => x.key === section);
        const field = s.fields.find(f => f.key === listKey);
        addItem([section, listKey], field);
    }

    // ================================================================ editor
    function renderEditor(resetScroll) {
        const editor = $('#editor');
        const scroll = resetScroll ? 0 : editor.scrollTop;
        const section = state.schema.find(s => s.key === state.active) || state.schema[0];
        editor.innerHTML = '';
        editor.append(h('div', { class: 'editor-head' },
            h('div', { class: 'editor-eyebrow mono' }, h('i', { class: section.icon }), ` ${section.key}`),
            h('h1', { text: section.label }),
            h('p', { class: 'editor-desc', text: section.description || '' })));
        const body = h('div', { class: 'editor-body' });
        renderFields(body, section.fields, [section.key], state.content[section.key]);
        editor.append(body);
        editor.scrollTop = scroll;
    }

    function renderFields(container, fields, basePath, obj) {
        let row = null;
        for (const f of fields) {
            if (f.when && !f.when.is.includes(obj[f.when.key])) continue;
            if (f.hidden) continue;
            const el = renderField(f, f.key ? basePath.concat(f.key) : basePath, obj);
            if (!el) continue;
            if (f.key) el.dataset.field = f.key;
            if (f.half) {
                if (!row || row.children.length >= 2) { row = h('div', { class: 'field-row' }); container.append(row); }
                row.append(el);
            } else {
                row = null;
                container.append(el);
            }
        }
    }

    /** Called after any value change. */
    function changed(path, opts = {}) {
        const [section, list, index, field] = path;
        state.touched.add(section);
        if (typeof index === 'number') state.focus = { section, list, index, field, path };
        else state.focus = { section, list: null, index: null, field: list, path };
        if (opts.rerender) renderEditor();
        if (opts.rail) renderRail();
        updateStatus();
        schedulePreview();
    }

    function fieldShell(f, input, extra) {
        return h('label', { class: 'field field-' + f.type },
            h('span', { class: 'field-label' }, f.label, f.required ? h('span', { class: 'req', text: '*' }) : null),
            input,
            extra || null,
            f.help ? h('span', { class: 'field-help', text: f.help }) : null);
    }

    function autosize(ta) {
        const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 420) + 'px'; };
        requestAnimationFrame(fit);
        ta.addEventListener('input', fit);
    }

    // ================================================================ portrait photo
    // Upload any photo: the background is removed in this tab, the four
    // detection boxes are guessed (and draggable), and the build regenerates
    // the clustering points and calligram from the new cutout.
    let portraitNote = null; // { text, kind } shown under the widget across re-renders

    function portraitField(f, path, value) {
        const hero = state.content.hero;
        const saved = JSON.parse(state.savedJSON).hero || {};
        if (value === saved.portraitImage && portraitNote && portraitNote.kind !== 'error') portraitNote = null; // discarded
        const stage = h('div', { class: 'portrait-canvas' });
        const img = h('img', { alt: 'Current portrait cutout', draggable: 'false', src: '/draft/' + value });
        stage.append(img);
        const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/heic', hidden: true });
        const status = h('div', { class: 'portrait-status' + (portraitNote ? ' ' + portraitNote.kind : '') }, portraitNote ? portraitNote.text : '');
        const setStatus = (text, kind = 'busy') => { status.className = 'portrait-status ' + kind; status.textContent = text; };
        const pick = h('button', { type: 'button', class: 'btn btn-primary', onclick: e => { e.preventDefault(); file.click(); } },
            h('i', { class: 'fa-solid fa-image' }), h('span', { text: 'Replace photo…' }));
        const undo = value !== saved.portraitImage ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: e => {
            e.preventDefault();
            hero.portraitImage = saved.portraitImage;
            hero.portraitBoxes = clone(saved.portraitBoxes);
            portraitNote = null;
            changed(path, { rerender: true });
        } }, h('i', { class: 'fa-solid fa-rotate-left' }), h('span', { text: 'Keep the current photo' })) : null;

        // detection boxes, positioned on the 0..1000 grid
        (hero.portraitBoxes || []).forEach((b, i) => {
            const col = PortraitTools.BOX_COLORS[b.id] || '#39fc9b';
            const el = h('div', { class: 'pbox', style: `--c:${col}`, title: `${b.id}: drag to move, drag the corner to resize` },
                h('span', { class: 'pbox-tag mono', text: b.id }),
                h('i', { class: 'pbox-handle tl', 'data-h': 'tl' }), h('i', { class: 'pbox-handle br', 'data-h': 'br' }));
            const place = () => {
                const [x0, y0, x1, y1] = b.box;
                Object.assign(el.style, { left: x0 / 10 + '%', top: y0 / 10 + '%', width: (x1 - x0) / 10 + '%', height: (y1 - y0) / 10 + '%' });
            };
            place();
            el.addEventListener('pointerdown', e => {
                e.preventDefault();
                el.setPointerCapture(e.pointerId);
                const mode = e.target.dataset.h || 'move';
                const r = stage.getBoundingClientRect();
                const start = b.box.slice(), sx = e.clientX, sy = e.clientY;
                el.classList.add('dragging');
                const move = ev => {
                    const dx = Math.round((ev.clientX - sx) / r.width * 1000), dy = Math.round((ev.clientY - sy) / r.height * 1000);
                    let [x0, y0, x1, y1] = start;
                    if (mode === 'move') {
                        const ddx = Math.max(-x0, Math.min(1000 - x1, dx)), ddy = Math.max(-y0, Math.min(1000 - y1, dy));
                        x0 += ddx; x1 += ddx; y0 += ddy; y1 += ddy;
                    } else if (mode === 'tl') {
                        x0 = Math.max(0, Math.min(x1 - 30, x0 + dx)); y0 = Math.max(0, Math.min(y1 - 30, y0 + dy));
                    } else {
                        x1 = Math.min(1000, Math.max(x0 + 30, x1 + dx)); y1 = Math.min(1000, Math.max(y0 + 30, y1 + dy));
                    }
                    b.box = [x0, y0, x1, y1];
                    place();
                };
                const up = () => {
                    el.removeEventListener('pointermove', move);
                    el.classList.remove('dragging');
                    if (b.box.join() !== start.join()) changed(['hero', 'portraitBoxes', i, 'box']);
                };
                el.addEventListener('pointermove', move);
                el.addEventListener('pointerup', up, { once: true });
                el.addEventListener('pointercancel', up, { once: true });
            });
            stage.append(el);
        });

        async function usePhoto(f) {
            if (!f) return;
            if (!/^image\//.test(f.type) && !/\.(png|jpe?g|webp|heic)$/i.test(f.name)) { setStatus('That file is not an image.', 'error'); return; }
            pick.disabled = true;
            try {
                const r = await PortraitTools.processPhoto(f, t => setStatus(t));
                setStatus('Uploading the cutout…');
                const res = await api('POST', '/api/portrait', { png: r.png });
                hero.portraitImage = res.path;
                (hero.portraitBoxes || []).forEach(b => { if (r.boxes[b.id]) b.box = r.boxes[b.id]; });
                portraitNote = {
                    kind: r.note ? 'warn' : 'ok',
                    text: `New portrait ready (${r.method}, ${res.width}×${res.height}). Points, clusters and the ML-terms portrait are regenerated from it. ` +
                        (r.note || 'Drag the boxes if one is off, then check the preview.')
                };
                changed(path, { rerender: true });
                toast('New portrait in the preview. Nothing is saved until you save or commit.', { kind: 'ok', ms: 4500 });
            } catch (e) {
                console.error(e);
                setStatus('Could not use this photo: ' + e.message, 'error');
            } finally { pick.disabled = false; }
        }
        file.addEventListener('change', () => usePhoto(file.files[0]));
        const wrap = h('div', { class: 'portrait-editor' },
            stage,
            h('div', { class: 'portrait-side' },
                h('div', { class: 'portrait-actions' }, pick, undo, file),
                h('span', { class: 'field-help', text: 'or drop a photo onto the portrait. A clear, front-facing head-and-shoulders photo works best.' }),
                h('div', { class: 'portrait-legend mono' }, Object.entries(PortraitTools.BOX_COLORS).map(([k, c]) => h('span', { style: `--c:${c}`, text: k }))),
                status,
                h('code', { class: 'portrait-path', text: 'docs/' + value })));
        ['dragenter', 'dragover'].forEach(ev => wrap.addEventListener(ev, e => { e.preventDefault(); wrap.classList.add('drop'); }));
        ['dragleave', 'drop'].forEach(ev => wrap.addEventListener(ev, e => { e.preventDefault(); wrap.classList.remove('drop'); }));
        wrap.addEventListener('drop', e => usePhoto(e.dataTransfer.files[0]));
        return h('div', { class: 'field field-portrait' },
            h('span', { class: 'field-label', text: f.label }),
            wrap,
            f.help ? h('span', { class: 'field-help', text: f.help }) : null);
    }

    // ================================================================ live demos
    const HF_ICON = { ok: 'fa-circle-check', warn: 'fa-triangle-exclamation', error: 'fa-circle-xmark', unknown: 'fa-circle-question' };
    let hfSeq = 0;
    /** Ask the server whether a Space / model will work for visitors. */
    async function hfCheck(f, path, value, box) {
        const seq = ++hfSeq;
        box.dataset.seq = seq;
        box.className = 'hf-check';
        box.innerHTML = '';
        if (!String(value || '').trim()) return;
        box.append(h('span', { class: 'hf-busy', text: 'checking on Hugging Face…' }));
        const item = getIn(state.content, path.slice(0, -1)) || {};
        const q = f.check === 'space'
            ? `/api/hf/space?id=${encodeURIComponent(value)}`
            : `/api/hf/model?id=${encodeURIComponent(value)}&task=${encodeURIComponent(item.demoTask || '')}&dtype=${encodeURIComponent(item.demoDtype || 'q8')}`;
        let r;
        try { r = await api('GET', q); } catch (e) { r = { level: 'unknown', message: e.message }; }
        if (box.dataset.seq !== String(seq)) return; // a newer check is running
        box.className = 'hf-check ' + (r.level || 'unknown');
        box.innerHTML = '';
        box.append(h('i', { class: 'fa-solid ' + (HF_ICON[r.level] || HF_ICON.unknown) }),
            h('span', { class: 'hf-msg', text: r.message || '' }),
            r.page ? h('a', { href: r.page, target: '_blank', rel: 'noopener', text: 'open ↗' }) : null);
    }

    let afterPreviewLoad = null;
    function runAction(action, path) {
        if (action !== 'try-demo') return;
        const index = path[2];
        afterPreviewLoad = () => {
            const doc = previewDoc();
            const card = doc && doc.querySelectorAll('#portfolio .pastel-card')[index];
            const pill = card && card.querySelector('.demo-pill');
            if (!pill) { toast('This project has no demo button yet. Check the demo settings.', { kind: 'error' }); return; }
            card.scrollIntoView({ block: 'center' });
            setTimeout(() => pill.click(), 250);
        };
        refreshPreview(); // make sure the preview has the latest edits first
    }

    function renderField(f, path, parent) {
        const value = f.key ? parent[f.key] : undefined;
        const onInput = v => { setIn(state.content, path, v); changed(path); };

        switch (f.type) {
            case 'heading':
                return h('div', { class: 'field-heading mono', text: f.label });

            case 'text':
            case 'url': {
                const input = h('input', { class: 'input', type: 'text', value: value || '', placeholder: f.placeholder || (f.type === 'url' ? 'https://' : ''), spellcheck: f.type === 'url' ? 'false' : 'true' });
                input.addEventListener('input', () => {
                    onInput(input.value);
                    if (f.type === 'url') input.classList.toggle('invalid', !!input.value && !/^(https?:\/\/|mailto:|\.\/|\/|#|tel:)/.test(input.value));
                    refreshSummary(path);
                });
                if (f.check) {
                    const box = h('div', { class: 'hf-check' });
                    const run = debounce(() => hfCheck(f, path, input.value, box), 500);
                    input.addEventListener('input', run);
                    hfCheck(f, path, input.value, box);
                    return fieldShell(f, input, box);
                }
                return fieldShell(f, input);
            }

            case 'textarea':
            case 'code':
            case 'rich': {
                const ta = h('textarea', { class: 'input' + (f.type === 'code' ? ' mono code' : ''), rows: f.rows || (f.type === 'rich' ? 2 : 3), placeholder: f.placeholder || '', spellcheck: f.type === 'code' ? 'false' : 'true' });
                ta.value = value || '';
                ta.addEventListener('input', () => { onInput(ta.value); refreshSummary(path); });
                if (f.type === 'code') ta.addEventListener('keydown', e => {
                    if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('    ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
                });
                autosize(ta);
                let extra = null;
                if (f.type === 'rich') {
                    extra = h('div', { class: 'rich-tools' },
                        h('button', { type: 'button', class: 'chip-btn', title: 'Wrap the selection in *…* (highlight)', onclick: e => {
                            e.preventDefault();
                            const { selectionStart: a, selectionEnd: b } = ta;
                            if (a === b) { ta.focus(); return; }
                            ta.setRangeText('*' + ta.value.slice(a, b) + '*', a, b, 'end');
                            ta.dispatchEvent(new Event('input'));
                            ta.focus();
                        } }, h('span', { class: 'serif', text: 'Aa' }), ' highlight selection'),
                        h('span', { class: 'field-hint mono', text: f.breaks ? '*text* = highlight · new line = <br>' : '*text* = highlight' }));
                }
                return fieldShell(f, ta, extra);
            }

            case 'select': {
                const sel = h('select', { class: 'input' }, f.options.map(o => h('option', { value: o.value, text: o.label, selected: o.value === value })));
                sel.addEventListener('change', () => { setIn(state.content, path, sel.value); changed(path, { rerender: true }); });
                return fieldShell(f, sel);
            }

            case 'color': {
                const group = h('div', { class: 'swatches', role: 'radiogroup' });
                f.options.forEach(o => group.append(h('button', {
                    type: 'button', class: 'swatch' + (o.value === value ? ' active' : ''), title: o.label, 'aria-label': o.label,
                    style: `--sw:${SWATCH[o.value] || '#999'}`,
                    onclick: e => { e.preventDefault(); setIn(state.content, path, o.value); changed(path, { rerender: true }); }
                })));
                return fieldShell(f, group);
            }

            case 'icon': {
                const prev = h('span', { class: 'icon-preview' }, h('i', { class: value || 'fa-solid fa-circle' }));
                const input = h('input', { class: 'input mono', type: 'text', value: value || '', list: 'icon-suggestions', placeholder: 'fa-solid fa-…', spellcheck: 'false' });
                input.addEventListener('input', () => { prev.firstChild.className = input.value || 'fa-solid fa-circle'; onInput(input.value.trim()); });
                return fieldShell(f, h('div', { class: 'icon-input' }, prev, input));
            }

            case 'number': {
                const input = h('input', { class: 'input mono', type: 'number', value: value, min: f.min, max: f.max, step: f.step || 'any' });
                input.addEventListener('input', () => { onInput(input.value === '' ? '' : +input.value); refreshSummary(path); });
                return fieldShell(f, input);
            }

            case 'portrait':
                return portraitField(f, path, value);

            case 'action':
                return h('div', { class: 'field field-action' },
                    h('button', { type: 'button', class: 'btn btn-ghost', onclick: e => { e.preventDefault(); runAction(f.action, path); } },
                        h('i', { class: 'fa-solid fa-play' }), h('span', { text: f.label })),
                    h('span', { class: 'field-help', text: 'Opens it in the preview on the right, with your unsaved edits. Live demos use your internet connection.' }));

            case 'bool': {
                const cb = h('input', { type: 'checkbox', checked: !!value });
                cb.addEventListener('change', () => onInput(cb.checked));
                return h('label', { class: 'field field-bool' }, h('span', { class: 'switch' }, cb, h('span', { class: 'track' })), h('span', { class: 'field-label', text: f.label }));
            }

            case 'lines': {
                const ta = h('textarea', { class: 'input', rows: 4 });
                ta.value = (value || []).join('\n');
                ta.addEventListener('input', () => onInput(ta.value.split('\n')));
                ta.addEventListener('blur', () => {
                    const clean = ta.value.split('\n').map(s => s.trim()).filter(Boolean);
                    if (clean.join('\n') !== ta.value) { ta.value = clean.join('\n'); onInput(clean); }
                });
                autosize(ta);
                return fieldShell(f, ta);
            }

            case 'tags':
                return fieldShell(f, tagInput(f, path, value || []));

            case 'list':
                return listEditor(f, path, value || []);

            default:
                return null;
        }
    }

    // ---------------------------------------------------------------- tags
    function tagInput(f, path, tags) {
        const wrap = h('div', { class: 'tags' + (f.icons ? ' tags-icons' : '') });
        const input = h('input', { class: 'tag-input', type: 'text', placeholder: f.icons ? 'fa-solid fa-… ↵' : 'add ↵', list: f.icons ? 'icon-suggestions' : null, spellcheck: 'false' });
        const commit = next => { setIn(state.content, path, next); changed(path); draw(); };
        function draw() {
            const current = getIn(state.content, path) || [];
            $$('.tag', wrap).forEach(t => t.remove());
            current.forEach((t, i) => {
                const chip = h('span', { class: 'tag', draggable: 'true' },
                    f.icons ? h('i', { class: t }) : null,
                    h('span', { text: f.icons ? t.replace(/^fa-(solid|brands|regular) /, '') : t }),
                    h('button', { type: 'button', class: 'tag-x', 'aria-label': 'Remove ' + t, onclick: e => { e.preventDefault(); const n = current.slice(); n.splice(i, 1); commit(n); } }, '×'));
                chip.addEventListener('dragstart', e => { e.dataTransfer.setData('text/tag-index', String(i)); chip.classList.add('dragging'); });
                chip.addEventListener('dragend', () => chip.classList.remove('dragging'));
                chip.addEventListener('dragover', e => e.preventDefault());
                chip.addEventListener('drop', e => {
                    e.preventDefault();
                    const from = Number(e.dataTransfer.getData('text/tag-index'));
                    if (Number.isNaN(from) || from === i) return;
                    const n = current.slice();
                    const [moved] = n.splice(from, 1);
                    n.splice(i, 0, moved);
                    commit(n);
                });
                wrap.insertBefore(chip, input);
            });
            input.hidden = !!(f.max && current.length >= f.max);
        }
        input.addEventListener('keydown', e => {
            const current = getIn(state.content, path) || [];
            if ((e.key === 'Enter' || e.key === ',') && input.value.trim()) {
                e.preventDefault();
                commit(current.concat(input.value.split(',').map(s => s.trim()).filter(Boolean)));
                input.value = '';
            } else if (e.key === 'Backspace' && !input.value && current.length) {
                commit(current.slice(0, -1));
            } else if (e.key === 'Enter') e.preventDefault();
        });
        input.addEventListener('blur', () => {
            if (input.value.trim()) { commit((getIn(state.content, path) || []).concat(input.value.trim())); input.value = ''; }
        });
        wrap.addEventListener('click', e => { if (e.target === wrap) input.focus(); });
        wrap.append(input);
        draw();
        return wrap;
    }


    // ---------------------------------------------------------------- lists
    function refreshSummary(path) {
        // path = [section, list, index, field]: update that item's header text live.
        if (path.length < 4 || typeof path[2] !== 'number') return;
        const itemKey = pathKey(path.slice(0, 3));
        const head = document.querySelector(`[data-item="${CSS.escape(itemKey)}"] .item-summary`);
        if (!head) return;
        const section = state.schema.find(s => s.key === path[0]);
        const field = section && section.fields.find(x => x.key === path[1]);
        if (field) head.textContent = summary(field.summary, getIn(state.content, path.slice(0, 3)));
    }

    function addItem(listPath, f) {
        const list = getIn(state.content, listPath);
        const item = clone(f.newItem || {});
        const index = f.prepend ? 0 : list.length;
        list.splice(index, 0, item);
        // keep the open/closed state of existing items aligned with their new indices
        if (f.prepend) shiftOpen(listPath, 0, +1);
        state.open.add(pathKey(listPath.concat(index)));
        changed(listPath.concat(index), { rerender: true, rail: true });
        requestAnimationFrame(() => {
            const el = document.querySelector(`[data-item="${CSS.escape(pathKey(listPath.concat(index)))}"]`);
            if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                const first = el.querySelector('input, textarea');
                if (first) setTimeout(() => first.focus({ preventScroll: true }), 250);
            }
        });
        toast(`Added ${f.addLabel ? f.addLabel.replace(/^Add /, '') : 'item'} — fill in the details`);
    }

    function shiftOpen(listPath, from, delta) {
        const prefix = pathKey(listPath) + '.';
        const next = new Set();
        state.open.forEach(k => {
            if (!k.startsWith(prefix)) { next.add(k); return; }
            const rest = k.slice(prefix.length).split('.');
            const i = Number(rest[0]);
            if (i >= from) rest[0] = String(i + delta);
            next.add(prefix + rest.join('.'));
        });
        state.open = next;
    }

    function moveItem(listPath, from, to) {
        const list = getIn(state.content, listPath);
        if (to < 0 || to >= list.length || from === to) return;
        const wasOpen = state.open.has(pathKey(listPath.concat(from)));
        const [it] = list.splice(from, 1);
        list.splice(to, 0, it);
        // rebuild open-state for this list in the new order
        const prefix = pathKey(listPath) + '.';
        const openIdx = [...state.open].filter(k => k.startsWith(prefix) && k.slice(prefix.length).indexOf('.') === -1).map(k => Number(k.slice(prefix.length)));
        const flags = list.map(() => false);
        const order = [...Array(list.length).keys()];
        const [mv] = order.splice(from, 1); order.splice(to, 0, mv);
        order.forEach((oldI, newI) => { flags[newI] = openIdx.includes(oldI); });
        state.open = new Set([...state.open].filter(k => !(k.startsWith(prefix) && k.slice(prefix.length).indexOf('.') === -1)));
        flags.forEach((o, i) => o && state.open.add(prefix + i));
        if (wasOpen) state.open.add(prefix + to);
        changed(listPath.concat(to), { rerender: true });
    }

    function removeItem(listPath, index, f) {
        const list = getIn(state.content, listPath);
        const [removed] = list.splice(index, 1);
        state.open.delete(pathKey(listPath.concat(index)));
        shiftOpen(listPath, index + 1, -1);
        changed(listPath, { rerender: true, rail: true });
        toast(`Deleted “${summary(f.summary, removed)}”`, {
            ms: 6000,
            action: { label: 'Undo', run: () => { list.splice(index, 0, removed); changed(listPath.concat(index), { rerender: true, rail: true }); } }
        });
    }

    function listEditor(f, path, items) {
        const wrap = h('div', { class: 'list' });
        const head = h('div', { class: 'list-head' },
            h('span', { class: 'field-label' }, f.label, h('span', { class: 'list-count mono', text: items.length })),
            !f.fixed && !(f.max && items.length >= f.max)
                ? h('button', { type: 'button', class: 'btn btn-add btn-sm', onclick: e => { e.preventDefault(); addItem(path, f); } }, h('i', { class: 'fa-solid fa-plus' }), f.addLabel || 'Add')
                : null);
        wrap.append(head);
        if (f.help) wrap.append(h('div', { class: 'field-help', text: f.help }));

        items.forEach((item, i) => {
            const itemPath = path.concat(i);
            const key = pathKey(itemPath);
            const open = state.open.has(key);
            const card = h('div', { class: 'item' + (open ? ' open' : ''), 'data-item': key });
            const toggle = () => {
                if (state.open.has(key)) state.open.delete(key); else state.open.add(key);
                card.classList.toggle('open');
                if (card.classList.contains('open')) { state.focus = { section: path[0], list: path[1], index: i, path: itemPath }; locateInPreview(true); }
            };
            const ctl = (iconCls, title, fn, extraClass) => h('button', { type: 'button', class: 'item-ctl' + (extraClass ? ' ' + extraClass : ''), title, 'aria-label': title, onclick: e => { e.stopPropagation(); e.preventDefault(); fn(); } }, h('i', { class: iconCls }));

            const header = h('div', { class: 'item-head', onclick: toggle },
                !f.fixed ? h('span', { class: 'item-grip', title: 'Drag to reorder', draggable: 'true' }, h('i', { class: 'fa-solid fa-grip-vertical' })) : null,
                item.color ? h('span', { class: 'item-dot', style: `--sw:${SWATCH[item.color] || '#999'}` }) : null,
                h('span', { class: 'item-index mono', text: String(i + 1).padStart(2, '0') }),
                h('span', { class: 'item-summary', text: summary(f.summary, item) }),
                h('span', { class: 'item-ctls' },
                    !f.fixed ? ctl('fa-solid fa-arrow-up', 'Move up', () => moveItem(path, i, i - 1)) : null,
                    !f.fixed ? ctl('fa-solid fa-arrow-down', 'Move down', () => moveItem(path, i, i + 1)) : null,
                    !f.fixed ? ctl('fa-regular fa-copy', 'Duplicate', () => {
                        const list = getIn(state.content, path);
                        list.splice(i + 1, 0, clone(item));
                        shiftOpen(path, i + 1, +1);
                        state.open.add(pathKey(path.concat(i + 1)));
                        changed(path.concat(i + 1), { rerender: true, rail: true });
                    }) : null,
                    !f.fixed ? ctl('fa-regular fa-trash-can', 'Delete', () => removeItem(path, i, f), 'danger') : null,
                    h('span', { class: 'item-chevron' }, h('i', { class: 'fa-solid fa-chevron-down' }))));

            // drag & drop reordering (grip is the handle, whole card is the target)
            if (!f.fixed) {
                const grip = header.querySelector('.item-grip');
                grip.addEventListener('click', e => e.stopPropagation());
                grip.addEventListener('dragstart', e => { e.dataTransfer.setData('text/item', key); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
                grip.addEventListener('dragend', () => card.classList.remove('dragging'));
                card.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/item')) { e.preventDefault(); card.classList.add('drop-target'); } });
                card.addEventListener('dragleave', () => card.classList.remove('drop-target'));
                card.addEventListener('drop', e => {
                    card.classList.remove('drop-target');
                    const src = e.dataTransfer.getData('text/item');
                    if (!src || !src.startsWith(pathKey(path) + '.')) return;
                    e.preventDefault();
                    moveItem(path, Number(src.slice(pathKey(path).length + 1)), i);
                });
            }

            const body = h('div', { class: 'item-body' });
            renderFields(body, f.fields, itemPath, item);
            body.addEventListener('focusin', e => {
                const fieldKey = (e.target.closest('[data-field]') || {}).dataset;
                state.focus = { section: path[0], list: path[1], index: i, field: fieldKey && fieldKey.field, path: itemPath };
                locateInPreview(false);
            });
            card.append(header, body);
            wrap.append(card);
        });

        if (!items.length) wrap.append(h('div', { class: 'list-empty', text: 'Nothing here yet.' }));
        return wrap;
    }

    // ================================================================ preview
    const iframe = () => $('#preview');
    let previewSeq = 0;
    let pendingLocate = false;

    const schedulePreview = debounce(refreshPreview, 350);

    async function refreshPreview() {
        const seq = ++previewSeq;
        $('#preview-busy').classList.add('on');
        try {
            const res = await api('POST', '/api/preview', { content: state.content });
            if (seq !== previewSeq) return;
            state.problems = res.problems || [];
            renderProblems();
            reloadIframe();
        } catch (e) {
            $('#preview-busy').classList.remove('on');
            toast('Preview failed: ' + e.message, { kind: 'error' });
        }
    }

    function reloadIframe() {
        const frame = iframe();
        let scrollY = 0;
        try { scrollY = frame.contentWindow.scrollY || 0; } catch (e) { /* not loaded */ }
        pendingLocate = true;
        frame.onload = () => {
            $('#preview-busy').classList.remove('on');
            try {
                frame.contentWindow.scrollTo(0, scrollY);
                frame.contentWindow.addEventListener('keydown', onKey);
            } catch (e) { /* ignore */ }
            if (afterPreviewLoad) { const fn = afterPreviewLoad; afterPreviewLoad = null; setTimeout(fn, 400); }
            else if (pendingLocate) { pendingLocate = false; setTimeout(() => locateInPreview(false), 60); }
        };
        frame.src = '/preview?t=' + Date.now();
    }

    function previewDoc() {
        try { return iframe().contentDocument; } catch (e) { return null; }
    }

    function scrollPreviewToSection(key) {
        const doc = previewDoc();
        if (!doc) return;
        const section = state.schema.find(s => s.key === key);
        const sel = section && section.anchor ? '#' + section.anchor : SECTION_ANCHOR_FALLBACK[key];
        if (!sel) { iframe().contentWindow.scrollTo({ top: 0, behavior: 'smooth' }); return; }
        const el = doc.querySelector(sel);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    /** Scroll the edited component into view in the preview and flash it. */
    function locateInPreview(force) {
        const doc = previewDoc();
        const f = state.focus;
        if (!doc || !f) return;
        let el = null;
        if (f.list != null && f.index != null) {
            const sel = PREVIEW_TARGETS[f.section + '.' + f.list];
            if (sel) {
                const nodes = doc.querySelectorAll(sel);
                el = SINGLE_TARGET.some(t => sel.startsWith(t)) ? nodes[0] : nodes[f.index];
            }
        }
        if (!el) {
            const section = state.schema.find(s => s.key === f.section);
            el = section && section.anchor ? doc.getElementById(section.anchor) : null;
            if (!el || !force) return;
        }
        // Experience: show the back of the card while editing back-of-card fields.
        if (f.section === 'experience' && f.list === 'items') {
            doc.querySelectorAll('.etl-card.flipped').forEach(c => c.classList.remove('flipped'));
            if (['headline', 'bullets'].includes(f.field)) {
                const card = el.querySelector('.etl-card');
                if (card) card.classList.add('flipped');
            }
        }
        const r = el.getBoundingClientRect();
        const vh = iframe().contentWindow.innerHeight;
        if (force || r.bottom < 40 || r.top > vh - 40) el.scrollIntoView({ behavior: force ? 'smooth' : 'auto', block: 'center' });
        el.setAttribute('data-factory-flash', '');
        clearTimeout(el._flashT);
        el._flashT = setTimeout(() => el.removeAttribute('data-factory-flash'), 900);
    }

    // ================================================================ save / revert
    async function save() {
        if (!isDirty()) return true;
        updateStatus('building…', 'busy');
        $('#save-btn').disabled = true;
        try {
            const res = await api('POST', '/api/save', { content: state.content });
            state.savedJSON = JSON.stringify(state.content);
            state.problems = res.problems || [];
            state.git = res.git;
            renderProblems();
            updatePublishBadge();
            updateStatus();
            toast('Saved to disk (not committed). Use “Preview & publish” to see the whole site and commit.', { kind: 'ok', ms: 4500 });
            return true;
        } catch (e) {
            state.problems = e.problems || state.problems;
            renderProblems();
            $('#problems-panel').hidden = false;
            updateStatus('build blocked', 'error');
            $('#save-btn').disabled = false;
            toast(e.message.split('\n')[0], { kind: 'error', ms: 5000 });
            return false;
        }
    }

    function revert() {
        if (!isDirty()) return;
        const backup = JSON.stringify(state.content);
        state.content = JSON.parse(state.savedJSON);
        renderRail(); renderEditor(); updateStatus(); schedulePreview();
        toast('Unsaved edits discarded', {
            ms: 6000,
            action: { label: 'Undo', run: () => { state.content = JSON.parse(backup); renderRail(); renderEditor(); updateStatus(); schedulePreview(); } }
        });
    }

    // ================================================================ review: preview before committing
    // Shows the WHOLE website with the draft (/draft/) next to the last commit
    // (/head/), lists what changed, and is the only place commits happen.
    const review = { data: null, view: 'after', width: '100%', lead: null };
    const SECTION_ORDER = ['home', 'about', 'experience', 'portfolio', 'skills', 'contact', 'footer'];
    // Where section-level (non-list) edits show up on the page.
    const SECTION_TARGETS = {
        hero: '#home .hero-identity', about: '#about .about-manifesto', experience: '#experience .section-header',
        portfolio: '#portfolio .section-header', skills: '#skills', contact: '#contact', footer: '#footer .footer-quote',
        ticker: '#data-ticker', site: null
    };
    const KIND_LABEL = { added: 'new', edited: 'edited', removed: 'removed', reordered: 'moved' };

    const frameOf = side => $(side === 'before' ? '#frame-before' : '#frame-after');
    const frameDoc = side => { try { return frameOf(side).contentDocument; } catch (e) { return null; } };
    const visibleSides = () => (review.view === 'split' ? ['before', 'after'] : [review.view]);

    async function openReview() {
        $('#review').hidden = false;
        document.body.classList.add('reviewing');
        $('#git-log').hidden = true;
        $('#review-changes').innerHTML = '<div class="review-empty mono">comparing with the last commit…</div>';
        $('#review-diff').textContent = '';
        await loadReview();
    }

    function closeReview() {
        $('#review').hidden = true;
        document.body.classList.remove('reviewing');
        // stop the two full sites (animations, canvases) while hidden
        frameOf('before').src = 'about:blank';
        frameOf('after').src = 'about:blank';
    }

    async function loadReview() {
        let d;
        try {
            d = await api('POST', '/api/review', { content: state.content });
        } catch (e) {
            $('#review-changes').innerHTML = '';
            $('#review-changes').append(h('div', { class: 'review-empty error', text: 'Could not build the preview: ' + e.message }));
            return;
        }
        review.data = d;
        if (!d.ok) {
            $('#review-changes').innerHTML = '';
            $('#review-changes').append(h('div', { class: 'review-empty error' },
                h('strong', { text: 'The preview could not be built:' }),
                ...d.problems.filter(p => p.level === 'error').map(p => h('div', { class: 'problem error', text: p.msg }))));
            $('#commit-only-btn').disabled = $('#commit-push-btn').disabled = true;
            return;
        }
        state.git = d.git;
        updatePublishBadge();
        const head = d.head;
        $('#review-meta').textContent = head
            ? `Before = last commit ${head.hash} · “${head.subject}” · ${head.when}`
            : 'No commits yet: everything is new';
        $('#pane-before-hash').textContent = head ? '· ' + head.hash : '';
        renderChanges();
        renderSourceDiff();
        renderReviewGit();
        if (!$('#commit-msg').value || $('#commit-msg').dataset.auto === '1') {
            $('#commit-msg').value = d.suggestedMessage;
            $('#commit-msg').dataset.auto = '1';
        }
        loadReviewFrames();
    }

    function loadReviewFrames() {
        const t = Date.now();
        for (const side of ['before', 'after']) {
            const frame = frameOf(side);
            frame.onload = () => prepareFrame(side);
            frame.src = (side === 'before' ? '/head/' : '/draft/') + '?t=' + t;
        }
        fitFrames();
    }

    /** Runs inside each loaded site: preview-only outlines, scroll sync, shortcuts. */
    function prepareFrame(side) {
        const doc = frameDoc(side);
        if (!doc || !doc.body || doc.location.href === 'about:blank') return;
        const win = doc.defaultView;
        const style = doc.createElement('style');
        style.textContent = [
            '.loader{display:none!important}',
            '[data-factory-mark]{outline-offset:6px}',
            '[data-factory-mark="added"]{outline:3px solid #2bb36f!important}',
            '[data-factory-mark="edited"]{outline:3px dashed #e0a030!important}',
            '[data-factory-mark="removed"]{outline:3px dashed #ff6b4a!important}',
            '[data-factory-flash]{outline:4px solid #7d6bff!important;outline-offset:8px;transition:outline-color .3s}',
            'html.factory-no-marks [data-factory-mark]:not([data-factory-flash]){outline:none!important}'
        ].join('\n');
        doc.head.appendChild(style);
        doc.body.classList.add('page-reveal'); // skip the loader animation inside the panes
        doc.documentElement.classList.toggle('factory-no-marks', !$('#review-outline').checked);
        markChanges(side);
        const lead = () => { review.lead = side; };
        ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(ev => win.addEventListener(ev, lead, { passive: true }));
        win.addEventListener('scroll', () => syncScroll(side), { passive: true });
        win.addEventListener('keydown', onKey);
    }

    function findTarget(doc, change, side) {
        if (!doc) return null;
        if (change.target) return doc.querySelector(change.target);
        const idx = side === 'before' ? change.oldIndex : change.newIndex;
        if (change.list && idx != null) {
            const sel = PREVIEW_TARGETS[change.section + '.' + change.list];
            if (sel) {
                const nodes = doc.querySelectorAll(sel);
                return SINGLE_TARGET.some(t => sel.startsWith(t)) ? nodes[0] : nodes[idx] || null;
            }
        }
        const section = state.schema.find(s => s.key === change.section);
        if (change.list) return section && section.anchor ? doc.getElementById(section.anchor) : null;
        const sel = SECTION_TARGETS[change.section];
        return sel ? doc.querySelector(sel) : null;
    }

    function markChanges(side) {
        const doc = frameDoc(side);
        if (!doc || !review.data) return;
        review.data.changes.forEach(c => {
            if (c.kind === 'reordered') return;
            if (side === 'before' && c.kind === 'added') return;
            if (side === 'after' && c.kind === 'removed') return;
            const el = findTarget(doc, c, side);
            if (el && !el.hasAttribute('data-factory-mark')) el.setAttribute('data-factory-mark', c.kind);
        });
    }

    /** Side by side: keep both sites on the same part of the page. */
    function syncScroll(from) {
        if (review.view !== 'split' || review.lead !== from) return;
        const to = from === 'before' ? 'after' : 'before';
        const a = frameDoc(from), b = frameDoc(to);
        if (!a || !b || !a.body || !b.body) return;
        const y = a.defaultView.scrollY;
        const absTop = (doc, el) => el.getBoundingClientRect().top + doc.defaultView.scrollY;
        let id = null;
        for (const s of SECTION_ORDER) { const el = a.getElementById(s); if (el && absTop(a, el) <= y + 1) id = s; }
        const ea = id && a.getElementById(id), eb = id && b.getElementById(id);
        let target = y;
        if (ea && eb) {
            const ratio = ea.offsetHeight ? (y - absTop(a, ea)) / ea.offsetHeight : 0;
            target = absTop(b, eb) + ratio * eb.offsetHeight;
        }
        b.defaultView.scrollTo(0, target);
    }

    function focusChange(index) {
        const c = review.data.changes[index];
        $$('.change').forEach((el, i) => el.classList.toggle('active', i === index));
        if (c.kind === 'removed' && review.view === 'after') setReviewView('split');
        if (c.kind === 'added' && review.view === 'before') setReviewView('split');
        review.lead = null; // programmatic scroll: don't sync
        for (const side of visibleSides()) {
            const doc = frameDoc(side);
            const el = findTarget(doc, c, side);
            if (!el) continue;
            if (c.section === 'experience' && c.list === 'items') {
                const card = el.querySelector('.etl-card');
                const back = (c.details || []).some(d => /headline|highlights/i.test(d.field));
                if (card) card.classList.toggle('flipped', back);
            }
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.setAttribute('data-factory-flash', '');
            clearTimeout(el._flashT);
            el._flashT = setTimeout(() => el.removeAttribute('data-factory-flash'), 1400);
        }
    }

    function renderChanges() {
        const d = review.data;
        const box = $('#review-changes');
        box.innerHTML = '';
        $('#review-count').textContent = d.changes.length;
        if (!d.hasCommittedContent && d.head) {
            box.append(h('div', { class: 'review-note-box' }, 'The last commit has no admin/content.json yet, so every item is listed as new.'));
        }
        if ((d.demoChecks || []).length) {
            const bad = d.demoChecks.filter(c => c.level === 'error').length;
            box.append(h('div', { class: 'demo-checks' },
                h('div', { class: 'change-section mono', text: bad ? `Live demos · ${bad} won't work for visitors` : 'Live demos' }),
                d.demoChecks.map(c => h('div', { class: 'demo-check ' + (c.level || 'unknown') },
                    h('i', { class: 'fa-solid ' + (HF_ICON[c.level] || HF_ICON.unknown) }),
                    h('div', {}, h('strong', { text: `${c.project} · ${c.kind}` }), h('span', { text: ' ' + (c.message || '') }))))));
        }
        if (!d.changes.length) {
            box.append(h('div', { class: 'review-empty' },
                h('i', { class: 'fa-solid fa-circle-check' }),
                h('strong', { text: d.htmlChanged ? 'Markup changes only' : 'No changes since the last commit' }),
                h('span', { text: d.htmlChanged ? 'Content is the same, but docs/index.html differs. See the source diff.' : 'The website below is exactly what is committed.' })));
            return;
        }
        box.append(h('div', { class: 'review-legend mono' },
            h('span', { class: 'lg lg-added', text: 'new' }), h('span', { class: 'lg lg-edited', text: 'edited' }),
            h('span', { class: 'lg lg-removed', text: 'removed' }), h('span', { class: 'dim', text: '· click to find on the page' })));
        let lastSection = null;
        d.changes.forEach((c, i) => {
            if (c.sectionLabel !== lastSection) { box.append(h('div', { class: 'change-section mono', text: c.sectionLabel })); lastSection = c.sectionLabel; }
            const details = (c.details || []).slice(0, 6).map(dt => h('div', { class: 'change-detail' },
                h('span', { class: 'cd-field', text: dt.field }),
                dt.before !== undefined && dt.before !== '' ? h('span', { class: 'cd-before', text: clip(dt.before) }) : null,
                dt.before !== undefined && dt.before !== '' ? h('i', { class: 'fa-solid fa-arrow-right cd-arrow' }) : null,
                h('span', { class: 'cd-after', text: clip(dt.after) || '(empty)' })));
            if ((c.details || []).length > 6) details.push(h('div', { class: 'change-detail dim', text: `+ ${c.details.length - 6} more fields` }));
            box.append(h('button', { class: 'change change-' + c.kind, onclick: () => focusChange(i) },
                h('span', { class: 'change-kind mono', text: KIND_LABEL[c.kind] }),
                h('span', { class: 'change-title', text: c.title }),
                details.length ? h('div', { class: 'change-details' }, details) : null));
        });
    }
    const clip = s => { s = String(s == null ? '' : s); return s.length > 140 ? s.slice(0, 137) + '…' : s; };

    function renderSourceDiff() {
        const pre = $('#review-diff');
        pre.innerHTML = '';
        const diff = review.data.sourceDiff;
        if (!diff.trim()) { pre.textContent = 'docs/index.html is identical to the last commit.'; return; }
        diff.split('\n').forEach(line => {
            const cls = line.startsWith('@@') ? 'd-hunk' : line.startsWith('+') ? 'd-add' : line.startsWith('-') ? 'd-del' : 'd-ctx';
            pre.append(h('span', { class: cls, text: line + '\n' }));
        });
    }

    function renderReviewGit() {
        const d = review.data, g = d.git, box = $('#review-git');
        box.innerHTML = '';
        if (!g.available) { box.append(h('span', { class: 'warn-text', text: 'Not a git repository: commit is unavailable.' })); }
        else {
            box.append(h('div', {}, h('span', { class: 'dim', text: 'branch ' }), h('code', { text: g.branch }),
                g.hasUpstream ? h('span', { class: 'dim', text: ` · ${g.ahead} ahead · ${g.behind} behind` }) : h('span', { class: 'warn-text', text: ' · not pushed yet' })));
            if (g.behind) box.append(h('div', { class: 'warn-text', text: `The remote has ${g.behind} commit(s) you don't have. Pull before pushing.` }));
            if (d.assets && d.assets.length) box.append(h('div', { class: 'dim', text: 'Also updates: ' + d.assets.join(', ') }));
            if (d.otherFiles.length) box.append(h('div', { class: 'warn-text', text: 'Also changed in docs/ and will be committed: ' + d.otherFiles.map(f => f.slice(3)).join(', ') }));
        }
        const pending = d.changes.length || d.htmlChanged || (d.assets || []).length || isDirty() || (g.changes || []).length;
        $('#commit-only-btn').disabled = !g.available || !pending;
        $('#commit-push-btn').disabled = !g.available || (!pending && !g.ahead);
        $('#commit-push-btn span').textContent = pending ? 'Commit & push' : 'Push';
    }

    function setReviewView(view) {
        review.view = view;
        $('#review-stage').dataset.view = view;
        $$('#review-view button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
        fitFrames();
    }

    /**
     * Render each pane at a real device width and scale it down to fit, so the
     * site shows the layout visitors get (desktop = a 1440px viewport), even in
     * a narrow side-by-side pane.
     */
    const DESKTOP_WIDTH = 1440;
    function fitFrames() {
        for (const side of ['before', 'after']) {
            const frame = frameOf(side);
            const box = frame.parentElement;
            const cs = getComputedStyle(box);
            const availW = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
            const availH = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
            if (!availW || !availH) continue; // pane hidden
            const target = review.width === '100%' ? Math.max(DESKTOP_WIDTH, availW) : parseInt(review.width, 10);
            const scale = Math.min(1, availW / target);
            frame.style.width = target + 'px';
            frame.style.height = (availH / scale) + 'px';
            frame.style.transform = scale < 1 ? `scale(${scale})` : '';
            frame.style.flex = '0 0 auto';
            // a scaled element keeps its layout size: pull the wrapper back in
            frame.style.marginRight = scale < 1 ? (-(target - target * scale)) + 'px' : '';
            frame.style.marginBottom = scale < 1 ? (-(availH / scale - availH)) + 'px' : '';
            const label = $(side === 'before' ? '#pane-before-zoom' : '#pane-after-zoom');
            if (!label) continue;
            label.textContent = `${review.width === '100%' ? 'desktop' : review.width === '820px' ? 'tablet' : 'mobile'} ${target}px` + (scale < 1 ? ` · ${Math.round(scale * 100)}%` : '');
        }
    }

    async function commitFromReview(push) {
        const log = $('#git-log');
        $('#commit-only-btn').disabled = $('#commit-push-btn').disabled = true;
        if (isDirty()) {
            const ok = await save();
            if (!ok) { renderReviewGit(); return; }
        }
        log.hidden = false;
        log.textContent = push ? 'committing and pushing…' : 'committing…';
        try {
            const res = await api('POST', '/api/publish', { message: $('#commit-msg').value, push });
            log.textContent = res.log.join('\n\n') || 'done';
            state.git = res.git;
            state.touched.clear();
            renderRail();
            $('#commit-msg').value = '';
            toast(push ? 'Committed and pushed. GitHub Pages will update shortly.' : 'Committed locally. Push when ready.', { kind: 'ok', ms: 6000 });
        } catch (e) {
            log.textContent = (e.log || []).join('\n\n') + (e.log ? '\n\n' : '') + 'Error: ' + e.message;
            toast(e.message, { kind: 'error' });
        }
        await loadReview();
        $('#git-log').hidden = false;
    }

    // ================================================================ boot
    function onKey(e) {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
        if (e.key === 'Escape' && !$('#review').hidden) closeReview();
    }

    async function boot() {
        const res = await api('GET', '/api/state');
        state.schema = res.schema;
        state.content = res.content;
        state.savedJSON = JSON.stringify(res.content);
        state.git = res.git;
        if (!state.schema.some(s => s.key === state.active)) state.active = 'experience';

        const dl = $('#icon-suggestions');
        ICONS.forEach(i => dl.append(h('option', { value: i })));

        renderRail();
        renderEditor(true);
        updateStatus();
        updatePublishBadge();
        refreshPreview().then(() => setTimeout(() => scrollPreviewToSection(state.active), 400));

        // Offer to restore a draft from a previous session.
        try {
            const draft = JSON.parse(localStorage.getItem('factory-draft') || 'null');
            if (draft && draft.base === state.savedJSON && draft.json !== state.savedJSON) {
                toast('Unsaved edits from your last session were found.', {
                    ms: 12000,
                    action: { label: 'Restore', run: () => { state.content = JSON.parse(draft.json); renderRail(); renderEditor(); updateStatus(); schedulePreview(); } }
                });
            }
        } catch (e) { /* ignore */ }

        $('#save-btn').addEventListener('click', save);
        $('#revert-btn').addEventListener('click', revert);
        $('#publish-btn').addEventListener('click', openReview);
        $('#review-back').addEventListener('click', closeReview);
        $('#commit-only-btn').addEventListener('click', () => commitFromReview(false));
        $('#commit-push-btn').addEventListener('click', () => commitFromReview(true));
        $('#commit-msg').addEventListener('input', () => { $('#commit-msg').dataset.auto = '0'; });
        $$('#review-view button').forEach(b => b.addEventListener('click', () => setReviewView(b.dataset.view)));
        $$('#review-device button').forEach(b => b.addEventListener('click', () => {
            $$('#review-device button').forEach(x => x.classList.toggle('active', x === b));
            review.width = b.dataset.w;
            $('#review-stage').classList.toggle('framed', b.dataset.w !== '100%');
            // reload so each site starts at this width, as it would on that device
            if (review.data && review.data.ok) loadReviewFrames(); else fitFrames();
        }));
        window.addEventListener('resize', () => { if (!$('#review').hidden) fitFrames(); });
        $('#review-theme').addEventListener('click', () => ['before', 'after'].forEach(side => {
            const doc = frameDoc(side);
            const btn = doc && doc.getElementById('theme-button');
            if (btn) btn.click();
        }));
        $('#review-outline').addEventListener('change', e => ['before', 'after'].forEach(side => {
            const doc = frameDoc(side);
            if (doc && doc.documentElement) doc.documentElement.classList.toggle('factory-no-marks', !e.target.checked);
        }));
        $$('.review-tabs button').forEach(b => b.addEventListener('click', () => {
            $$('.review-tabs button').forEach(x => x.classList.toggle('active', x === b));
            $('#review-changes').hidden = b.dataset.tab !== 'changes';
            $('#review-source').hidden = b.dataset.tab !== 'source';
        }));
        $('#problems-btn').addEventListener('click', () => { $('#problems-panel').hidden = !$('#problems-panel').hidden; });
        $('#reload-preview').addEventListener('click', refreshPreview);
        $('#theme-toggle').addEventListener('click', () => {
            const doc = previewDoc();
            const btn = doc && doc.getElementById('theme-button');
            if (btn) btn.click();
        });
        $$('#device-seg button').forEach(b => b.addEventListener('click', () => {
            $$('#device-seg button').forEach(x => x.classList.toggle('active', x === b));
            iframe().style.width = b.dataset.w;
            $('#preview-stage').classList.toggle('framed', b.dataset.w !== '100%');
        }));
        document.addEventListener('keydown', onKey);
        window.addEventListener('beforeunload', e => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });
    }

    boot().catch(e => {
        $('#editor').innerHTML = '';
        $('#editor').append(h('div', { class: 'editor-empty error' }, h('strong', { text: 'Could not load the builder.' }), h('pre', { text: e.message })));
    });
})();
