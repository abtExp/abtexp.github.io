/* ========================================================================
   CONTENT DIFF — human-readable list of what changed between two versions
   of content.json (e.g. the last commit vs. the current draft).
   Used by the Review screen to list changes and locate them on the page.
   ======================================================================== */
'use strict';

const { SECTIONS, normalise } = require('./schema');

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function fmt(value, field) {
    if (Array.isArray(value)) return value.filter(v => String(v).trim()).join(field && field.type === 'lines' ? ' / ' : ', ');
    if (typeof value === 'boolean') return value ? 'on' : 'off';
    return String(value == null ? '' : value);
}

function summary(tpl, item) {
    const s = String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (item && item[k] != null ? String(item[k]) : '')).trim();
    return s.replace(/^[·:\s\[\]]+|[·:\s]+$/g, '') || 'item';
}

/** Fields that actually affect the output for this item (skips hidden `when` fields). */
function liveFields(fields, obj) {
    return fields.filter(f => f.key && f.type !== 'heading' && !(f.when && !f.when.is.includes(obj[f.when.key])));
}

function fieldChanges(fields, before, after) {
    const out = [];
    const keys = new Map();
    for (const f of liveFields(fields, before).concat(liveFields(fields, after))) keys.set(f.key, f);
    for (const f of keys.values()) {
        if (f.type === 'list') continue;
        if (!same(before[f.key], after[f.key])) {
            out.push({ field: f.label, before: fmt(before[f.key], f), after: fmt(after[f.key], f) });
        }
    }
    return out;
}

/** Share of fields two items have in common: used to pair edited items. */
function similarity(fields, a, b) {
    const keys = fields.filter(f => f.key && f.type !== 'heading').map(f => f.key);
    if (!keys.length) return 0;
    return keys.filter(k => same(a[k], b[k])).length / keys.length;
}

/**
 * Pair old and new list items: identical items first, then items with the
 * same summary (title), then the most similar remaining ones.
 */
function pairItems(f, oldList, newList) {
    const pairs = [];
    const freeOld = new Set(oldList.map((_, i) => i));
    const freeNew = new Set(newList.map((_, i) => i));
    const take = (i, j) => { pairs.push([i, j]); freeOld.delete(i); freeNew.delete(j); };

    for (const j of [...freeNew]) {
        const i = [...freeOld].find(i => same(oldList[i], newList[j]));
        if (i !== undefined) take(i, j);
    }
    for (const j of [...freeNew]) {
        const i = [...freeOld].find(i => summary(f.summary, oldList[i]) === summary(f.summary, newList[j]));
        if (i !== undefined) take(i, j);
    }
    const candidates = [];
    for (const i of freeOld) for (const j of freeNew) {
        const s = similarity(f.fields, oldList[i], newList[j]);
        if (s >= 0.5) candidates.push([s, i, j]);
    }
    candidates.sort((a, b) => b[0] - a[0]);
    for (const [, i, j] of candidates) if (freeOld.has(i) && freeNew.has(j)) take(i, j);

    return { pairs, removed: [...freeOld], added: [...freeNew] };
}

function listChanges(section, f, oldList, newList) {
    const out = [];
    const base = { section: section.key, sectionLabel: section.label, list: f.key };
    const noun = f.addLabel ? f.addLabel.replace(/^Add /i, '') : f.label.replace(/s$/, '').toLowerCase();

    if (f.fixed) {
        newList.forEach((item, i) => {
            const details = fieldChanges(f.fields, oldList[i] || {}, item);
            if (details.length) out.push({ ...base, kind: 'edited', title: `Edited ${f.itemLabel || noun} “${summary(f.summary, item)}”`, details, oldIndex: i, newIndex: i });
        });
        return out;
    }

    const { pairs, removed, added } = pairItems(f, oldList, newList);
    added.sort((a, b) => a - b).forEach(j => out.push({
        ...base, kind: 'added', title: `Added ${noun} “${summary(f.summary, newList[j])}”`, newIndex: j,
        details: liveFields(f.fields, newList[j]).filter(x => x.type !== 'list' && fmt(newList[j][x.key], x)).map(x => ({ field: x.label, after: fmt(newList[j][x.key], x) }))
    }));
    removed.sort((a, b) => a - b).forEach(i => out.push({
        ...base, kind: 'removed', title: `Removed ${noun} “${summary(f.summary, oldList[i])}”`, oldIndex: i, details: []
    }));
    pairs.sort((a, b) => a[1] - b[1]).forEach(([i, j]) => {
        const details = fieldChanges(f.fields, oldList[i], newList[j]);
        if (details.length) out.push({ ...base, kind: 'edited', title: `Edited ${noun} “${summary(f.summary, newList[j])}”`, details, oldIndex: i, newIndex: j });
    });
    // Order changed? Compare the relative order of items present in both versions.
    const kept = pairs.slice().sort((a, b) => a[0] - b[0]).map(p => p[1]);
    if (kept.some((v, k) => k && v < kept[k - 1])) {
        out.push({ ...base, kind: 'reordered', title: `Reordered ${f.label.toLowerCase()}`, details: [] });
    }
    return out;
}

/** All changes from `before` to `after` (both raw content objects). */
function diffContent(beforeRaw, afterRaw) {
    const before = normalise(beforeRaw || {});
    const after = normalise(afterRaw || {});
    const changes = [];
    for (const section of SECTIONS) {
        const b = before[section.key] || {}, a = after[section.key] || {};
        const portraitField = section.fields.find(x => x.type === 'portrait');
        if (portraitField && !same(b[portraitField.key], a[portraitField.key])) {
            changes.push({
                section: section.key, sectionLabel: section.label, kind: 'edited', target: '#portrait-stage',
                title: 'New portrait photo (all animation effects regenerated)',
                details: [{ field: portraitField.label, before: fmt(b[portraitField.key]), after: fmt(a[portraitField.key]) }]
            });
        }
        const scalar = fieldChanges(section.fields.filter(x => x.type !== 'portrait'), b, a);
        if (scalar.length) {
            changes.push({ section: section.key, sectionLabel: section.label, kind: 'edited', title: `Edited ${section.label} text`, details: scalar });
        }
        for (const f of section.fields.filter(x => x.type === 'list')) {
            changes.push(...listChanges(section, f, b[f.key] || [], a[f.key] || []));
        }
    }
    return changes;
}

/** A short commit message describing the changes. */
function commitMessage(changes) {
    if (!changes.length) return 'content: update portfolio';
    const added = changes.filter(c => c.kind === 'added').map(c => c.title.replace(/^Added /, '').replace(/[“”]/g, '"'));
    if (changes.length === 1) return 'content: ' + changes[0].title.charAt(0).toLowerCase() + changes[0].title.slice(1).replace(/[“”]/g, '"');
    if (added.length && added.length === changes.length) return 'content: add ' + added.join(', ');
    const sections = [...new Set(changes.map(c => c.sectionLabel.toLowerCase()))];
    return 'content: update ' + sections.join(', ');
}

module.exports = { diffContent, commitMessage };
