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

const kvValues = new Map();
const kv = {
  get: async (key) => kvValues.get(key) || null,
  put: async (key, value) => kvValues.set(key, value),
  delete: async (key) => kvValues.delete(key),
};
const fullRequests = [];
const telegramReplies = [];
globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  if (url.startsWith('https://api.github.com/')) {
    if (url.endsWith('/dispatches')) fullRequests.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ workflow_runs: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  const body = JSON.parse(options.body);
  telegramReplies.push(body.text || '');
  return new Response(JSON.stringify({ ok: true, result: {} }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
try {
  const fullUpdate = {
    callback_query: {
      id: 'callback-1',
      data: 'full:yes',
      message: { chat: { id: -1001 } },
      from: { id: 42, username: 'team-member' },
    },
  };
  const env = {
    ALLOWED_CHAT_IDS: '-1001',
    GITHUB_REPO: 'owner/repo',
    GITHUB_TOKEN_DISPATCH: 'test-token',
    TELEGRAM_BOT_TOKEN: 'test-token',
    BOT_STATE: kv,
  };
  await handleUpdate(fullUpdate, env);
  assert.equal(fullRequests[0].inputs.mode, 'penuh');
  assert.equal(fullRequests[0].inputs.tier, '1');
  const day = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  assert.equal(kvValues.get(`quota:${day}:42:penuh`), '1');

  await kv.delete('cooldown:42');
  await handleUpdate({ ...fullUpdate, callback_query: { ...fullUpdate.callback_query, id: 'callback-2' } }, env);
  assert.equal(fullRequests.length, 1);
  assert.match(telegramReplies.at(-1), /Kuota crawl penuh/);

  await handleUpdate({
    message: {
      chat: { id: -1001 },
      from: { id: 43 },
      text: '/cek FT penuh',
    },
  }, env);
  assert.equal(fullRequests.length, 1);
  assert.match(telegramReplies.at(-1), /hanya tersedia untuk UM/);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Worker command and whitelist tests passed.');
