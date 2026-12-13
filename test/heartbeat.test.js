import test from 'node:test';
import assert from 'node:assert/strict';
import { sendHeartbeat } from '../scripts/send-heartbeat.js';

test('heartbeat reports completion to each configured chat', async () => {
  const sent = [];
  await sendHeartbeat({
    token: 'test-token',
    chatIds: ['1', '2'],
    status: 'success',
    runUrl: 'https://github.com/owner/repo/actions/runs/10',
    trigger: 'jadwal-harian',
    fetchImpl: async (url, options) => {
      sent.push({ url, body: JSON.parse(options.body) });
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  assert.equal(sent.length, 2);
  assert.match(sent[0].body.text, /Heartbeat audit/);
  assert.equal(sent[1].body.chat_id, '2');
});

test('heartbeat surfaces failed Telegram deliveries', async () => {
  await assert.rejects(sendHeartbeat({
    token: 'test-token',
    chatIds: ['1'],
    status: 'failure',
    runUrl: 'https://github.com/owner/repo/actions/runs/10',
    fetchImpl: async () => ({ ok: false, status: 403 }),
  }), /Telegram menolak heartbeat/);
});
