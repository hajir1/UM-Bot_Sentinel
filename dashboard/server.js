// Dashboard lokal: menampilkan laporan terakhir dan menyediakan tombol untuk menjalankan bot.
// Jalankan: npm run dashboard  → buka http://localhost:3000
// Server hanya mendengarkan di 127.0.0.1 (tidak bisa diakses dari komputer lain).
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORTS = path.join(ROOT, 'reports');
const PORT = Number(process.env.PORT || 3000);
const DEMO = process.argv.includes('--demo');
const SITES_FILE = DEMO ? 'test/sites.mock.yml' : process.env.SITES_FILE || 'sites.yml';

if (DEMO) {
  const { startMockServer, startBlockedServer } = await import('../test/mock-server.js');
  await startMockServer(8099);
  await startBlockedServer(8096);
  console.log('Mode demo: situs tiruan berjalan di http://localhost:8099/');
}

let job = null; // { mode, only, send, startedAt, finishedAt, exitCode, log: [], proc }

const json = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
};

async function readBody(req) {
  let s = '';
  for await (const c of req) {
    s += c;
    if (s.length > 10000) break;
  }
  try {
    return JSON.parse(s || '{}');
  } catch {
    return {};
  }
}

async function siteInfo() {
  try {
    const cfg = yaml.load(await readFile(path.join(ROOT, SITES_FILE), 'utf8'));
    return {
      names: (cfg.sites || []).map((s) => s.name),
      tiers: Object.fromEntries((cfg.sites || []).map((s) => [s.name, s.tier])),
    };
  } catch {
    return { names: [], tiers: {} };
  }
}

function jobInfo() {
  if (!job) return { running: false };
  const { proc, ...rest } = job;
  return { ...rest, running: !job.finishedAt, log: job.log.slice(-300) };
}

function startJob({ mode, only, tier, send }) {
  const args = [path.join(ROOT, 'src/index.js'), '--mode', mode, '--sites', SITES_FILE];
  if (only) args.push('--only', only);
  if (tier) args.push('--tier', tier);
  if (!send) args.push('--dry-run');
  const env = { ...process.env, ONLY: only || '', TIER: tier || '' };
  if (DEMO) env.SKIP_LIGHTHOUSE = env.SKIP_LIGHTHOUSE ?? '1';
  const proc = spawn(process.execPath, args, { cwd: ROOT, env });
  job = { mode, only, tier, send, startedAt: new Date().toISOString(), finishedAt: null, exitCode: null, log: [], proc };
  const push = (d) => {
    for (const line of String(d).split(/\r?\n/)) if (line.trim()) job.log.push(line);
    if (job.log.length > 2000) job.log.splice(0, job.log.length - 2000);
  };
  proc.stdout.on('data', push);
  proc.stderr.on('data', push);
  proc.on('exit', (code) => {
    job.exitCode = code;
    job.finishedAt = new Date().toISOString();
    console.log(`Bot selesai (kode ${code})`);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return createReadStream(path.join(ROOT, 'dashboard/index.html')).pipe(res);
    }
    if (p === '/api/info') {
      const info = await siteInfo();
      return json(res, 200, { local: true, demo: DEMO, sites: info.names, siteTiers: info.tiers, job: jobInfo() });
    }
    if (p === '/api/data' || p === '/api/history') {
      const f = path.join(REPORTS, p === '/api/data' ? 'data.json' : 'history.json');
      if (!existsSync(f)) return json(res, 404, { error: 'Belum ada laporan. Jalankan bot dulu.' });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return createReadStream(f).pipe(res);
    }
    if (p === '/api/reports') {
      const files = existsSync(REPORTS) ? (await readdir(REPORTS)).filter((f) => f.endsWith('.xlsx')) : [];
      const withTime = await Promise.all(files.map(async (f) => ({ file: f, mtime: (await stat(path.join(REPORTS, f))).mtimeMs })));
      return json(res, 200, withTime.sort((a, b) => b.mtime - a.mtime).slice(0, 50));
    }
    if (p.startsWith('/reports/') && p.endsWith('.xlsx')) {
      const name = path.basename(decodeURIComponent(p)); // cegah path traversal
      const f = path.join(REPORTS, name);
      if (!existsSync(f)) return json(res, 404, { error: 'File tidak ada' });
      res.writeHead(200, {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="${name}"`,
      });
      return createReadStream(f).pipe(res);
    }
    if (p === '/api/run' && req.method === 'GET') return json(res, 200, jobInfo());
    if (p === '/api/run' && req.method === 'POST') {
      // hanya terima request dari halaman dashboard sendiri
      const origin = req.headers.origin || '';
      if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return json(res, 403, { error: 'Origin ditolak' });
      if (job && !job.finishedAt) return json(res, 409, { error: 'Bot masih berjalan' });
      const b = await readBody(req);
      if (b.mode && !['cepat', 'lengkap', 'penuh'].includes(b.mode)) return json(res, 400, { error: 'Mode harus cepat, lengkap, atau penuh.' });
      const mode = b.mode || 'cepat';
      const info = await siteInfo();
      const requested = Array.isArray(b.only) ? b.only : [];
      const unknown = requested.filter((name) => !info.names.includes(name));
      if (unknown.length) return json(res, 400, { error: `Nama situs tidak ditemukan: ${unknown.join(', ')}` });
      const tier = String(b.tier || '').trim();
      if (tier && !/^(1|2|3)(,(1|2|3))*$/.test(tier)) return json(res, 400, { error: 'Tier harus berupa 1, 2, atau 3 yang dipisah koma.' });
      const only = requested.join(',');
      startJob({ mode, only, tier, send: !!b.send });
      return json(res, 202, jobInfo());
    }
    if (p === '/api/stop' && req.method === 'POST') {
      if (job && !job.finishedAt) job.proc.kill();
      return json(res, 200, jobInfo());
    }
    json(res, 404, { error: 'Tidak ditemukan' });
  } catch (e) {
    json(res, 500, { error: String(e?.message || e) });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Dashboard berjalan: http://localhost:${PORT}`);
  console.log('Tekan Ctrl+C untuk berhenti.');
});
