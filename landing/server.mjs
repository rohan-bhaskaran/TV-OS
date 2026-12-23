// Serves the built landing page and counts visits and download clicks.
//   npm run landing            this PC only, stats at http://localhost:4190/stats
// To host it: set STATS_KEY (the stats password), PORT, and TRUST_PROXY=1 when behind a proxy.
import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const HERE = import.meta.dirname;
const DIST = path.join(HERE, 'dist');
const DATA = process.env.DATA_DIR || path.join(HERE, '..', '.data');
const LAUNCHER = path.join(HERE, '..', '.data', 'Launch-TV-OS.ps1');
const PORT = Number(process.env.PORT || 4190);
const { STATS_KEY = '' } = process.env;
const HOSTED = Boolean(STATS_KEY); // Without a stats password the server never leaves this PC.
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };

fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'landing-stats.db'));
db.exec(`CREATE TABLE IF NOT EXISTS counts (day TEXT, kind TEXT, total INTEGER, PRIMARY KEY (day, kind));
  CREATE TABLE IF NOT EXISTS seen (day TEXT, kind TEXT, person TEXT, PRIMARY KEY (day, kind, person));
  CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT);`);
const add = db.prepare('INSERT INTO counts VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET total = total + 1');
const see = db.prepare('INSERT OR IGNORE INTO seen VALUES (?, ?, ?)');

const today = () => new Date().toLocaleDateString('en-CA');

/** A code that is only comparable within one day. The salt is then deleted, so it can't be traced back to an IP. */
function personOf(req, day) {
  db.prepare('DELETE FROM salts WHERE day <> ?').run(day);
  db.prepare('INSERT OR IGNORE INTO salts VALUES (?, ?)').run(day, randomBytes(32).toString('hex'));
  const { salt } = db.prepare('SELECT salt FROM salts WHERE day = ?').get(day);
  const forwarded = process.env.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim();
  return createHash('sha256').update(`${salt}|${forwarded || req.socket.remoteAddress}|${req.headers['user-agent'] || ''}`).digest('hex').slice(0, 24);
}

function count(req, kind) {
  if (/bot|crawl|spider|preview/i.test(req.headers['user-agent'] || '')) return;
  const day = today();
  add.run(day, kind);
  see.run(day, kind, personOf(req, day));
}

const isLocal = (req) => !HOSTED && /^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host || '') && !req.headers['x-forwarded-for'];
const sameSite = (req) => { try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; } };

function mayReadStats(req) {
  if (!HOSTED) return isLocal(req);
  const given = Buffer.from(String(req.headers.authorization || '').replace(/^Basic /, ''), 'base64').toString().split(':').slice(1).join(':');
  const hash = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(given), hash(STATS_KEY));
}

function statsPage() {
  const rows = db.prepare(`SELECT day,
      SUM(CASE kind WHEN 'visit' THEN total ELSE 0 END) visits, SUM(CASE kind WHEN 'download' THEN total ELSE 0 END) clicks,
      (SELECT COUNT(*) FROM seen s WHERE s.day = c.day AND kind = 'visit') people,
      (SELECT COUNT(*) FROM seen s WHERE s.day = c.day AND kind = 'download') downloaders
    FROM counts c GROUP BY day ORDER BY day DESC`).all();
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  const people = sum('people');
  const downloaders = sum('downloaders');
  const card = (value, label) => `<div><b>${value}</b>${label}</div>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><link rel="icon" href="/logo.svg"><title>Landing page stats</title>
<style>:root{color-scheme:dark}body{margin:0 auto;max-width:860px;padding:48px 24px;background:#1d0b14;color:#fff6ef;font:17px/1.5 system-ui}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:24px;margin:32px 0 44px}b{display:block;font-size:52px;line-height:1.1}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;padding:11px 4px;border-bottom:1px solid #ffffff26}th:first-child,td:first-child{text-align:left}p{color:#d8c4c4}</style>
<h1>Landing page stats</h1><section>${card(people, 'people visited')}${card(downloaders, 'people pressed Download')}${card(people ? `${Math.round((100 * downloaders) / people)}%` : '–', 'of visitors pressed it')}</section>
<table><tr><th>Day<th>People<th>Page loads<th>Downloaders<th>Download clicks</tr>${rows.map((r) => `<tr><td>${r.day}<td>${r.people}<td>${r.visits}<td>${r.downloaders}<td>${r.clicks}</tr>`).join('') || '<tr><td colspan="5">No visits yet</tr>'}</table>
<p>People are counted once per day, so someone who returns tomorrow counts again. A download click does not prove the app was installed.</p></html>`;
}

function sendFile(req, res, pathname) {
  const file = path.join(DIST, pathname === '/' ? 'index.html' : pathname);
  const stat = file.startsWith(DIST + path.sep) && fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) return res.writeHead(404).end('Not found');
  const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
  // Seeking in the demo songs needs byte ranges.
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
  if (range && start > end) return res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end();
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file, { start, end }).pipe(res);
}

function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'POST') {
    if (!sameSite(req)) return res.writeHead(403).end();
    const kind = /^\/api\/count\/(visit|download)$/.exec(pathname)?.[1];
    if (kind) {
      count(req, kind);
      return res.writeHead(204).end();
    }
    if (pathname === '/api/open-app' && isLocal(req) && fs.existsSync(LAUNCHER)) {
      // The same launcher the desktop shortcut runs. PowerShell does nothing if it is started detached.
      const launcher = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', LAUNCHER], { stdio: 'ignore', windowsHide: true });
      launcher.on('error', () => res.writeHead(500).end());
      launcher.on('exit', (code) => res.writeHead(code === 0 ? 204 : 500).end());
      return undefined;
    }
    return res.writeHead(404).end();
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
  if (pathname === '/api/config') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ canOpenApp: isLocal(req) && fs.existsSync(LAUNCHER) }));
  if (pathname === '/stats') {
    if (!mayReadStats(req)) return res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="stats"' }).end('Password needed');
    return res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' }).end(statsPage());
  }
  sendFile(req, res, decodeURIComponent(pathname));
}

http.createServer((req, res) => {
  try {
    handle(req, res);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(400);
    res.end();
  }
}).listen(PORT, HOSTED ? '0.0.0.0' : '127.0.0.1', () => console.log(`Landing page: http://localhost:${PORT}  Stats: http://localhost:${PORT}/stats`));
