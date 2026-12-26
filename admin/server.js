#!/usr/bin/env node
/* ========================================================================
   PORTFOLIO COMPONENT FACTORY — local admin server
   ------------------------------------------------------------------------
   node admin/server.js            -> http://localhost:4321
   PORT=5000 node admin/server.js  -> custom port

   Zero dependencies. Binds to 127.0.0.1 only; never deploy this.
     /              admin UI            (admin/public)
     /site/...      the site as saved on disk   (docs/, read-only)
     /draft/        the WHOLE site with your unsaved edits, exactly as it
                    will look when published (nothing injected); includes a
                    new portrait photo and its regenerated portrait-data.js
     /head/         the whole site as of the last git commit
     /preview       editing preview (loader skipped, used by the editor pane)
     /api/...       JSON API used by the admin UI
   ======================================================================== */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const { withRegistry, normalise, validate } = require('./lib/schema');
const { REGIONS } = require('./lib/components');
const { buildHtml, buildPreview, writeSite, readContent, readTemplate, ROOT, SITE_DIR } = require('./lib/build');
const portrait = require('./lib/portrait');
const hf = require('./lib/hf');
const { diffContent, commitMessage } = require('./lib/diff');

const PORT = Number(process.env.PORT) || 4321;
const HOST = '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 12 * 1024 * 1024;

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4',
    '.webm': 'video/webm', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};

let previewHtml = null;   // last rendered draft (editing preview)
let draftContent = null;  // last draft sent by the admin (whole-site preview at /draft/)

// ------------------------------------------------------------------ utils
function send(res, status, body, type = 'application/json; charset=utf-8') {
    const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(data);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', c => {
            size += c.length;
            if (size > MAX_BODY) { reject(new Error('Request too large')); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => {
            try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
            catch (e) { reject(new Error('Invalid JSON')); }
        });
        req.on('error', reject);
    });
}

/** Serve a file from `base`, refusing anything that escapes it. */
function serveStatic(res, base, rel) {
    const target = path.normalize(path.join(base, decodeURIComponent(rel)));
    if (target !== base && !target.startsWith(base + path.sep)) return send(res, 403, { error: 'Forbidden' });
    let file = target;
    try {
        if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    } catch (e) { return send(res, 404, 'Not found', 'text/plain'); }
    fs.readFile(file, (err, buf) => {
        if (err) return send(res, 404, 'Not found', 'text/plain');
        send(res, 200, buf, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    });
}

function git(args) {
    return new Promise(resolve => {
        execFile('git', args, { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
            resolve({ ok: !err, code: err ? err.code : 0, stdout: String(stdout), stderr: String(stderr) });
        });
    });
}

/** A file's bytes at a git revision, or null if it doesn't exist there. */
function gitShow(spec) {
    return new Promise(resolve => {
        execFile('git', ['show', spec], { cwd: ROOT, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
            resolve(err ? null : stdout);
        });
    });
}

async function headInfo() {
    const r = await git(['log', '-1', '--format=%h%x00%s%x00%cr']);
    if (!r.ok || !r.stdout.trim()) return null;
    const [hash, subject, when] = r.stdout.trim().split('\0');
    return { hash, subject, when };
}

async function headContent() {
    const buf = await gitShow('HEAD:admin/content.json');
    if (!buf) return null;
    try { return JSON.parse(buf.toString('utf8')); } catch (e) { return null; }
}

/** Unified diff of two texts, via `git diff --no-index` on temp files. */
async function textDiff(before, after) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-diff-'));
    const a = path.join(dir, 'committed.html');
    const b = path.join(dir, 'draft.html');
    fs.writeFileSync(a, before);
    fs.writeFileSync(b, after);
    const r = await git(['diff', '--no-index', '--no-color', '-U3', '--', a, b]);
    fs.rmSync(dir, { recursive: true, force: true });
    // drop the header lines that mention the temp paths
    return r.stdout.split('\n').filter(l => !/^(diff --git|index |--- |\+\+\+ )/.test(l)).join('\n');
}

/** The draft rendered as the real page would be — no admin helpers. */
function draftHtml() {
    return buildHtml(readTemplate(), draftContent || readContent());
}

// Only these paths are ever staged / committed by the publish button.
const PUBLISH_PATHS = ['docs', 'admin/content.json'];

async function gitStatus() {
    const [branch, status, upstream] = await Promise.all([
        git(['rev-parse', '--abbrev-ref', 'HEAD']),
        git(['status', '--porcelain', '--', ...PUBLISH_PATHS]),
        git(['rev-list', '--left-right', '--count', '@{upstream}...HEAD'])
    ]);
    const [behind, ahead] = upstream.ok ? upstream.stdout.trim().split(/\s+/).map(Number) : [0, 0];
    return {
        available: branch.ok,
        branch: branch.stdout.trim(),
        hasUpstream: upstream.ok,
        ahead, behind,
        changes: status.stdout.split('\n').filter(Boolean)
    };
}

// ------------------------------------------------------------------ API
const api = {
    'GET /api/state': async () => ({
        schema: withRegistry(),
        regions: Object.fromEntries(Object.entries(REGIONS).map(([k, v]) => [k, v.section])),
        content: readContent(),
        git: await gitStatus()
    }),

    'POST /api/preview': async body => {
        const content = normalise(body.content);
        const problems = validate(content);
        try {
            previewHtml = buildPreview(content);
            draftContent = content;
        } catch (e) {
            // Style-guard failures: keep showing the last good preview.
            return { ok: false, problems: problems.concat(e.problems || [{ level: 'error', msg: e.message }]) };
        }
        return { ok: true, problems };
    },

    // Everything the Review screen needs: what changed since the last commit.
    'POST /api/review': async body => {
        const content = normalise(body.content);
        const problems = validate(content);
        let html;
        try {
            html = buildHtml(readTemplate(), content);
            draftContent = content;
            previewHtml = buildPreview(content);
        } catch (e) {
            return { ok: false, problems: problems.concat(e.problems || [{ level: 'error', msg: e.message }]) };
        }
        const [head, committedContent, committedHtml, status] = await Promise.all([
            headInfo(), headContent(), gitShow('HEAD:docs/index.html'), gitStatus()
        ]);
        const changes = diffContent(committedContent || {}, content);
        const demoChecks = hf.checkDemos(content); // runs while git/diff work below
        // generated assets (portrait data + image) that will change with this commit
        const assets = [];
        try {
            const out = portrait.portraitJs(content);
            const committedData = await gitShow('HEAD:docs/src/js/portrait-data.js');
            if (!committedData || committedData.toString('utf8') !== out.js) {
                assets.push(out.regenerated ? 'docs/src/js/portrait-data.js (regenerated from the new photo)' : 'docs/src/js/portrait-data.js (box labels / positions)');
            }
            const rel = 'docs/' + content.hero.portraitImage;
            if (!(await gitShow('HEAD:' + rel))) assets.push(rel + ' (new image)');
        } catch (e) {
            problems.push({ level: 'error', msg: e.message });
        }
        const committed = committedHtml ? committedHtml.toString('utf8') : '';
        const sourceDiff = committed === html ? '' : await textDiff(committed, html);
        // other files in docs/ that differ from the last commit (e.g. hand edits to app.js)
        const otherFiles = status.changes.filter(c => !/ (docs\/index\.html|admin\/content\.json)$/.test(c));
        return {
            ok: true, problems, changes, head,
            hasCommittedContent: !!committedContent,
            hasCommittedSite: !!committedHtml,
            suggestedMessage: commitMessage(changes),
            sourceDiff: sourceDiff.length > 600000 ? sourceDiff.slice(0, 600000) + '\n… (diff truncated)' : sourceDiff,
            htmlChanged: committed !== html,
            assets,
            demoChecks: await demoChecks,
            otherFiles,
            git: status
        };
    },

    // A cut-out portrait PNG from the admin: staged in admin/.uploads until you save.
    'POST /api/portrait': async body => {
        const b64 = String(body.png || '').replace(/^data:image\/png;base64,/, '');
        if (!b64) throw new Error('No image received.');
        const staged = portrait.stageUpload(Buffer.from(b64, 'base64'));
        return { ok: true, ...staged };
    },

    'POST /api/save': async body => {
        const result = writeSite(body.content);
        draftContent = readContent();
        previewHtml = buildPreview(draftContent);
        return { ok: true, changed: result.changed, problems: result.problems, git: await gitStatus() };
    },


    'GET /api/git': async () => gitStatus(),

    // Live-demo checks (public Hugging Face API, no token).
    'GET /api/hf/space': async q => hf.checkSpace(q.id),
    'GET /api/hf/model': async q => hf.checkModel(q.id, q.task, q.dtype || 'q8'),

    'POST /api/publish': async body => {
        const message = String(body.message || '').trim() || 'Update portfolio content';
        const log = [];
        const step = async (args) => {
            const r = await git(args);
            log.push(`$ git ${args.join(' ')}\n${(r.stdout + r.stderr).trim()}`);
            if (!r.ok) { const e = new Error(`git ${args[0]} failed`); e.log = log; throw e; }
            return r;
        };
        const status = await gitStatus();
        if (!status.available) throw new Error('This folder is not a git repository.');
        if (status.changes.length) {
            await step(['add', '--', ...PUBLISH_PATHS]);
            await step(['commit', '-m', message, '--', ...PUBLISH_PATHS]);
        }
        if (body.push !== false) {
            await step(status.hasUpstream ? ['push'] : ['push', '-u', 'origin', status.branch]);
        }
        return { ok: true, log, git: await gitStatus() };
    }
};

// ------------------------------------------------------------------ server
const server = http.createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    // Defend against DNS-rebinding / cross-site requests to the local API.
    const hostOk = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
    if (!hostOk) return send(res, 403, { error: 'Forbidden host' });

    if (pathname.startsWith('/api/')) {
        const handler = api[`${req.method} ${pathname}`];
        if (!handler) return send(res, 404, { error: 'Unknown endpoint' });
        if (req.method !== 'GET' && req.headers['x-factory'] !== '1') return send(res, 403, { error: 'Missing X-Factory header' });
        try {
            const body = req.method === 'GET' ? Object.fromEntries(searchParams) : await readBody(req);
            send(res, 200, await handler(body));
        } catch (e) {
            send(res, 400, { error: e.message, problems: e.problems, log: e.log });
        }
        return;
    }

    if (pathname === '/preview') {
        try {
            if (!previewHtml) previewHtml = buildPreview(readContent());
            return send(res, 200, previewHtml, MIME['.html']);
        } catch (e) {
            return send(res, 500, `<pre>${e.message}</pre>`, MIME['.html']);
        }
    }
    // Whole-site preview of the draft: same page as production, nothing injected.
    if (pathname === '/draft' || pathname === '/head' || pathname === '/site') {
        res.writeHead(302, { Location: pathname + '/' });
        return res.end();
    }
    if (pathname === '/draft/' || pathname === '/draft/index.html') {
        try { return send(res, 200, draftHtml(), MIME['.html']); }
        catch (e) { return send(res, 500, `<pre>${e.message}</pre>`, MIME['.html']); }
    }
    if (pathname === '/draft/src/js/portrait-data.js') {
        try { return send(res, 200, portrait.portraitJs(draftContent || readContent()).js, MIME['.js']); }
        catch (e) { return serveStatic(res, SITE_DIR, 'src/js/portrait-data.js'); }
    }
    if (pathname.startsWith('/draft/' + portrait.IMAGE_DIR)) {
        const file = portrait.resolveImage(decodeURIComponent(pathname.slice('/draft/'.length)));
        if (file) return fs.readFile(file, (err, buf) => (err ? send(res, 404, 'Not found', 'text/plain') : send(res, 200, buf, 'image/png')));
    }
    if (pathname.startsWith('/draft/')) return serveStatic(res, SITE_DIR, pathname.slice('/draft/'.length));

    // The site exactly as it was in the last commit (files read from git HEAD).
    if (pathname.startsWith('/head/')) {
        let rel = decodeURIComponent(pathname.slice('/head/'.length)) || 'index.html';
        if (rel.endsWith('/')) rel += 'index.html';
        if (rel.split('/').includes('..')) return send(res, 403, { error: 'Forbidden' });
        const buf = await gitShow('HEAD:docs/' + rel);
        if (!buf) {
            return rel === 'index.html'
                ? send(res, 200, '<p style="font-family:sans-serif;padding:40px">No committed version of the site yet.</p>', MIME['.html'])
                : send(res, 404, 'Not found', 'text/plain');
        }
        return send(res, 200, buf, MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream');
    }

    if (pathname.startsWith('/site/')) return serveStatic(res, SITE_DIR, pathname.slice('/site/'.length));
    return serveStatic(res, PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname.slice(1));
});

server.listen(PORT, HOST, () => {
    console.log(`\n  Component factory running → http://localhost:${PORT}\n`);
    console.log(`  Editing   ${path.relative(process.cwd(), path.join(ROOT, 'admin', 'content.json')) || 'admin/content.json'}`);
    console.log(`  Writing   ${path.relative(process.cwd(), path.join(SITE_DIR, 'index.html'))}`);
    console.log('  Ctrl+C to stop.\n');
});
