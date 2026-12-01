import test from 'node:test';
import assert from 'node:assert/strict';
import { eventAlerts } from '../src/changes.js';

test('emits status, critical, and SSL threshold alerts only on transitions', () => {
  const previous = {
    sites: [
      { name: 'FT', status: 'UP', sslDays: 15 },
      { name: 'FMIPA', status: 'DOWN', sslDays: 8 },
    ],
  };
  const results = [
    { site: { name: 'FT' }, status: 'DOWN', ssl: { ok: true, daysLeft: 14 } },
    { site: { name: 'FMIPA' }, status: 'UP', ssl: { ok: true, daysLeft: 6 } },
  ];
  const events = eventAlerts(previous, results, { baru: [{ tingkat: 'Kritis', situs: 'FT', masalah: 'Critical issue' }] });
  assert.equal(events.status.length, 2);
  assert.equal(events.critical.length, 1);
  assert.deepEqual(events.ssl.map((item) => item.threshold), [14, 7]);

  const repeated = eventAlerts({ sites: results.map((item) => ({ name: item.site.name, status: item.status, sslDays: item.ssl.daysLeft })) }, results, { baru: [] });
  assert.equal(repeated.status.length + repeated.critical.length + repeated.ssl.length, 0);
});
