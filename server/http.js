/* Busicon micro HTTP framework — zero dependencies (node:http).
   Supports: method+path routing with :params, JSON bodies, raw body capture
   (for webhook signature verification), cookies, query strings, static files. */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain'
};

function createApp(){
  const routes = [];
  let staticDir = null;
  let errorHandler = (err, req, res) => {
    console.error('[error]', req.method, req.url, err);
    if (!res.headersSent) res.json({ error: 'Internal server error' }, 500);
  };

  function add(method, pattern, ...handlers){
    const keys = [];
    const rx = new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method, rx, keys, handlers });
  }

  const app = {
    get: (p, ...h) => add('GET', p, ...h),
    post: (p, ...h) => add('POST', p, ...h),
    put: (p, ...h) => add('PUT', p, ...h),
    del: (p, ...h) => add('DELETE', p, ...h),
    static: (dir) => { staticDir = dir; },
    onError: (fn) => { errorHandler = fn; },
    listen: (port, cb) => server.listen(port, cb),
    server: null
  };

  async function handle(req, res){
    const u = new URL(req.url, 'http://x');
    req.path = u.pathname;
    req.query = Object.fromEntries(u.searchParams);
    req.cookies = parseCookies(req.headers.cookie || '');

    /* body */
    req.rawBody = Buffer.alloc(0);
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE'){
      req.rawBody = await readBody(req);
      const ct = (req.headers['content-type'] || '');
      if (ct.includes('application/json') && req.rawBody.length){
        try { req.body = JSON.parse(req.rawBody.toString('utf8')); }
        catch (e){ return res.json({ error: 'Invalid JSON body' }, 400); }
      }
    }
    req.body = req.body || {};

    /* route match */
    for (const r of routes){
      if (r.method !== req.method) continue;
      const m = r.rx.exec(req.path);
      if (!m) continue;
      req.params = {};
      r.keys.forEach((k, i) => { req.params[k] = decodeURIComponent(m[i + 1]); });
      try {
        for (const h of r.handlers){
          if (res.writableEnded) return;
          await h(req, res);
        }
      } catch (err){ errorHandler(err, req, res); }
      return;
    }

    /* static + SPA fallback */
    if (req.method === 'GET' && staticDir){
      let fp = path.join(staticDir, path.normalize(req.path).replace(/^(\.\.[/\\])+/, ''));
      if (!fp.startsWith(staticDir)) return res.json({ error: 'Not found' }, 404);
      if (req.path === '/' || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()){
        if (req.path.startsWith('/api/')) return res.json({ error: 'Not found' }, 404);
        fp = path.join(staticDir, 'index.html');           // SPA fallback
      }
      const ext = path.extname(fp).toLowerCase();
      res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
      if (ext && ext !== '.html') res.setHeader('Cache-Control', 'public, max-age=300');
      return fs.createReadStream(fp).pipe(res);
    }
    res.json({ error: 'Not found' }, 404);
  }

  const server = http.createServer((req, res) => {
    /* response helpers */
    res.json = (obj, code) => {
      if (code) res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(obj));
    };
    res.send = (text, code) => { if (code) res.statusCode = code; res.end(text); };
    res.setCookie = (name, val, opts = {}) => {
      let c = name + '=' + encodeURIComponent(val) + '; Path=/; HttpOnly; SameSite=Lax';
      if (opts.maxAge) c += '; Max-Age=' + opts.maxAge;
      if (process.env.NODE_ENV === 'production' || process.env.FORCE_SECURE_COOKIE === '1') c += '; Secure';
      const prev = res.getHeader('Set-Cookie');
      res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
    };
    res.clearCookie = (name) => res.setCookie(name, '', { maxAge: 0 });

    handle(req, res).catch(err => errorHandler(err, req, res));
  });
  app.server = server;
  return app;
}

function readBody(req, limit = 2 * 1024 * 1024){
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit){ reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseCookies(str){
  const out = {};
  str.split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > -1) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

module.exports = { createApp };
