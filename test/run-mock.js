// Uji coba bot ke situs tiruan lokal (tanpa internet, tanpa kirim Telegram).
// Pemakaian: npm run test:mock            -> mode cepat
//            npm run test:mock -- penuh   -> mode crawl penuh
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockServer, startBlockedServer } from './mock-server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const mode = ['cepat', 'lengkap', 'penuh'].includes(args[0]) ? args.shift() : 'cepat';
const extraArgs = args;
const server = await startMockServer(8099);
const blocked = await startBlockedServer(8096);
console.log('Situs tiruan berjalan di http://localhost:8099/\n');
const child = spawn(process.execPath, [path.join(ROOT, 'src/index.js'), '--mode', mode, '--sites', 'test/sites.mock.yml', '--dry-run', ...extraArgs], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, SKIP_LIGHTHOUSE: process.env.SKIP_LIGHTHOUSE ?? '1', SKIP_LATEST_WP: '1' },
});
child.on('exit', async (code) => {
  await Promise.all([server, blocked].map((s) => new Promise((resolve) => s.close(resolve))));
  if (code !== 0) {
    process.exitCode = code ?? 1;
    return;
  }
  const unit = spawnSync(process.execPath, ['--test', 'test/alerts.test.js', 'test/changes.test.js', 'test/dashboardData.test.js', 'test/ignore.test.js', 'test/page-selection.test.js', 'test/report.test.js', 'test/retry.test.js', 'test/selection.test.js', 'test/suspicious.test.js', 'test/telegram.test.js'], { cwd: ROOT, stdio: 'inherit' });
  if (unit.status !== 0) {
    process.exitCode = unit.status ?? 1;
    return;
  }
  const worker = spawnSync(process.execPath, ['worker/test.js'], { cwd: ROOT, stdio: 'inherit' });
  process.exitCode = worker.status ?? 1;
});
