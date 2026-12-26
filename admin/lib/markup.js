/* ========================================================================
   Markup helpers shared by every component renderer.
   ======================================================================== */
'use strict';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape text for HTML text nodes and attribute values. */
function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => ESC[c]);
}

/**
 * Inline "rich" text: everything is escaped, then
 *   *text*  -> <span class="{emClass}">text</span>
 *   \*      -> a literal asterisk
 *   newline -> <br> (only when opts.breaks is true)
 */
function rich(value, opts = {}) {
    const emClass = opts.emClass || 'serif-italic';
    const PLACEHOLDER = '\u0000';
    let s = String(value == null ? '' : value).replace(/\\\*/g, PLACEHOLDER);
    s = esc(s);
    s = s.replace(/\*([^*]+)\*/g, (_, inner) => `<span class="${emClass}">${inner}</span>`);
    s = s.replace(new RegExp(PLACEHOLDER, 'g'), '*');
    if (opts.breaks) s = s.replace(/\r?\n/g, '<br>\n');
    else s = s.replace(/\r?\n/g, ' ');
    return s;
}

/** Attribute-safe URL: blocks script URLs, escapes the rest. */
function url(value) {
    const raw = String(value == null ? '' : value).trim();
    if (/^\s*(javascript|vbscript|data:text\/html)/i.test(raw)) return '#';
    return esc(raw);
}

/** Only allow a known set of values; fall back to the first one. */
function oneOf(value, allowed) {
    return allowed.includes(value) ? value : allowed[0];
}

/** Font Awesome classes only: letters, digits, dashes, spaces. */
function icon(value, fallback = 'fa-solid fa-circle') {
    const v = String(value || '').trim();
    return /^[a-z0-9\- ]+$/i.test(v) && v ? v : fallback;
}

/** Turn arbitrary text into a safe slug for ids / data keys. */
function slug(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'item';
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight',
    'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
    'seventeen', 'eighteen', 'nineteen', 'twenty'];

/** Replace {count} / {Count} / {n} tokens with a number (as a word where possible). */
function countTokens(text, n) {
    const word = NUMBER_WORDS[n] || String(n);
    return String(text == null ? '' : text)
        .replace(/\{count\}/g, word)
        .replace(/\{Count\}/g, word.charAt(0).toUpperCase() + word.slice(1))
        .replace(/\{n\}/g, String(n));
}

const pad2 = n => String(n).padStart(2, '0');

/**
 * Indent a block of HTML by `indent`, leaving the inside of <pre> blocks
 * untouched (indenting there would change what is rendered).
 */
function indentBlock(html, indent) {
    let inPre = false;
    return html.split('\n').map(line => {
        const out = (inPre || line.trim() === '') ? line : indent + line;
        const opens = (line.match(/<pre[\s>]/g) || []).length;
        const closes = (line.match(/<\/pre>/g) || []).length;
        if (opens > closes) inPre = true;
        else if (closes > opens) inPre = false;
        return out;
    }).join('\n');
}

/** Marker for an intentional blank line inside lines(...). */
const GAP = '\u0000gap\u0000';

/**
 * Join lines/blocks with newlines. Empty/false entries are dropped (so
 * `cond ? html : ''` disappears cleanly); use GAP for a deliberate blank line.
 * Nested arrays are flattened.
 */
function lines(...parts) {
    return parts.flat(Infinity)
        .filter(p => p !== null && p !== undefined && p !== false && p !== '')
        .join('\n')
        .split(GAP).join('');
}

/** Indent every line of a block by `n` levels of four spaces (pre-aware). */
function nest(block, n = 1) {
    return indentBlock(block, '    '.repeat(n));
}

module.exports = { esc, rich, url, oneOf, icon, slug, countTokens, pad2, indentBlock, lines, nest, GAP };
