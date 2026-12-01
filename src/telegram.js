// Kirim pesan & file ke Telegram lewat Bot API.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const api = (token, method) => `${process.env.TELEGRAM_API || 'https://api.telegram.org'}/bot${token}/${method}`;

function telegramError(method, status, description) {
  if (status === 404) {
    return new Error('Telegram returned 404 Not Found. Check TELEGRAM_BOT_TOKEN and TELEGRAM_API; the token must be current and must not include the "bot" prefix.');
  }
  if (status === 401) return new Error('Telegram rejected the bot token (401 Unauthorized). Check TELEGRAM_BOT_TOKEN.');
  if (status === 400 && /chat not found/i.test(description || '')) {
    return new Error('Telegram could not find this chat. Check TELEGRAM_CHAT_ID and make sure the user has started the bot or the bot has joined the group.');
  }
  if (status === 403) return new Error('Telegram denied this request (403 Forbidden). Check that the bot is active and allowed to post in this chat.');
  return new Error(`Telegram ${method} failed (HTTP ${status || 'unknown'}): ${description || 'no description returned'}`);
}

async function call(token, method, body) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let res;
    try {
      res = await fetch(api(token, method), { method: 'POST', body, signal: AbortSignal.timeout(60000) });
    } catch (e) {
      if (attempt === 3) throw new Error(`Telegram ${method} request failed after ${attempt} attempts: connection failed or timed out.`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    let json;
    try {
      json = await res.json();
    } catch {
      json = { ok: false, description: res.statusText };
    }
    if (json.ok) return json;
    if (json.parameters?.retry_after && attempt < 3) {
      await new Promise((r) => setTimeout(r, (json.parameters.retry_after + 1) * 1000));
      continue;
    }
    const error = telegramError(method, res.status || json.error_code, json.description);
    if (res.status >= 500 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    throw error;
  }
}

/** chatIds boleh lebih dari satu, dipisah koma (mis. pribadi + grup tim). */
export async function sendReport({ token, chatIds, text, filePath, caption }) {
  for (const chatId of chatIds) {
    const fd1 = new FormData();
    fd1.append('chat_id', chatId);
    fd1.append('text', text);
    fd1.append('parse_mode', 'HTML');
    fd1.append('disable_web_page_preview', 'true');
    await call(token, 'sendMessage', fd1);

    const buf = await readFile(filePath);
    const fd2 = new FormData();
    fd2.append('chat_id', chatId);
    fd2.append('caption', caption);
    fd2.append(
      'document',
      new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      path.basename(filePath)
    );
    await call(token, 'sendDocument', fd2);
  }
}

export async function sendMessage({ token, chatIds, text }) {
  for (const chatId of chatIds) {
    const body = new FormData();
    body.append('chat_id', chatId);
    body.append('text', text);
    body.append('parse_mode', 'HTML');
    body.append('disable_web_page_preview', 'true');
    await call(token, 'sendMessage', body);
  }
}
