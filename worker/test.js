import assert from 'node:assert/strict';
import { isAuthorized, parseCommand, parseSiteCheck } from './src/index.js';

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
console.log('Worker command and whitelist tests passed.');
