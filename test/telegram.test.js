import test from 'node:test';
import assert from 'node:assert/strict';
import { sendMessage } from '../src/telegram.js';

test('reports invalid bot tokens without retrying or exposing the token', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ ok: false, error_code: 404, description: 'Not Found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await assert.rejects(
      sendMessage({ token: 'private-test-token', chatIds: ['123'], text: 'test' }),
      (error) => {
        assert.match(error.message, /404 Not Found/);
        assert.doesNotMatch(error.message, /private-test-token/);
        return true;
      }
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('provides a chat-id hint for Telegram chat-not-found responses', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    ok: false,
    error_code: 400,
    description: 'Bad Request: chat not found',
  }), { status: 400, headers: { 'content-type': 'application/json' } });
  try {
    await assert.rejects(sendMessage({ token: 'test', chatIds: ['123'], text: 'test' }), /Check TELEGRAM_CHAT_ID/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('retries transient Telegram server errors', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify({ ok: false, description: 'temporary error' }), { status: 500 });
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
  };
  try {
    await sendMessage({ token: 'test', chatIds: ['123'], text: 'test' });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('retries Telegram rate limits using retry_after', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) {
      return new Response(JSON.stringify({
        ok: false,
        error_code: 429,
        description: 'Too Many Requests',
        parameters: { retry_after: 1 },
      }), { status: 429 });
    }
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
  };
  try {
    await sendMessage({ token: 'test', chatIds: ['123'], text: 'test' });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('uses TELEGRAM_API from the current environment', async () => {
  const originalFetch = globalThis.fetch;
  const originalApi = process.env.TELEGRAM_API;
  let requestedUrl;
  process.env.TELEGRAM_API = 'https://telegram-test.invalid';
  globalThis.fetch = async (url) => {
    requestedUrl = url;
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
  };
  try {
    await sendMessage({ token: 'test', chatIds: ['123'], text: 'test' });
    assert.equal(requestedUrl, 'https://telegram-test.invalid/bottest/sendMessage');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApi === undefined) delete process.env.TELEGRAM_API;
    else process.env.TELEGRAM_API = originalApi;
  }
});
