// Menjalankan Lighthouse (mobile) untuk beranda tiap situs.
// Satu Chrome dipakai bergantian; situs dijalankan berurutan supaya skor stabil.
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';

export async function createLighthouseRunner() {
  const chrome = await chromeLauncher.launch({
    chromePath: process.env.CHROME_PATH || undefined,
    chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  let chain = Promise.resolve();

  const runOne = async (url) => {
    try {
      const r = await lighthouse(url, {
        port: chrome.port,
        output: 'json',
        logLevel: 'error',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
        maxWaitForLoad: 45000,
      });
      const lhr = r?.lhr;
      if (!lhr) return { error: 'Tidak ada hasil' };
      if (lhr.runtimeError) return { error: lhr.runtimeError.message };
      const sc = (k) => Math.round((lhr.categories[k]?.score ?? 0) * 100);
      const num = (k) => lhr.audits[k]?.numericValue ?? null;
      return {
        performance: sc('performance'),
        accessibility: sc('accessibility'),
        bestPractices: sc('best-practices'),
        seo: sc('seo'),
        fcp: +(num('first-contentful-paint') / 1000).toFixed(1),
        lcp: +(num('largest-contentful-paint') / 1000).toFixed(1),
        tbt: Math.round(num('total-blocking-time') || 0),
        cls: +(num('cumulative-layout-shift') || 0).toFixed(3),
        speedIndex: +(num('speed-index') / 1000).toFixed(1),
        pageWeightKb: Math.round((num('total-byte-weight') || 0) / 1024),
      };
    } catch (e) {
      return { error: String(e?.message || e).slice(0, 300) };
    }
  };

  // antrean: hanya satu Lighthouse berjalan pada satu waktu
  const run = (url) => {
    const p = chain.then(async () => {
      const runs = [];
      for (let i = 0; i < 3; i++) runs.push(await runOne(url));
      const successful = runs.filter((result) => !result.error);
      if (!successful.length) return { error: runs.map((result) => result.error).join('; ') };
      const metrics = [
        'performance', 'accessibility', 'bestPractices', 'seo',
        'fcp', 'lcp', 'tbt', 'cls', 'speedIndex', 'pageWeightKb',
      ];
      const median = (values) => {
        const sorted = [...values].sort((a, b) => a - b);
        const middle = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[middle] : +((sorted[middle - 1] + sorted[middle]) / 2).toFixed(2);
      };
      const result = {};
      const ranges = {};
      for (const key of metrics) {
        const values = successful.map((item) => item[key]).filter(Number.isFinite);
        if (!values.length) continue;
        result[key] = median(values);
        ranges[key] = { min: Math.min(...values), max: Math.max(...values) };
      }
      if (successful.length < runs.length) {
        result.warning = `${runs.length - successful.length} dari ${runs.length} run gagal: ${runs.filter((item) => item.error).map((item) => item.error).join('; ')}`;
      }
      result.ranges = ranges;
      return result;
    });
    chain = p.catch(() => {});
    return p;
  };
  run.close = () => chrome.kill();
  return run;
}
