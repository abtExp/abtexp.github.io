/* ========================================================================
   CONTENT SCHEMA
   One definition drives three things:
     1. the admin form (field types, labels, help text, conditional fields),
     2. defaults for newly added list items (experience, projects, ...),
     3. light validation/normalisation before a build.
   ======================================================================== */
'use strict';

const { readRegistry } = require('./styles');

// Colour options are NOT listed here: each colour field names the component
// type whose variants it may use (`palette`), and the options are read from
// docs/style/style.css at runtime (see withRegistry / styles.js).

const BUILTIN_DEMOS = [
    { value: 'crowd',   label: 'Crowd density (canvas)' },
    { value: 'diar',    label: 'Speaker diarization (canvas)' },
    { value: 'plate',   label: 'License plate (svg)' },
    { value: 'codegen', label: 'Code generation (typing)' },
    { value: 'vad',     label: 'Voice activity (canvas)' },
    { value: 'mlops',   label: 'MLOps pipeline (flow)' }
];

// Card visuals that exist as standalone ambient animations in the site.
const { BROWSER_TASKS, DTYPES, parseSpaceId, parseModelId } = require('./hf');
const LIVE_TYPES = ['space', 'model'];

const VISUAL_PRESETS = BUILTIN_DEMOS.filter(d => ['crowd', 'diar', 'plate', 'vad'].includes(d.value));

const SECTIONS = [
    // ------------------------------------------------------------------ SITE
    {
        key: 'site', label: 'Site & SEO', icon: 'fa-solid fa-globe', anchor: null,
        description: 'Page title, search snippet and link-preview (Open Graph / Twitter) text.',
        fields: [
            { key: 'title', label: 'Page title', type: 'text', required: true },
            { key: 'author', label: 'Author', type: 'text' },
            { key: 'description', label: 'Search description', type: 'textarea', rows: 2, help: 'Shown by search engines under the title.' },
            { key: 'shareDescription', label: 'Link-preview description', type: 'textarea', rows: 2, help: 'Shown when the link is shared on social media.' },
            { key: 'url', label: 'Canonical URL', type: 'url' },
            { key: 'ogImage', label: 'Share image URL', type: 'url', help: 'Absolute URL, 1200×630.' },
            { key: 'twitterHandle', label: 'X / Twitter handle', type: 'text', placeholder: '@handle' }
        ]
    },
    // ------------------------------------------------------------------ HERO
    {
        key: 'hero', label: 'Hero', icon: 'fa-solid fa-user', anchor: 'home',
        description: 'The first screen: name, role, call-to-action and social links.',
        fields: [
            { key: 'name', label: 'Name', type: 'text', required: true },
            { key: 'role', label: 'Role line', type: 'text' },
            { key: 'tagline', label: 'Highlighted tagline', type: 'text', help: 'Rendered in the mint serif italic after the role.' },
            { key: 'location', label: 'Location', type: 'text' },
            { key: 'status', label: 'Status', type: 'text', placeholder: 'open to opportunities' },
            { key: 'bio', label: 'Screen-reader / SEO bio', type: 'textarea', rows: 3, help: 'Visually hidden, read by search engines and screen readers.' },
            { key: 'ctaLabel', label: 'Primary button label', type: 'text' },
            { key: 'resumeLabel', label: 'Resume button label', type: 'text' },
            { key: 'resumeUrl', label: 'Resume URL', type: 'url' },
            {
                key: 'socials', label: 'Social links', type: 'list', summary: '{label}',
                newItem: { label: 'New link', icon: 'fa-solid fa-link', url: 'https://' },
                fields: [
                    { key: 'label', label: 'Label', type: 'text' },
                    { key: 'icon', label: 'Icon', type: 'icon' },
                    { key: 'url', label: 'URL', type: 'url' }
                ]
            },
            { type: 'heading', label: 'Animated portrait' },
            {
                key: 'portraitImage', label: 'Portrait photo', type: 'portrait', default: 'resources/images/cutout.png',
                help: 'Upload any photo of yourself. The background is removed, and the detection boxes, k-means clusters and ML-terms portrait are regenerated from it.'
            },
            {
                key: 'portraitBoxes', label: 'Detection boxes', itemLabel: 'detection box', type: 'list', fixed: true, summary: '{id} · {label}',
                help: 'Shown in the object-detection scene. Drag the boxes on the photo above to move or resize them.',
                default: [
                    { id: 'hair', box: [326, 20, 674, 366], label: '5+ yrs shipping ML', conf: 0.97, side: 'left' },
                    { id: 'glasses', box: [334, 372, 658, 486], label: 'Senior ML Engineer', conf: 0.99, side: 'right' },
                    { id: 'face', box: [360, 250, 640, 706], label: 'Anubhav Tiwari', conf: 0.99, side: 'left' },
                    { id: 'shirt', box: [36, 700, 966, 998], label: 'Bangalore · India', conf: 0.95, side: 'right' }
                ],
                fields: [
                    { key: 'label', label: 'Label', type: 'text', required: true },
                    { key: 'conf', label: 'Confidence', type: 'number', min: 0, max: 0.99, step: 0.01, half: true },
                    { key: 'side', label: 'Label side', type: 'select', half: true, options: [
                        { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }
                    ] },
                    { key: 'box', label: 'Position', type: 'box', hidden: true }
                ]
            },
            {
                key: 'clusterLabels', label: 'Portrait cluster labels', type: 'list', fixed: true, summary: '{text}',
                help: 'The five labels that appear over the k-means scene of the animated portrait.',
                fields: [{ key: 'text', label: 'Label', type: 'text' }]
            }
        ]
    },
    // ----------------------------------------------------------------- ABOUT
    {
        key: 'about', label: 'About', icon: 'fa-solid fa-feather', anchor: 'about',
        description: 'Manifesto headline, body copy and the domain cards.',
        fields: [
            { key: 'eyebrow', label: 'Eyebrow label', type: 'text' },
            { key: 'headline', label: 'Headline', type: 'rich', breaks: true, rows: 2, help: 'New line = line break.' },
            { key: 'body', label: 'Body', type: 'textarea', rows: 5 },
            {
                key: 'cards', label: 'Domain cards', type: 'list', summary: '{title}', max: 6,
                newItem: { color: 'coral', icon: 'fa-solid fa-cube', title: 'New domain', text: 'Describe the domain.', viz: 'bbox' },
                fields: [
                    { key: 'title', label: 'Title', type: 'text' },
                    { key: 'text', label: 'Text', type: 'textarea', rows: 3 },
                    { key: 'icon', label: 'Icon', type: 'icon' },
                    { key: 'color', label: 'Colour', type: 'color', palette: 'about' },
                    { key: 'viz', label: 'Mini visual', type: 'select', options: [
                        { value: 'bbox', label: 'Bounding boxes' },
                        { value: 'wave', label: 'Animated wave' },
                        { value: 'tokens', label: 'Code tokens' },
                        { value: 'none', label: 'None' }
                    ] }
                ]
            }
        ]
    },
    // ------------------------------------------------------------ EXPERIENCE
    {
        key: 'experience', label: 'Experience', icon: 'fa-solid fa-briefcase', anchor: 'experience',
        description: 'Timeline of roles. Newest first — cards alternate right / left automatically.',
        fields: [
            { key: 'eyebrow', label: 'Eyebrow label', type: 'text' },
            { key: 'title', label: 'Section title', type: 'rich' },
            { key: 'lede', label: 'Lede', type: 'textarea', rows: 2 },
            {
                key: 'items', label: 'Roles', type: 'list', summary: '{company} · {role}', addLabel: 'Add role', prepend: true,
                newItem: {
                    company: 'New Company', role: 'Machine Learning Engineer', start: String(new Date().getFullYear()), end: 'Present',
                    icon: 'fa-solid fa-building', color: 'mint', badge: '', badgeTone: 'mint', active: false,
                    tags: ['ML'], headline: 'One sentence on the *impact* of this role.', bullets: ['First achievement']
                },
                fields: [
                    { key: 'company', label: 'Company', type: 'text', required: true },
                    { key: 'role', label: 'Role', type: 'text', required: true },
                    { key: 'start', label: 'Start', type: 'text', half: true },
                    { key: 'end', label: 'End', type: 'text', half: true, placeholder: 'Present' },
                    { key: 'icon', label: 'Icon', type: 'icon', half: true },
                    { key: 'color', label: 'Colour', type: 'color', palette: 'experience', half: true },
                    { key: 'badge', label: 'Badge text', type: 'text', half: true, placeholder: 'current / origin / (empty)' },
                    { key: 'badgeTone', label: 'Badge tone', type: 'select', half: true, options: [{ value: 'mint', label: 'mint' }, { value: 'amber', label: 'amber' }] },
                    { key: 'active', label: 'Pulsing dot (current role)', type: 'bool' },
                    { key: 'tags', label: 'Tags', type: 'tags' },
                    { key: 'headline', label: 'Back-of-card headline', type: 'rich', rows: 2 },
                    { key: 'bullets', label: 'Highlights', type: 'lines', help: 'One per line.' }
                ]
            }
        ]
    },
    // ------------------------------------------------------------- PORTFOLIO
    {
        key: 'portfolio', label: 'Work / Projects', icon: 'fa-solid fa-flask', anchor: 'portfolio',
        description: 'Project cards. Numbers (P.01…) are assigned from the order. Two half-width cards share a row.',
        fields: [
            { key: 'eyebrow', label: 'Eyebrow label', type: 'text' },
            { key: 'title', label: 'Section title', type: 'rich', help: '{Count} / {count} become the number of projects as a word, e.g. "Six".' },
            { key: 'lede', label: 'Lede', type: 'textarea', rows: 2 },
            {
                key: 'projects', label: 'Projects', type: 'list', summary: '{shortTitle}', addLabel: 'Add project',
                newItem: {
                    shortTitle: 'New Project', color: 'azure', size: 'half', domain: 'ml · python',
                    headline: 'What it does, with the *key result* highlighted.', body: 'One supporting sentence.',
                    tags: ['Python'], demoType: 'none', demoKey: 'crowd', demoUrl: '', demoLabel: 'See live demo',
                    demoSpace: '', demoTask: 'object-detection', demoModel: '', demoDtype: 'q8', demoSample: '', demoFallback: 'none',
                    visualType: 'icons', visualPreset: 'crowd',
                    code: '# example\ndef run(x):\n    return model(x)', icons: ['fa-solid fa-database', 'fa-solid fa-gears', 'fa-solid fa-rocket']
                },
                fields: [
                    { key: 'shortTitle', label: 'Short title', type: 'text', required: true, help: 'Used for the demo window title and in this list.' },
                    { key: 'color', label: 'Colour', type: 'color', palette: 'project', half: true },
                    { key: 'size', label: 'Width', type: 'select', half: true, options: [{ value: 'half', label: 'Half width' }, { value: 'full', label: 'Full width (hero)' }] },
                    { key: 'domain', label: 'Domain line', type: 'text', placeholder: 'computer vision · pytorch' },
                    { key: 'headline', label: 'Headline', type: 'rich', rows: 2 },
                    { key: 'body', label: 'Body', type: 'textarea', rows: 2 },
                    { key: 'tags', label: 'Tags', type: 'tags' },
                    { type: 'heading', label: 'Live demo' },
                    { key: 'demoType', label: 'Demo', type: 'select', options: [
                        { value: 'none', label: 'No demo' },
                        { value: 'space', label: 'Hugging Face Space (your live app, in the demo window)' },
                        { value: 'model', label: 'Small model running in the visitor\'s browser' },
                        { value: 'builtin', label: 'Built-in animation (demo window)' },
                        { value: 'embed', label: 'Embedded URL (any site that allows iframes)' },
                        { value: 'link', label: 'External link (opens a new tab)' }
                    ] },
                    { key: 'demoSpace', label: 'Space', type: 'text', check: 'space', placeholder: 'owner/space-name', when: { key: 'demoType', is: ['space'] },
                        help: 'A public Gradio, Streamlit or Docker Space, as owner/name or its huggingface.co/spaces/… link. It opens inside the demo window, following the site\'s light/dark theme for Gradio apps.' },
                    { key: 'demoTask', label: 'Task', type: 'select', options: BROWSER_TASKS.map(({ value, label }) => ({ value, label })), when: { key: 'demoType', is: ['model'] },
                        help: 'Decides the demo screen: image tasks get upload / camera, audio tasks get record / upload, text tasks get a prompt.' },
                    { key: 'demoModel', label: 'Model', type: 'text', check: 'model', placeholder: 'owner/model-name', when: { key: 'demoType', is: ['model'] },
                        help: 'For small models only (aim for under 100 MB): a public model with ONNX weights (Transformers.js-compatible, e.g. from Xenova/ or onnx-community/). It downloads to the visitor\'s browser once and runs there. For anything bigger, use a Space.' },
                    { key: 'demoDtype', label: 'Precision', type: 'select', options: DTYPES, half: true, when: { key: 'demoType', is: ['model'] } },
                    { key: 'demoSample', label: 'Example input', type: 'text', half: true, when: { key: 'demoType', is: ['model'] },
                        placeholder: 'image / audio URL, or a prompt',
                        help: 'Run automatically when the demo opens. Image/audio: a URL or a file in docs/ (e.g. resources/demo/street.jpg). Text: the starting prompt.' },
                    { key: 'demoFallback', label: 'If the live demo is unavailable', type: 'select', when: { key: 'demoType', is: LIVE_TYPES },
                        options: [{ value: 'none', label: 'Show a message and a link' }].concat(BUILTIN_DEMOS.map(d => ({ value: d.value, label: 'Offer the built-in animation: ' + d.label }))) },
                    { key: 'demoKey', label: 'Built-in demo', type: 'select', options: BUILTIN_DEMOS, when: { key: 'demoType', is: ['builtin'] } },
                    { key: 'demoUrl', label: 'Demo URL', type: 'url', when: { key: 'demoType', is: ['embed', 'link'] },
                        help: 'Embedding works for sites that allow iframes (e.g. Hugging Face Spaces *.hf.space, Gradio, Streamlit).' },
                    { key: 'demoLabel', label: 'Button label', type: 'text', when: { key: 'demoType', is: ['builtin', 'embed', 'link', 'space', 'model'] } },
                    { type: 'action', action: 'try-demo', label: 'Try this demo in the preview', when: { key: 'demoType', is: ['builtin', 'embed', 'link', 'space', 'model'] } },
                    { type: 'heading', label: 'Card visual' },
                    { key: 'visualType', label: 'Visual', type: 'select', help: 'Every option reuses an existing card visual, so new cards match the current ones.', options: [
                        { value: 'preset', label: 'Animated preset (crowd / diarization / plate / VAD)' },
                        { value: 'code', label: 'Code snippet (same style as P.04)' },
                        { value: 'icons', label: 'Icon pipeline (same style as P.06)' }
                    ] },
                    { key: 'visualPreset', label: 'Preset', type: 'select', options: VISUAL_PRESETS, when: { key: 'visualType', is: ['preset'] } },
                    { key: 'code', label: 'Code', type: 'code', rows: 6, when: { key: 'visualType', is: ['code'] }, help: 'Python-ish highlighting is applied automatically.' },
                    { key: 'icons', label: 'Pipeline icons', type: 'tags', icons: true, maxFrom: 'pipelineSteps', when: { key: 'visualType', is: ['icons'] }, help: 'Font Awesome classes, in order. Limited to the number of animated steps the stylesheet defines.' }
                ]
            }
        ]
    },
    // ---------------------------------------------------------------- SKILLS
    {
        key: 'skills', label: 'Skills', icon: 'fa-solid fa-layer-group', anchor: 'skills',
        description: 'The model_card.yaml block.',
        fields: [
            { key: 'eyebrow', label: 'Eyebrow label', type: 'text' },
            { key: 'title', label: 'Section title', type: 'rich' },
            { key: 'file', label: 'Card file name', type: 'text', half: true },
            { key: 'version', label: 'Card tag', type: 'text', half: true },
            {
                key: 'domains', label: 'Domain pills', type: 'list', summary: '{label}',
                newItem: { label: 'new domain', color: 'mint' },
                fields: [
                    { key: 'label', label: 'Label', type: 'text', half: true },
                    { key: 'color', label: 'Colour', type: 'color', palette: 'pill', half: true }
                ]
            },
            {
                key: 'rows', label: 'Skill rows', type: 'list', summary: '{key}',
                newItem: { key: 'new_row', core: [], other: [] },
                fields: [
                    { key: 'key', label: 'Key', type: 'text' },
                    { key: 'core', label: 'Core (highlighted)', type: 'tags' },
                    { key: 'other', label: 'Other', type: 'tags' }
                ]
            },
            { key: 'status', label: 'Status line', type: 'text' }
        ]
    },
    // --------------------------------------------------------------- CONTACT
    {
        key: 'contact', label: 'Contact', icon: 'fa-solid fa-paper-plane', anchor: 'contact',
        description: 'Typed terminal and the contact channel links.',
        fields: [
            { key: 'eyebrow', label: 'Eyebrow label', type: 'text' },
            { key: 'title', label: 'Section title', type: 'rich' },
            { type: 'heading', label: 'Terminal' },
            { key: 'terminalTitle', label: 'Window title', type: 'text' },
            { key: 'whoami', label: '$ whoami output', type: 'text' },
            {
                key: 'pairs', label: 'contact.json fields', type: 'list', summary: '{key}: {value}',
                newItem: { key: 'key', value: 'value' },
                fields: [
                    { key: 'key', label: 'Key', type: 'text', half: true },
                    { key: 'value', label: 'Value', type: 'text', half: true }
                ]
            },
            { key: 'echo', label: 'Closing echo line', type: 'text' },
            { type: 'heading', label: 'Channels' },
            {
                key: 'channels', label: 'Channels', type: 'list', summary: '{label} · {value}',
                newItem: { label: 'new channel', value: 'example.com', url: 'https://', icon: 'fa-solid fa-link', color: 'mint' },
                fields: [
                    { key: 'label', label: 'Label', type: 'text', half: true },
                    { key: 'value', label: 'Display value', type: 'text', half: true },
                    { key: 'url', label: 'URL', type: 'url' },
                    { key: 'icon', label: 'Icon', type: 'icon', half: true },
                    { key: 'color', label: 'Colour', type: 'color', palette: 'channel', half: true }
                ]
            }
        ]
    },
    // ---------------------------------------------------------------- TICKER
    {
        key: 'ticker', label: 'Ticker', icon: 'fa-solid fa-scroll', anchor: null,
        description: 'The scrolling ML-log strip at the very top of the page.',
        fields: [
            {
                key: 'items', label: 'Entries', type: 'list', summary: '[{tag}] {msg}',
                newItem: { tag: 'INFO', msg: 'something happened' },
                fields: [
                    { key: 'tag', label: 'Tag', type: 'text', half: true },
                    { key: 'msg', label: 'Message', type: 'text', half: true }
                ]
            }
        ]
    },
    // ---------------------------------------------------------------- FOOTER
    {
        key: 'footer', label: 'Footer', icon: 'fa-solid fa-shoe-prints', anchor: 'footer',
        description: 'Sign-off quote and copyright line.',
        fields: [
            { key: 'signoff', label: 'Comment above quote', type: 'text' },
            { key: 'quote', label: 'Quote', type: 'rich' },
            { key: 'copyright', label: 'Copyright', type: 'text' },
            { key: 'madeIn', label: '"made with ♥ in …"', type: 'text' }
        ]
    }
];

// ---------------------------------------------------------------- helpers

/** Walk every field (including list item fields). */
function eachField(fields, fn) {
    for (const f of fields) {
        fn(f);
        if (f.fields) eachField(f.fields, fn);
    }
}

/**
 * The schema as the admin sees it: colour options and limits filled in from
 * the site's stylesheet, so only existing variants can be chosen.
 */
function withRegistry() {
    const reg = readRegistry();
    const sections = JSON.parse(JSON.stringify(SECTIONS));
    for (const s of sections) {
        eachField(s.fields, f => {
            if (f.type === 'color') f.options = (reg.palettes[f.palette] || []).map(c => ({ value: c, label: c }));
            if (f.maxFrom) f.max = reg[f.maxFrom];
            if (f.type === 'list' && f.newItem) {
                // defaults must be a variant this component type supports
                for (const sub of f.fields) {
                    if (sub.type === 'color' && !(reg.palettes[sub.palette] || []).includes(f.newItem[sub.key])) {
                        f.newItem[sub.key] = (reg.palettes[sub.palette] || [])[0];
                    }
                }
            }
        });
    }
    return sections;
}

/** Fill missing keys of list items from the schema's newItem defaults. */
function normalise(content) {
    const out = JSON.parse(JSON.stringify(content || {}));
    for (const section of SECTIONS) {
        out[section.key] = out[section.key] || {};
        normaliseFields(out[section.key], section.fields);
    }
    return out;
}

function normaliseFields(obj, fields) {
    for (const f of fields) {
        if (!f.key) continue;
        if (f.type === 'list') {
            if (!Array.isArray(obj[f.key])) obj[f.key] = f.default ? JSON.parse(JSON.stringify(f.default)) : [];
            obj[f.key] = obj[f.key].map(item => {
                const merged = Object.assign({}, f.newItem || {}, item);
                normaliseFields(merged, f.fields);
                return merged;
            });
        } else if (f.type === 'tags' || f.type === 'lines') {
            if (!Array.isArray(obj[f.key])) obj[f.key] = obj[f.key] ? String(obj[f.key]).split('\n') : [];
        } else if (f.type === 'bool') {
            obj[f.key] = !!obj[f.key];
        } else if (f.type === 'number') {
            obj[f.key] = obj[f.key] === '' || obj[f.key] == null || isNaN(+obj[f.key]) ? (f.min || 0) : +obj[f.key];
        } else if (obj[f.key] == null || (f.default && obj[f.key] === '')) {
            obj[f.key] = f.default || '';
        }
    }
}

/** Return a list of human-readable problems (empty when valid). */
function validate(content) {
    const problems = [];
    for (const section of SECTIONS) {
        checkFields(content[section.key] || {}, section.fields, section.label, problems);
    }
    const projects = (content.portfolio && content.portfolio.projects) || [];
    // Half-width cards are laid out in pairs; flag a half card left alone in its row.
    let halfRun = 0;
    projects.forEach((p, i) => {
        if (p.size === 'full') {
            if (halfRun % 2 === 1) problems.push({ level: 'warn', msg: `Work: project before P.${String(i + 1).padStart(2, '0')} is a half-width card alone in its row.` });
            halfRun = 0;
        } else halfRun++;
        if ((p.demoType === 'embed' || p.demoType === 'link') && !/^https?:\/\//.test(p.demoUrl || '')) {
            problems.push({ level: 'error', msg: `Work: "${p.shortTitle}" needs an http(s) demo URL.` });
        }
        if (p.demoType === 'space' && !parseSpaceId(p.demoSpace)) {
            problems.push({ level: 'error', msg: `Work: "${p.shortTitle}" needs its Hugging Face Space as owner/name.` });
        }
        if (p.demoType === 'model') {
            if (!parseModelId(p.demoModel)) problems.push({ level: 'error', msg: `Work: "${p.shortTitle}" needs its model as owner/name.` });
            const kind = (BROWSER_TASKS.find(t => t.value === p.demoTask) || {}).kind;
            if (kind !== 'text' && p.demoSample && !/^(https?:\/\/|\.?\/?[\w-]+\/)/.test(p.demoSample)) {
                problems.push({ level: 'warn', msg: `Work: "${p.shortTitle}" example input should be an image/audio URL or a path in docs/.` });
            }
        }
    });
    if (halfRun % 2 === 1) problems.push({ level: 'warn', msg: 'Work: the last half-width project is alone in its row.' });

    const hero = content.hero || {};
    if (!/^resources\/images\/[\w.-]+\.png$/.test(hero.portraitImage || '')) {
        problems.push({ level: 'error', msg: 'Hero: the portrait must be a PNG in docs/resources/images/ (upload a photo to replace it).' });
    }
    const boxes = hero.portraitBoxes || [];
    if (boxes.length !== 4) problems.push({ level: 'error', msg: 'Hero: the portrait needs exactly 4 detection boxes.' });
    boxes.forEach((b, i) => {
        const r = b.box;
        if (!Array.isArray(r) || r.length !== 4 || r.some(n => typeof n !== 'number' || n < 0 || n > 1000) || r[2] <= r[0] || r[3] <= r[1]) {
            problems.push({ level: 'error', msg: `Hero › Detection box #${i + 1} has an invalid position.` });
        }
        if (!(b.conf >= 0 && b.conf <= 1)) problems.push({ level: 'error', msg: `Hero › Detection box #${i + 1}: confidence must be between 0 and 1.` });
    });
    return problems;
}

function checkFields(obj, fields, where, problems) {
    for (const f of fields) {
        if (!f.key) continue;
        if (f.when && !f.when.is.includes(obj[f.when.key])) continue; // hidden: not used by the build
        if (f.required &&!String(obj[f.key] || '').trim()) {
            problems.push({ level: 'error', msg: `${where}: "${f.label}" is required.` });
        }
        if (f.type === 'color' && obj[f.key] && !(readRegistry().palettes[f.palette] || []).includes(obj[f.key])) {
            problems.push({ level: 'error', msg: `${where}: colour "${obj[f.key]}" has no ${f.palette} style in style.css.` });
        }
        if (f.type === 'select' && obj[f.key] && !f.options.some(o => o.value === obj[f.key])) {
            problems.push({ level: 'error', msg: `${where}: "${obj[f.key]}" is not a valid ${f.label.toLowerCase()}.` });
        }
        if (f.maxFrom && Array.isArray(obj[f.key]) && obj[f.key].length > readRegistry()[f.maxFrom]) {
            problems.push({ level: 'error', msg: `${where}: at most ${readRegistry()[f.maxFrom]} ${f.label.toLowerCase()} (the stylesheet animates that many).` });
        }
        if (f.type === 'list' && Array.isArray(obj[f.key])) {
            obj[f.key].forEach((item, i) => checkFields(item, f.fields, `${where} › ${f.label} #${i + 1}`, problems));
        }
    }
}

module.exports = { SECTIONS, BUILTIN_DEMOS, BROWSER_TASKS, withRegistry, normalise, validate };
