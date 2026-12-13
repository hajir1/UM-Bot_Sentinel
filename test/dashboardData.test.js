import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { appendHistory, buildDashboardData, mergeData } from '../src/dashboardData.js';

test('dashboard data preserves page-selection and coverage metadata', () => {
  const data = buildDashboardData([{
    site: { name: 'UM', url: 'https://um.example/' },
    status: 'UP',
    issues: [],
    pages: [{ url: 'https://um.example/', title: 'Beranda UM', textLength: 120, contentHash: 'sha256-example' }],
    links: [],
    images: [],
    menuPagesNotChecked: 2,
    externalMenuLinks: 1,
  }], {
    modeKey: 'cepat',
    scope: { mode: 'cepat', pages: { UM: 1 } },
  });

  assert.deepEqual(data.meta.scope, { mode: 'cepat', pages: { UM: 1 } });
  assert.equal(data.sites[0].scopeMode, 'cepat');
  assert.equal(data.sites[0].scopePages, 1);
  assert.equal(data.sites[0].menuPagesNotChecked, 2);
  assert.equal(data.sites[0].externalMenuLinks, 1);
  assert.deepEqual(data.pages[0], {
    situs: 'UM',
    url: 'https://um.example/',
    status: undefined,
    ms: undefined,
    title: 'Beranda UM',
    h1: '',
    desc: '',
    textLength: 120,
    contentHash: 'sha256-example',
    from: '',
  });
});

test('partial data merging preserves unchecked sites and their findings', () => {
  const merged = mergeData({
    meta: {},
    sites: [{ name: 'UM' }, { name: 'FT' }],
    issues: [{ situs: 'UM' }, { situs: 'FT' }],
    broken: [],
    pages: [],
    security: [],
  }, {
    meta: {},
    sites: [{ name: 'FT' }],
    issues: [{ situs: 'FT', masalah: 'new' }],
    broken: [],
    pages: [],
    security: [],
  }, ['UM', 'FT']);
  assert.deepEqual(merged.sites.map((site) => site.name), ['UM', 'FT']);
  assert.deepEqual(merged.issues.map((issue) => issue.situs), ['UM', 'FT']);
  assert.equal(merged.meta.partial, true);
});

test('history writes run metadata and remains compatible with old entries', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'um-monitor-history-'));
  const file = path.join(directory, 'history.json');
  try {
    await writeFile(file, JSON.stringify([{ time: 'old', mode: 'cepat', sites: [] }]));
    await appendHistory(file, {
      meta: { generatedAt: '2026-01-01T00:00:00.000Z', modeKey: 'cepat', trigger: 'manual', durationSec: 37, tiers: ['2'], only: 'FT', ok: true },
      sites: [],
    });
    const history = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(history[0].trigger, undefined);
    assert.deepEqual(
      { trigger: history[1].trigger, durationSec: history[1].durationSec, tiers: history[1].tiers, only: history[1].only, ok: history[1].ok },
      { trigger: 'manual', durationSec: 37, tiers: ['2'], only: 'FT', ok: true }
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
