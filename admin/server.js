#!/usr/bin/env node
/* ========================================================================
   PORTFOLIO COMPONENT FACTORY — local admin server
   ------------------------------------------------------------------------
   node admin/server.js            -> http://localhost:4321
   PORT=5000 node admin/server.js  -> custom port

   Zero dependencies. Binds to 127.0.0.1 only; never deploy this.
     /              admin UI            (admin/public)
     /site/...      the real site       (docs/, read-only)
     /preview       live preview of unsaved edits
     /api/...       JSON API used by the admin UI
   ======================================================================== */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const { SECTIONS, normalise, validate } = require('./lib/schema');
const { REGIONS } = require('./lib/components');
const { buildPreview, writeSite, readContent, ROOT, SITE_DIR } = require('./lib/build');

const PORT = Number(process.env.PORT) || 4321;
const HOST = '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(SITE_DIR, 'resources', 'images', 'uploads');
const MAX_BODY = 12 * 1024 * 1024;

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4',
    '.webm': 'video/webm', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};

let previewHtml = null; // last rendered draft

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
        execFile('git', args, { cwd: ROOT, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
            resolve({ ok: !err, code: err ? err.code : 0, stdout: String(stdout), stderr: String(stderr) });
        });
    });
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
        schema: SECTIONS,
        regions: Object.fromEntries(Object.entries(REGIONS).map(([k, v]) => [k, v.section])),
        content: readContent(),
        git: await gitStatus()
    }),

    'POST /api/preview': async body => {
        const content = normalise(body.content);
        previewHtml = buildPreview(content);
        return { ok: true, problems: validate(content) };
    },

    'POST /api/save': async body => {
        const result = writeSite(body.content);
        previewHtml = buildPreview(readContent());
        return { ok: true, changed: result.changed, problems: result.problems, git: await gitStatus() };
    },

    'POST /api/upload': async body => {
        const m = /^data:(image\/(png|jpe?g|gif|webp|svg\+xml));base64,(.+)$/.exec(body.data || '');
        if (!m) throw new Error('Only PNG, JPEG, GIF, WEBP or SVG images can be uploaded.');
        const ext = { png: 'png', jpeg: 'jpg', jpg: 'jpg', gif: 'gif', webp: 'webp', 'svg+xml': 'svg' }[m[2]];
        const base = String(body.name || 'image').replace(/\.[^.]+$/, '').toLowerCase()
            .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'image';
        fs.mkdirSync(UPLOAD_DIR, { recursive: true });
        let name = `${base}.${ext}`;
        for (let i = 2; fs.existsSync(path.join(UPLOAD_DIR, name)); i++) name = `${base}-${i}.${ext}`;
        fs.writeFileSync(path.join(UPLOAD_DIR, name), Buffer.from(m[3], 'base64'));
        return { path: `./resources/images/uploads/${name}` };
    },

    'GET /api/git': async () => gitStatus(),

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
    const { pathname } = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    // Defend against DNS-rebinding / cross-site requests to the local API.
    const hostOk = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
    if (!hostOk) return send(res, 403, { error: 'Forbidden host' });

    if (pathname.startsWith('/api/')) {
        const handler = api[`${req.method} ${pathname}`];
        if (!handler) return send(res, 404, { error: 'Unknown endpoint' });
        if (req.method !== 'GET' && req.headers['x-factory'] !== '1') return send(res, 403, { error: 'Missing X-Factory header' });
        try {
            const body = req.method === 'GET' ? {} : await readBody(req);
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
    if (pathname === '/site' ) { res.writeHead(302, { Location: '/site/' }); return res.end(); }
    if (pathname.startsWith('/site/')) return serveStatic(res, SITE_DIR, pathname.slice('/site/'.length));
    return serveStatic(res, PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname.slice(1));
});

server.listen(PORT, HOST, () => {
    console.log(`\n  Component factory running → http://localhost:${PORT}\n`);
    console.log(`  Editing   ${path.relative(process.cwd(), path.join(ROOT, 'admin', 'content.json')) || 'admin/content.json'}`);
    console.log(`  Writing   ${path.relative(process.cwd(), path.join(SITE_DIR, 'index.html'))}`);
    console.log('  Ctrl+C to stop.\n');
});
