// Titik masuk bot: baca daftar situs → cek semua → buat Excel → kirim Telegram.
//
// Opsi bisa lewat argumen (npm run dev -- --only FT) atau variabel lingkungan / file .env:
//   --mode  / MODE       "cepat" (sampel), "lengkap" (sampel + Lighthouse), "penuh" (crawl semua halaman). Default: lengkap
//   --only  / ONLY       cek sebagian situs saja, mis. "FT,FIK"
//   --sites / SITES_FILE file konfigurasi (default: sites.yml)
//   --dry-run / DRY_RUN=1  jangan kirim ke Telegram, hanya simpan file di reports/
//   TELEGRAM_BOT_TOKEN   token dari @BotFather (kosong = tidak kirim, hanya simpan file)
//   TELEGRAM_CHAT_ID     chat id tujuan; boleh beberapa dipisah koma
import { readFile, mkdir, unlink, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import yaml from 'js-yaml';
import { checkSite } from './checkSite.js';
import { limiter, request, setExtraHeaders } from './http.js';
import { buildWorkbook, telegramSummary, telegramEventAlert } from './report.js';
import { sendReport, sendMessage } from './telegram.js';
import { buildDashboardData, appendHistory, mergeData } from './dashboardData.js';
import { compareIssues, detectContentChanges, eventAlerts } from './changes.js';
import { applyIgnoreRules } from './ignore.js';
import { selectSites } from './siteSelection.js';
import { sendFullRunToGoogleSheets } from './googleSheets.js';
import { allocatePageBudget } from './pageBudget.js';

import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Muat file .env (jika ada) tanpa menimpa variabel yang sudah diset
const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// Argumen baris perintah: --mode cepat --only FT,FIK --sites file.yml --dry-run
const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const DRY_RUN = argv.includes('--dry-run') || process.env.DRY_RUN === '1';
const ONLY = arg('only') ?? process.env.ONLY ?? '';
const TIER = arg('tier') ?? process.env.TIER ?? '';
const SITES_FILE = arg('sites') ?? process.env.SITES_FILE ?? 'sites.yml';
const MODES = ['cepat', 'lengkap', 'penuh'];
const MODE = MODES.includes((arg('mode') ?? process.env.MODE ?? '').toLowerCase()) ? (arg('mode') ?? process.env.MODE).toLowerCase() : 'lengkap';
const MODE_LABEL = { cepat: 'cepat', lengkap: 'lengkap', penuh: 'crawl penuh (mingguan)' };
const RUN_STARTED = Date.now();

function wib(d = new Date()) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

async function latestWordPress() {
  const r = await request('https://api.wordpress.org/core/version-check/1.7/', { timeoutMs: 15000 });
  try {
    return JSON.parse(r.body).offers?.[0]?.current || null;
  } catch {
    return null;
  }
}

async function main() {
  const t0 = Date.now();
  const cfg = yaml.load(await readFile(path.resolve(ROOT, SITES_FILE), 'utf8'));
  const allSites = cfg.sites || [];
  const selection = selectSites(allSites, ONLY, TIER, SITES_FILE);
  let sites = selection.sites;
  const { requestedNames, tierSelection, checkedTiers } = selection;
  const settings = cfg.settings || {};
  const totalPageBudget = process.env.TOTAL_MAX_PAGES
    ? Number(process.env.TOTAL_MAX_PAGES)
    : null;
  if (totalPageBudget !== null) {
    if (MODE === 'penuh') throw new Error('TOTAL_MAX_PAGES hanya berlaku untuk mode cepat atau lengkap.');
    sites = allocatePageBudget(sites, totalPageBudget, Number(settings.maxPages || 12));
  }
  const outDir = path.resolve(ROOT, 'reports');
  await mkdir(outDir, { recursive: true });
  const crawlStateFile = path.join(outDir, 'crawl-state.json.gz');
  let crawlStates = {};
  try {
    crawlStates = JSON.parse(gunzipSync(await readFile(crawlStateFile)).toString('utf8')).sites || {};
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Gagal membaca progres crawl: ${error.message}`);
  }
  let crawlStateWrite = Promise.resolve();
  const persistCrawlStates = () => {
    crawlStateWrite = crawlStateWrite.then(async () => {
      if (Object.keys(crawlStates).length) {
        await writeFile(crawlStateFile, gzipSync(JSON.stringify({ version: 1, sites: crawlStates })));
      } else {
        try {
          await unlink(crawlStateFile);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
    });
    return crawlStateWrite;
  };
  // Header whitelist: dari sites.yml (extraHeaders) dan/atau secret MONITOR_HEADER="Nama: nilai"
  const extra = { ...(settings.extraHeaders || {}) };
  const mh = process.env.MONITOR_HEADER || '';
  if (mh.includes(':')) extra[mh.slice(0, mh.indexOf(':')).trim()] = mh.slice(mh.indexOf(':') + 1).trim();
  setExtraHeaders(extra);
  console.log(`Mode ${MODE}, ${sites.length} situs${totalPageBudget ? `, maksimal ${totalPageBudget} halaman total` : ''}`);

  const suspiciousConfig = yaml.load(await readFile(path.join(ROOT, 'suspicious.yml'), 'utf8')) || {};
  const ignoreConfig = yaml.load(await readFile(path.join(ROOT, 'ignore.yml'), 'utf8')) || {};
  const ctx = { mode: MODE, latestWp: process.env.SKIP_LATEST_WP === '1' ? null : await latestWordPress(), suspiciousConfig };
  console.log('WordPress terbaru:', ctx.latestWp || '(tidak diketahui)');

  const lighthouseEnabled = MODE === 'lengkap' || (MODE === 'penuh' && process.env.LIGHTHOUSE_ON_FULL === '1');
  if (lighthouseEnabled && process.env.SKIP_LIGHTHOUSE !== '1') {
    try {
      const { createLighthouseRunner } = await import('./lighthouse.js');
      ctx.lighthouse = await createLighthouseRunner();
    } catch (e) {
      console.warn('Lighthouse tidak bisa dijalankan:', e.message);
    }
  }

  const run = limiter(settings.siteConcurrency || 2);
  const results = await Promise.all(
    sites.map((site) =>
      run(async () => {
        console.log(`▶ ${site.name} (${site.url})`);
        try {
          const r = await checkSite(site, settings, {
            ...ctx,
            crawlState: crawlStates[site.name],
            crawlCheckpointPages: 200,
            onCrawlCheckpoint: MODE === 'penuh'
              ? async (state) => {
                crawlStates[site.name] = state;
                await persistCrawlStates();
              }
              : undefined,
          });
          const fullPageLimit = site.crawlMaxPages ?? settings.crawlMaxPages ?? 1500;
          if (MODE === 'penuh' && (!r.pagesNotChecked || r.pages.length >= fullPageLimit)) {
            delete crawlStates[site.name];
            await persistCrawlStates();
          }
          console.log(`✔ ${site.name}: ${r.status}, ${r.issues.length} masalah, ${Math.round(r.durationMs / 1000)} dtk`);
          return r;
        } catch (e) {
          // jangan biarkan satu situs menggagalkan seluruh laporan
          console.error(`✘ ${site.name}:`, e);
          return {
            site, status: 'ERROR', httpStatus: 0, homeAttempts: 0, pages: [], links: [], images: [], security: {},
            issues: [{ situs: site.name, tingkat: 'Tinggi', kategori: 'Bot', masalah: 'Bot gagal mengecek situs ini', detail: String(e?.stack || e).slice(0, 500), halaman: site.url, saran: '' }],
          };
        }
      })
    )
  );
  ctx.lighthouse?.close?.();

  const suppression = applyIgnoreRules(results, ignoreConfig.rules || []);
  const checkedResults = suppression.results;
  const meta = {
    mode: MODE_LABEL[MODE],
    modeKey: MODE,
    only: requestedNames.length ? sites.map((site) => site.name).join(',') : '',
    tiers: checkedTiers,
    scope: {
      mode: MODE,
      pages: Object.fromEntries(checkedResults.map((result) => [result.site.name, result.pages.length])),
    },
    trigger: process.env.TRIGGER || 'lokal',
    ignoredCount: suppression.ignored.length,
    ok: true,
    waktuWib: wib(),
    durasiMenit: ((Date.now() - t0) / 60000).toFixed(1),
  };
  const stamp = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'short' })
    .format(new Date())
    .replace(' ', '_')
    .replace(':', '');
  const file = path.join(outDir, `laporan-web-um_${MODE}_${stamp}.xlsx`);
  // Bandingkan dengan laporan sebelumnya (reports/data.json)
  let prevData = null;
  try {
    prevData = JSON.parse(await readFile(path.join(outDir, 'data.json'), 'utf8'));
  } catch {}
  for (const issue of detectContentChanges(prevData, checkedResults, settings.contentChangeThreshold ?? 0.6)) {
    const result = checkedResults.find((item) => item.site.name === issue.situs);
    if (result) result.issues.push(issue);
  }
  const changes = compareIssues(prevData, checkedResults, meta);
  const events = eventAlerts(prevData, checkedResults, changes);
  const wb = await buildWorkbook(checkedResults, meta, changes, suppression);
  await wb.xlsx.writeFile(file);
  // Data untuk dashboard web
  // Data untuk dashboard web (reports/data.json & reports/history.json)
  meta.durationSec = Math.round((Date.now() - t0) / 1000);
  meta.durasiMenit = (meta.durationSec / 60).toFixed(1);
  let data = buildDashboardData(checkedResults, meta);
  data.meta.excel = path.basename(file);
  // cek sebagian situs: gabungkan dengan data sebelumnya supaya dashboard tetap lengkap
  if ((requestedNames.length || tierSelection.length) && prevData) data = mergeData(prevData, data, allSites.map((s) => s.name));
  data.changes = changes;
  let deliveryError = null;
  let spreadsheetUrl = '';
  if (MODE === 'penuh' && !DRY_RUN) {
    try {
      const sheetResult = await sendFullRunToGoogleSheets({
        url: process.env.SHEETS_WEB_APP_URL,
        token: process.env.SHEETS_WEB_APP_TOKEN,
        results: checkedResults,
        meta,
      });
      spreadsheetUrl = sheetResult.spreadsheetUrl || process.env.SHEETS_SPREADSHEET_URL || '';
      console.log(`Google Sheets diperbarui: ${sheetResult.addedIssues} temuan baru, ${sheetResult.skippedDuplicates || 0} duplikat dilewati.`);
    } catch (e) {
      deliveryError = e;
      console.error('Laporan tersimpan, tetapi pengiriman ke Google Sheets gagal:', e.message);
    }
  }
  const text = telegramSummary(checkedResults, { ...meta, spreadsheetUrl }, changes);
  console.log('\n' + text.replace(/<[^>]+>/g, '') + '\n');
  console.log('Laporan:', file);

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatIds = (process.env.TELEGRAM_CHAT_ID || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (DRY_RUN) {
    console.log('Mode uji (--dry-run): laporan tidak dikirim ke Telegram.');
  } else if (token && chatIds.length) {
    try {
      await sendReport({ token, chatIds, text, filePath: file, caption: `Laporan Web UM (${meta.mode}) · ${meta.waktuWib} WIB` });
      console.log('Terkirim ke Telegram.');
      if (events.status.length || events.critical.length || events.ssl.length) {
        await sendMessage({ token, chatIds, text: telegramEventAlert(events, meta) });
        console.log('Alert perubahan terkirim.');
      }
    } catch (e) {
      deliveryError = e;
      console.error(`Laporan tersimpan di ${file}, tetapi pengiriman Telegram gagal:`, e.message);
    }
  } else {
    console.log('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID belum diisi: laporan tidak dikirim.');
  }
  meta.durationSec = Math.round((Date.now() - t0) / 1000);
  meta.durasiMenit = (meta.durationSec / 60).toFixed(1);
  meta.ok = !deliveryError;
  meta.error = deliveryError?.message || '';
  data.meta = { ...data.meta, ...meta, generatedAt: new Date().toISOString() };
  await writeFile(path.join(outDir, 'data.json'), JSON.stringify(data));
  await appendHistory(path.join(outDir, 'history.json'), data);
  if (deliveryError) process.exitCode = 1;
}

main().catch(async (e) => {
  console.error(e);
  try {
    const outDir = path.resolve(ROOT, 'reports');
    await mkdir(outDir, { recursive: true });
    await appendHistory(path.join(outDir, 'history.json'), {
      meta: {
        generatedAt: new Date().toISOString(),
        modeKey: (arg('mode') ?? process.env.MODE ?? 'lengkap').toLowerCase(),
        trigger: process.env.TRIGGER || 'lokal',
        durationSec: Math.round((Date.now() - RUN_STARTED) / 1000),
        only: ONLY,
        tiers: TIER ? TIER.split(',').map((tier) => tier.trim()).filter(Boolean) : [],
        ok: false,
        error: String(e?.message || e).slice(0, 300),
      },
      sites: [],
    });
  } catch (historyError) {
    console.error('Gagal mencatat run yang error:', historyError);
  }
  process.exitCode = 1;
});
