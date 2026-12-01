import assert from 'node:assert/strict';
import { handleUpdate, isAuthorized, parseCommand, parseSiteCheck } from './src/index.js';

assert.deepEqual(parseCommand('/fakultas'), { name: 'fakultas', args: '' });
assert.deepEqual(parseCommand('/cepat@umMonitor_bot'), { name: 'cepat', args: '' });
assert.deepEqual(parseCommand('/cek PMB / Seleksi lengkap'), { name: 'cek', args: 'PMB / Seleksi lengkap' });
assert.equal(parseCommand('/CEPAT'), null);
assert.deepEqual(parseSiteCheck('PMB / Seleksi penuh'), { site: 'PMB / Seleksi', mode: 'penuh' });
assert.equal(parseSiteCheck('Unknown Site cepat'), null);

const update = { message: { chat: { id: -1001 }, from: { id: 42 } } };
assert.equal(isAuthorized(update, { ALLOWED_CHAT_IDS: '-1001', ALLOWED_USER_IDS: '42,43' }), true);
assert.equal(isAuthorized(update, { ALLOWED_CHAT_IDS: '-1002', ALLOWED_USER_IDS: '42' }), false);
assert.equal(isAuthorized(update, { ALLOWED_CHAT_IDS: '-1001', ALLOWED_USER_IDS: '99' }), false);

const originalFetch = globalThis.fetch;
const requests = [];
globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  requests.push({ url, headers: new Headers(options.headers) });
  const payload = url.startsWith('https://api.github.com/')
    ? { workflow_runs: [] }
    : { ok: true, result: {} };
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
try {
  await handleUpdate(
    { message: { ...update.message, text: '/status' } },
    {
      ALLOWED_CHAT_IDS: '-1001',
      GITHUB_REPO: 'owner/repo',
      GITHUB_TOKEN_DISPATCH: 'test-token',
      TELEGRAM_BOT_TOKEN: 'test-token',
    },
  );
} finally {
  globalThis.fetch = originalFetch;
}
const githubRequest = requests.find(({ url }) => url.startsWith('https://api.github.com/'));
assert.equal(githubRequest?.headers.get('user-agent'), 'um-web-monitor-worker');
console.log('Worker command and whitelist tests passed.');
