/* ========================================================================
   STYLE REGISTRY + STYLE GUARD
   ------------------------------------------------------------------------
   The builder never adds or changes CSS. Everything it may use is read from
   the site's own stylesheet, docs/style/style.css:

   - which colour variants each component type supports (e.g. experience
     cards need .etl-<c>, .etl-iw-<c> and .etl-back-<c> to all exist),
   - how many icon-pipeline steps have animation delays (.ambient-step.aN),
   - the full set of class names, used by the guard below to reject any
     generated markup that relies on a class the stylesheet doesn't define.

   If you add a new variant to style.css yourself, it shows up in the admin
   automatically; the builder will not invent one.
   ======================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');

const STYLESHEET = path.resolve(__dirname, '..', '..', 'docs', 'style', 'style.css');

const CANDIDATE_COLORS = ['mint', 'coral', 'violet', 'amber', 'azure', 'teal'];

// Every colour-able component type and the classes one colour needs.
const COMPONENT_COLOR_CLASSES = {
    experience: c => [`etl-${c}`, `etl-iw-${c}`, `etl-back-${c}`],
    about:      c => [`ac-${c}`],
    project:    c => [`pc-${c}`],
    channel:    c => [`ch-${c}`]
};

// Model-card pills use semantic class names in style.css; map them to colours.
const PILL_CLASS = { mint: 'mcp-cv', amber: 'mcp-audio', coral: 'mcp-nlp', azure: 'mcp-mlops' };

// Classes the original hand-written markup already uses as JS / layout hooks
// without a rule of their own in style.css. Generated markup may reuse them.
const ORIGINAL_HOOK_CLASSES = new Set([
    'ambient-crowd', 'ambient-diar', 'ambient-plate', 'ambient-codegen', 'ambient-vad', 'ambient-mlops',
    'bbox-1', 'footer-left', 'footer-right'
]);

let cache = { mtime: 0, registry: null };

function readRegistry() {
    const stat = fs.statSync(STYLESHEET);
    if (cache.registry && cache.mtime === stat.mtimeMs) return cache.registry;

    const css = fs.readFileSync(STYLESHEET, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const defined = new Set([...css.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map(m => m[1]));

    const palettes = {};
    for (const [type, needs] of Object.entries(COMPONENT_COLOR_CLASSES)) {
        palettes[type] = CANDIDATE_COLORS.filter(c => needs(c).every(cls => defined.has(cls)));
    }
    palettes.pill = CANDIDATE_COLORS.filter(c => PILL_CLASS[c] && defined.has(PILL_CLASS[c]));

    let pipelineSteps = 0;
    while (new RegExp(`\\.ambient-step\\.a${pipelineSteps}\\b`).test(css)) pipelineSteps++;

    const registry = { defined, palettes, pillClass: PILL_CLASS, pipelineSteps };
    cache = { mtime: stat.mtimeMs, registry };
    return registry;
}

/** Pick `value` if the component type supports it, else its first colour. */
function paletteColor(type, value) {
    const allowed = readRegistry().palettes[type] || [];
    return allowed.includes(value) ? value : allowed[0];
}

/**
 * Style guard: list every problem that would make generated markup depend on
 * styling the site doesn't already have. Returns [] when the markup is clean.
 */
function checkMarkup(region, html) {
    const { defined } = readRegistry();
    const problems = [];
    const unknown = new Set();
    for (const m of html.matchAll(/\bclass="([^"]*)"/g)) {
        for (const cls of m[1].split(/\s+/).filter(Boolean)) {
            if (cls.startsWith('fa-')) continue;            // Font Awesome icons
            if (defined.has(cls) || ORIGINAL_HOOK_CLASSES.has(cls)) continue;
            unknown.add(cls);
        }
    }
    if (unknown.size) problems.push(`${region}: uses classes not defined in style.css: ${[...unknown].join(', ')}`);
    if (/\sstyle="/i.test(html)) problems.push(`${region}: contains an inline style attribute`);
    if (/<style[\s>]/i.test(html) || /<link\b[^>]*\brel=["']?stylesheet/i.test(html)) {
        problems.push(`${region}: contains a <style> element or a stylesheet <link>`);
    }
    return problems;
}

module.exports = { readRegistry, paletteColor, checkMarkup, STYLESHEET };
