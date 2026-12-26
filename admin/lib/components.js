/* ========================================================================
   COMPONENT FACTORY
   Pure functions: content (JSON) -> HTML strings.
   Each exported region renderer produces the markup that lives between a
   pair of `@factory <region>` markers in docs/index.html. Output is
   un-indented; the build step indents it to match the marker.
   ======================================================================== */
'use strict';

const { esc, rich, url, icon, slug, countTokens, pad2, lines, nest, GAP } = require('./markup');
const { paletteColor, readRegistry } = require('./styles');
const { BUILTIN_DEMOS, BROWSER_TASKS } = require('./schema');
const { parseSpaceId, parseModelId, spaceHost } = require('./hf');

const accentRich = s => rich(s, { emClass: 'serif-italic accent-mint' });
const isExternal = href => /^https?:\/\//i.test(String(href || '').trim());
const extAttrs = href => (isExternal(href) ? ' target="_blank" rel="noopener"' : '');

/** JSON that is safe to place inside a <script> element. */
function scriptJson(value) {
    const enc = v => JSON.stringify(v).replace(/</g, '\\u003c');
    if (Array.isArray(value)) return '[\n' + value.map(v => '  ' + enc(v)).join(',\n') + '\n]';
    if (value && typeof value === 'object') {
        return '{\n' + Object.entries(value).map(([k, v]) => '  ' + enc(k) + ': ' + enc(v)).join(',\n') + '\n}';
    }
    return enc(value);
}

function eyebrow(num, label) {
    return `<div class="section-eyebrow mono"><span class="accent">// ${num}</span>&nbsp;&nbsp;${esc(label)}</div>`;
}

function sectionTitle(text, tag = 'h2') {
    return lines(`<${tag} class="section-title">`, nest(accentRich(text)), `</${tag}>`);
}

// =====================================================================
// SITE META  (inside <head>)
// =====================================================================
function meta(site) {
    const title = esc(site.title);
    const desc = esc(site.description);
    const share = esc(site.shareDescription || site.description);
    const siteUrl = url(site.url);
    const img = url(site.ogImage);
    return lines(
        `<title>${title}</title>`,
        `<meta name="description" content="${desc}">`,
        `<meta name="author" content="${esc(site.author)}">`,
        `<meta name="theme-color" content="#f5f4f0">`,
        `<link rel="canonical" href="${siteUrl}">`,
        GAP,
        '<!-- Open Graph -->',
        `<meta property="og:type" content="website">`,
        `<meta property="og:url" content="${siteUrl}">`,
        `<meta property="og:title" content="${title}">`,
        `<meta property="og:description" content="${share}">`,
        `<meta property="og:site_name" content="${esc(site.author)}">`,
        `<meta property="og:image" content="${img}">`,
        `<meta property="og:image:width" content="1200">`,
        `<meta property="og:image:height" content="630">`,
        GAP,
        '<!-- Twitter -->',
        `<meta name="twitter:card" content="summary_large_image">`,
        `<meta name="twitter:site" content="${esc(site.twitterHandle)}">`,
        `<meta name="twitter:title" content="${title}">`,
        `<meta name="twitter:description" content="${share}">`,
        `<meta name="twitter:image" content="${img}">`
    );
}

// =====================================================================
// HERO
// =====================================================================
function heroIntro(hero) {
    return lines(
        '<p class="visually-hidden">',
        nest(esc(hero.bio)),
        '</p>',
        GAP,
        '<div class="hero-tag-top mono" aria-hidden="true">',
        `    <span><i class="fa-solid fa-circle status-dot"></i>&nbsp;${esc(hero.location)}</span>`,
        hero.status ? '    <span class="dim">·</span>' : '',
        hero.status ? `    <span class="dim">${esc(hero.status)}</span>` : '',
        '</div>'
    );
}

// Label classes are bound to cluster indices / colours in style.css + app.js.
const CLUSTER_CLASSES = ['sl-cv', 'sl-py', 'sl-nlp', 'sl-audio', 'sl-mlops'];

function heroLabels(hero) {
    const labels = hero.clusterLabels || [];
    return lines(CLUSTER_CLASSES.map((cls, i) =>
        `<div class="skill-label ${cls}" data-cluster="${i}"><span class="sl-dot"></span>${esc((labels[i] || {}).text || '')}</div>`
    ));
}

function socialPill(s) {
    return `<a href="${url(s.url)}"${extAttrs(s.url)} class="social-pill" aria-label="${esc(s.label)}"><i class="${icon(s.icon)}"></i></a>`;
}

function heroIdentity(hero) {
    return lines(
        '<div class="hero-identity">',
        `    <h1 class="hero-name-big">${esc(hero.name)}</h1>`,
        '    <p class="hero-sub">',
        `        ${esc(hero.role)}${hero.tagline ? ' ·' : ''}`,
        hero.tagline ? `        <span class="serif-italic accent-mint">${esc(hero.tagline)}</span>` : '',
        '    </p>',
        GAP,
        '    <div class="hero-actions">',
        '        <button class="cta-primary" data-target="portfolio">',
        `            <span>${esc(hero.ctaLabel || 'Explore Work')}</span>`,
        '            <i class="fa-solid fa-arrow-right"></i>',
        '        </button>',
        hero.resumeUrl ? lines(
            `        <a href="${url(hero.resumeUrl)}"${extAttrs(hero.resumeUrl)} class="cta-ghost">`,
            '            <i class="fa-solid fa-file-arrow-down"></i>',
            `            <span>${esc(hero.resumeLabel || 'Resume')}</span>`,
            '        </a>'
        ) : '',
        '        <div class="hero-socials">',
        nest(lines((hero.socials || []).map(socialPill)), 3),
        '        </div>',
        '    </div>',
        '</div>'
    );
}

// =====================================================================
// ABOUT
// =====================================================================
const ABOUT_VIZ = {
    bbox: lines(
        '<svg viewBox="0 0 200 40" class="mini-bbox">',
        '    <rect x="10" y="6" width="180" height="28" fill="none" stroke="currentColor" stroke-width="1" opacity="0.2" stroke-dasharray="3,3"/>',
        '    <rect x="30" y="10" width="40" height="20" class="bbox-box bbox-1"/>',
        '    <rect x="85" y="12" width="35" height="18" class="bbox-box bbox-2"/>',
        '    <rect x="135" y="9" width="45" height="22" class="bbox-box bbox-3"/>',
        '</svg>'
    ),
    wave: lines(
        '<svg viewBox="0 0 200 40" class="mini-wave">',
        '    <polyline points="" class="wave-poly"/>',
        '</svg>'
    ),
    tokens: lines(
        '<div class="mini-tokens">',
        '    <span>def</span><span class="tk-fn">predict</span><span>(</span><span class="tk-arg">x</span><span>):</span><span class="tk-cursor"></span>',
        '</div>'
    )
};

function aboutCard(card) {
    const viz = ABOUT_VIZ[card.viz];
    return lines(
        `<div class="about-card ac-${paletteColor('about', card.color)} reveal-on-scroll">`,
        `    <div class="ac-icon"><i class="${icon(card.icon)}"></i></div>`,
        `    <h3>${esc(card.title)}</h3>`,
        `    <p>${esc(card.text)}</p>`,
        viz ? lines('    <div class="ac-viz">', nest(viz, 2), '    </div>') : '',
        '</div>'
    );
}

function about(a) {
    return lines(
        '<div class="about-manifesto reveal-on-scroll">',
        `    ${eyebrow('01', a.eyebrow)}`,
        '    <h2 class="manifesto-headline">',
        nest(rich(a.headline, { emClass: 'serif-italic accent-mint', breaks: true }), 2),
        '    </h2>',
        '    <p class="manifesto-body">',
        nest(esc(a.body), 2),
        '    </p>',
        '</div>',
        GAP,
        '<div class="about-domains">',
        nest((a.cards || []).map(aboutCard).join('\n\n')),
        '</div>'
    );
}

// =====================================================================
// EXPERIENCE
// =====================================================================
function experienceNode(item, i) {
    const c = paletteColor('experience', item.color);
    const side = i % 2 === 0 ? 'right' : 'left';
    const tenure = item.end ? `${esc(item.start)} — ${esc(item.end)}` : esc(item.start);
    const tags = item.tags || [];
    const badge = item.badge
        ? `        <div class="etl-badge${item.badgeTone === 'amber' ? ' etl-badge-origin' : ''} mono">${esc(item.badge)}</div>`
        : '';
    return lines(
        `<!-- ${pad2(i + 1)} — ${side.toUpperCase()} — ${esc(item.company)} · ${esc(item.role)} -->`,
        `<article class="etl-node etl-${side} reveal-on-scroll">`,
        item.active
            ? '    <div class="etl-dot etl-dot-active"><span class="etl-pulse"></span></div>'
            : '    <div class="etl-dot"></div>',
        `    <div class="etl-card etl-${c}" tabindex="0" aria-label="${esc(item.company)} — ${esc(item.role)}. Hover or press Enter for details">`,
        '        <div class="etl-inner">',
        GAP,
        '            <div class="etl-front">',
        '                <div class="etl-front-logo">',
        `                    <div class="etl-icon-wrap etl-iw-${c}"><i class="${icon(item.icon, 'fa-solid fa-building')}"></i></div>`,
        nest(badge, 3),
        '                </div>',
        '                <div class="etl-front-body">',
        `                    <div class="etl-tenure mono">${tenure}</div>`,
        `                    <h3 class="etl-company">${esc(item.company)}</h3>`,
        `                    <div class="etl-role">${esc(item.role)}</div>`,
        '                </div>',
        '                <div class="etl-front-tags">',
        nest(lines(tags.map(t => `<span class="etl-tag">${esc(t)}</span>`)), 5),
        '                </div>',
        '                <div class="etl-flip-hint mono"><i class="fa-solid fa-rotate"></i>&nbsp;hover for details</div>',
        '            </div>',
        GAP,
        `            <div class="etl-back etl-back-${c}">`,
        '                <p class="etl-back-headline">',
        `                    ${rich(item.headline)}`,
        '                </p>',
        '                <ul class="etl-back-bullets">',
        nest(lines((item.bullets || []).filter(b => String(b).trim()).map(b => `<li>${esc(b)}</li>`)), 5),
        '                </ul>',
        '                <div class="etl-back-tags">',
        nest(lines(tags.map(t => `<span class="etl-tag etl-tag-back">${esc(t)}</span>`)), 5),
        '                </div>',
        '            </div>',
        GAP,
        '        </div>',
        '    </div>',
        '</article>'
    );
}

function experience(e) {
    return lines(
        '<div class="section-header reveal-on-scroll">',
        `    ${eyebrow('02', e.eyebrow)}`,
        nest(sectionTitle(e.title)),
        e.lede ? `    <p class="section-lede">${esc(e.lede)}</p>` : '',
        '</div>',
        GAP,
        '<div class="exp-timeline">',
        '    <div class="etl-line"></div>',
        GAP,
        nest((e.items || []).map(experienceNode).join('\n\n')),
        GAP,
        '</div>'
    );
}

// =====================================================================
// PORTFOLIO
// =====================================================================

/** Tiny Python-flavoured highlighter for the code visual. Input is raw text. */
const KEYWORDS = ['def', 'return', 'import', 'from', 'class', 'for', 'in', 'if', 'elif', 'else',
    'while', 'with', 'as', 'lambda', 'yield', 'async', 'await', 'try', 'except', 'not', 'and', 'or',
    'None', 'True', 'False', 'const', 'let', 'function'];

function highlight(code) {
    return String(code || '').split('\n').map(line => {
        const hash = line.indexOf('#');
        const body = hash >= 0 ? line.slice(0, hash) : line;
        const comment = hash >= 0 ? line.slice(hash) : '';
        let out = esc(body)
            .replace(/\b([A-Za-z_][A-Za-z0-9_]*)(?=\()/g, (m, name) =>
                KEYWORDS.includes(name) ? m : `<span class="fn">${name}</span>`)
            .replace(new RegExp(`\\b(${KEYWORDS.join('|')})\\b(?![^<]*>)`, 'g'), '<span class="kw">$1</span>');
        if (comment) out += `<span class="cm">${esc(comment)}</span>`;
        return out;
    }).join('\n');
}

const VISUAL_PRESETS = {
    crowd: lines(
        '<div class="ambient ambient-crowd">',
        '    <canvas class="ambient-crowd-canvas"></canvas>',
        '</div>'
    ),
    diar: lines(
        '<div class="ambient ambient-diar">',
        '    <canvas class="ambient-diar-canvas"></canvas>',
        '</div>'
    ),
    plate: lines(
        '<div class="ambient ambient-plate">',
        '    <svg viewBox="0 0 320 160" class="ambient-plate-svg">',
        '        <rect x="40" y="60" width="240" height="60" rx="10" class="car-body"/>',
        '        <rect x="70" y="40" width="180" height="40" rx="10" class="car-top"/>',
        '        <circle cx="90"  cy="125" r="14" class="car-wheel"/>',
        '        <circle cx="230" cy="125" r="14" class="car-wheel"/>',
        '        <rect x="140" y="92" width="60" height="20" class="plate-rect"/>',
        '        <text x="170" y="106" text-anchor="middle" class="plate-text">KA·03·MJ</text>',
        '        <rect x="135" y="87" width="70" height="30" class="plate-bbox"/>',
        '        <line x1="0" y1="0" x2="0" y2="160" class="scan-line ambient-scan"/>',
        '    </svg>',
        '</div>'
    ),
    vad: lines(
        '<div class="ambient ambient-vad">',
        '    <canvas class="ambient-vad-canvas"></canvas>',
        '</div>'
    ),
    codegen: null, // rendered through the code visual below
    mlops: null    // rendered through the icon visual below
};
const PRESET_CODE = '# tiny llm autocomplete\ndef predict(prompt, model):\n    tokens = tokenize(prompt)\n    return model.generate(tokens)';
const PRESET_ICONS = ['fa-solid fa-database', 'fa-solid fa-gears', 'fa-solid fa-flask', 'fa-brands fa-docker', 'fa-solid fa-rocket'];

function codeVisual(code) {
    // <pre> content must not be indented — the indenter leaves it alone.
    return lines(
        '<div class="ambient ambient-codegen">',
        `    <pre class="ambient-code mono"><code>${highlight(code)}</code><span class="caret"></span></pre>`,
        '</div>'
    );
}

function iconsVisual(icons) {
    // Only as many steps as style.css gives an animation delay (.ambient-step.a0…aN).
    const list = (icons || []).filter(Boolean).slice(0, readRegistry().pipelineSteps);
    const steps = list.map((ic, i) => `<div class="ambient-step a${i}"><i class="${icon(ic)}"></i></div>`);
    return lines(
        '<div class="ambient ambient-mlops">',
        '    <div class="ambient-mlops-flow">',
        nest(steps.join('\n<div class="ambient-edge"></div>\n'), 2),
        '    </div>',
        '</div>'
    );
}

function projectVisual(p) {
    switch (p.visualType) {
        case 'code': return codeVisual(p.code);
        case 'icons': return iconsVisual(p.icons);
        case 'preset':
        default:
            if (p.visualPreset === 'codegen') return codeVisual(PRESET_CODE);
            if (p.visualPreset === 'mlops') return iconsVisual(PRESET_ICONS);
            return VISUAL_PRESETS[p.visualPreset] || VISUAL_PRESETS.crowd;
    }
}

const fallbackKey = p => (BUILTIN_DEMOS.some(d => d.value === p.demoFallback) ? p.demoFallback : '');
const kindOf = task => (BROWSER_TASKS.find(t => t.value === task) || {}).kind;

function demoButton(p, num) {
    const label = esc(p.demoLabel || 'See live demo');
    const dataMeta = `data-demo-num="${num}" data-demo-title="${esc(p.shortTitle)}"`;
    const inner = lines(
        '    <span class="pill-dot"></span>',
        `    ${label}`
    );
    switch (p.demoType) {
        case 'builtin':
            return lines(`<button class="demo-pill" data-open-demo="${esc(slug(p.demoKey))}" ${dataMeta}>`, inner, '    <i class="fa-solid fa-arrow-right"></i>', '</button>');
        case 'embed':
            return lines(`<button class="demo-pill" data-demo-url="${url(p.demoUrl)}" ${dataMeta}>`, inner, '    <i class="fa-solid fa-arrow-right"></i>', '</button>');
        case 'space': {
            // Live Hugging Face Space: app.js loads live-demos.js, which embeds it
            // (with a "waking up" state and the fallback if it's down).
            const id = parseSpaceId(p.demoSpace);
            if (!id) return '';
            const attrs = `data-demo-space="${esc(id)}" data-demo-host="${url(spaceHost(id))}" data-demo-fallback="${esc(fallbackKey(p))}"`;
            return lines(`<button class="demo-pill" ${attrs} ${dataMeta}>`, inner, '    <i class="fa-solid fa-arrow-right"></i>', '</button>');
        }
        case 'model': {
            // Model that runs in the visitor's browser (Transformers.js).
            const id = parseModelId(p.demoModel);
            if (!id) return '';
            const sample = p.demoSample ? ` data-demo-sample="${kindOf(p.demoTask) === 'text' ? esc(p.demoSample) : url(p.demoSample)}"` : '';
            const attrs = `data-demo-model="${esc(id)}" data-demo-task="${esc(p.demoTask)}" data-demo-dtype="${esc(p.demoDtype || 'q8')}"${sample} data-demo-fallback="${esc(fallbackKey(p))}"`;
            return lines(`<button class="demo-pill" ${attrs} ${dataMeta}>`, inner, '    <i class="fa-solid fa-arrow-right"></i>', '</button>');
        }
        case 'link':
            // Same <button class="demo-pill"> as every other card; app.js opens the URL.
            return lines(`<button class="demo-pill" data-demo-link="${url(p.demoUrl)}" ${dataMeta}>`, inner, '    <i class="fa-solid fa-arrow-right"></i>', '</button>');
        default:
            return '';
    }
}

function projectCard(p, i) {
    const num = 'P.' + pad2(i + 1);
    const full = p.size === 'full';
    const visual = projectVisual(p);
    const tags = p.tags || [];
    return lines(
        `<!-- ${num} — ${esc(p.shortTitle)}${full ? ' (full width)' : ''} -->`,
        `<article class="pastel-card pc-${paletteColor('project', p.color)}${full ? ' pc-full' : ''} reveal-on-scroll">`,
        '    <div class="pc-text">',
        '        <div class="pc-meta mono">',
        `            <span class="pc-num">${num}</span>`,
        '            <span class="pc-dot">·</span>',
        `            <span>${esc(p.domain)}</span>`,
        '        </div>',
        '        <h3 class="pc-headline">',
        `            ${rich(p.headline)}`,
        '        </h3>',
        p.body ? `        <p class="pc-body">${esc(p.body)}</p>` : '',
        '        <div class="pc-actions">',
        nest(demoButton(p, num), 3),
        tags.length ? lines(
            '            <div class="pc-tags">',
            nest(lines(tags.map(t => `<span class="pc-tag">${esc(t)}</span>`)), 4),
            '            </div>'
        ) : '',
        '        </div>',
        '    </div>',
        lines('    <div class="pc-visual">', nest(visual, 2), '    </div>'),
        '</article>'
    );
}

function portfolio(pf) {
    const projects = pf.projects || [];
    return lines(
        '<div class="section-header reveal-on-scroll">',
        `    ${eyebrow('03', pf.eyebrow)}`,
        nest(sectionTitle(countTokens(pf.title, projects.length))),
        pf.lede ? `    <p class="section-lede">${esc(countTokens(pf.lede, projects.length))}</p>` : '',
        '</div>',
        GAP,
        '<div class="pastel-grid">',
        GAP,
        nest(projects.map(projectCard).join('\n\n')),
        GAP,
        '</div>'
    );
}

// =====================================================================
// SKILLS
// =====================================================================
function skills(s) {
    const { pillClass } = readRegistry();
    const chips = row => lines(
        (row.core || []).map(c => `<span class="mc-chip core">${esc(c)}</span>`),
        (row.other || []).map(c => `<span class="mc-chip">${esc(c)}</span>`)
    );
    return lines(
        '<div class="section-header reveal-on-scroll">',
        `    ${eyebrow('04', s.eyebrow)}`,
        `    <h2 class="section-title">${accentRich(s.title)}</h2>`,
        '</div>',
        GAP,
        '<div class="model-card reveal-on-scroll">',
        '    <div class="mc-bar">',
        '        <span class="mc-dots"><i></i><i></i><i></i></span>',
        `        <span class="mc-file mono">${esc(s.file)}</span>`,
        `        <span class="mc-tag mono">${esc(s.version)}</span>`,
        '    </div>',
        GAP,
        '    <div class="mc-body">',
        '        <div class="mc-row">',
        '            <span class="mc-key mono">domains</span>',
        '            <span class="mc-val">',
        nest(lines((s.domains || []).map(d => `<span class="mc-pill ${pillClass[paletteColor('pill', d.color)]}"><span class="mcp-dot"></span>${esc(d.label)}</span>`)), 4),
        '            </span>',
        '        </div>',
        GAP,
        '        <div class="mc-divider"></div>',
        GAP,
        nest((s.rows || []).map(row => lines(
            '<div class="mc-row">',
            `    <span class="mc-key mono">${esc(row.key)}</span>`,
            '    <span class="mc-val mc-chips">',
            nest(chips(row), 2),
            '    </span>',
            '</div>'
        )).join('\n\n'), 2),
        GAP,
        '        <div class="mc-divider"></div>',
        GAP,
        '        <div class="mc-row mc-foot">',
        '            <span class="mc-key mono">status</span>',
        '            <span class="mc-val">',
        `                <span class="mc-status"><span class="mc-status-dot"></span>${esc(s.status)}</span>`,
        '            </span>',
        '        </div>',
        '    </div>',
        '</div>'
    );
}

// =====================================================================
// CONTACT
// =====================================================================
function channel(ch) {
    return lines(
        `<a href="${url(ch.url)}"${extAttrs(ch.url)} class="channel reveal-on-scroll">`,
        `    <div class="ch-icon ch-${paletteColor('channel', ch.color)}"><i class="${icon(ch.icon)}"></i></div>`,
        '    <div class="ch-text">',
        `        <div class="ch-label mono dim">${esc(ch.label)}</div>`,
        `        <div class="ch-val">${esc(ch.value)}</div>`,
        '    </div>',
        '    <i class="fa-solid fa-arrow-up-right-from-square ch-arrow"></i>',
        '</a>'
    );
}

function contact(c) {
    const terminal = {
        whoami: c.whoami,
        pairs: (c.pairs || []).map(p => [p.key, p.value]),
        echo: c.echo
    };
    return lines(
        '<div class="section-header reveal-on-scroll">',
        `    ${eyebrow('05', c.eyebrow)}`,
        nest(sectionTitle(c.title)),
        '</div>',
        GAP,
        '<div class="contact-grid">',
        '    <div class="terminal reveal-on-scroll" id="contact-terminal">',
        '        <div class="terminal-bar">',
        '            <span class="td td-r"></span>',
        '            <span class="td td-y"></span>',
        '            <span class="td td-g"></span>',
        `            <span class="terminal-title mono">${esc(c.terminalTitle)}</span>`,
        '        </div>',
        '        <div class="terminal-body mono" id="terminal-body">',
        '            <!-- typed by JS from #terminal-data -->',
        '        </div>',
        '    </div>',
        GAP,
        '    <div class="contact-channels">',
        nest(lines((c.channels || []).map(channel)), 2),
        '    </div>',
        '</div>',
        '<script type="application/json" id="terminal-data">',
        scriptJson(terminal),
        '</script>'
    );
}

// =====================================================================
// TICKER + FOOTER
// =====================================================================
function ticker(t) {
    return lines(
        '<script type="application/json" id="ticker-data">',
        scriptJson((t.items || []).map(it => ({ tag: it.tag, msg: it.msg }))),
        '</script>'
    );
}

function footer(f) {
    return lines(
        '<svg viewBox="0 0 600 200" class="footer-nn" id="footer-nn" aria-hidden="true">',
        '    <!-- Neural-network graphic — drawn by JS for dynamic look -->',
        '</svg>',
        GAP,
        '<div class="footer-quote">',
        `    <span class="quote-prefix mono dim">${esc(f.signoff)}</span>`,
        `    <div class="quote-text">${rich(f.quote)}</div>`,
        '</div>',
        GAP,
        '<div class="footer-bottom">',
        '    <div class="footer-left">',
        `        <span class="mono dim">${esc(f.copyright)}</span>`,
        '    </div>',
        '    <div class="footer-right mono dim">',
        `        <span>made with <i class="fa-solid fa-heart heart"></i> in ${esc(f.madeIn)}</span>`,
        '    </div>',
        '</div>'
    );
}

// =====================================================================
// REGION TABLE — region name -> (content) => html
// `section` is the content key the region reads from (used by the UI to
// know which regions a form edit affects).
// =====================================================================
const REGIONS = {
    'meta':          { section: 'site',       render: c => meta(c.site) },
    'ticker-data':   { section: 'ticker',     render: c => ticker(c.ticker) },
    'hero-intro':    { section: 'hero',       render: c => heroIntro(c.hero) },
    'hero-labels':   { section: 'hero',       render: c => heroLabels(c.hero) },
    'hero-identity': { section: 'hero',       render: c => heroIdentity(c.hero) },
    'about':         { section: 'about',      render: c => about(c.about) },
    'experience':    { section: 'experience', render: c => experience(c.experience) },
    'portfolio':     { section: 'portfolio',  render: c => portfolio(c.portfolio) },
    'skills':        { section: 'skills',     render: c => skills(c.skills) },
    'contact':       { section: 'contact',    render: c => contact(c.contact) },
    'footer':        { section: 'footer',     render: c => footer(c.footer) }
};

module.exports = { REGIONS, highlight, PRESET_CODE, PRESET_ICONS };
