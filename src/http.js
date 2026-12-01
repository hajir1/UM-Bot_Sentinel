// Utilitas HTTP: request dengan timeout, pembatas paralel, cek SSL.
import tls from 'node:tls';

export const UA =
  'Mozilla/5.0 (compatible; UM-Web-Monitors/1.0; pemantauan internal Tim Branding Universitas Negeri Malang)';

// Header tambahan yang disepakati dengan UPT TIK untuk whitelist (mis. token rahasia di firewall).
let extraHeaders = {};
export function setExtraHeaders(h) {
  extraHeaders = h && typeof h === 'object' ? h : {};
}

/** Deteksi halaman blokir firewall/WAF (Cloudflare, Imperva, ModSecurity, dll). */
export function detectBlock(r) {
  if (!r?.ok || ![401, 403, 406, 429].includes(r.status)) return '';
  const h = (k) => r.headers?.get?.(k) || '';
  const b = (r.body || '').slice(0, 20000);
  if (h('cf-ray') || /cloudflare/i.test(h('server')) || /Just a moment|Attention Required/i.test(b)) return 'Cloudflare';
  if (/incapsula|imperva/i.test(b) || h('x-iinfo')) return 'Imperva';
  if (/mod_security|modsecurity|not acceptable/i.test(b)) return 'ModSecurity';
  if (/sucuri/i.test(b) || h('x-sucuri-id')) return 'Sucuri';
  if (/wordfence/i.test(b)) return 'Wordfence';
  if (/forti(gate|web)|web page blocked/i.test(b)) return 'Fortinet';
  return 'firewall';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function describeError(e) {
  if (!e) return 'Error tidak diketahui';
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return 'Timeout (server tidak merespons)';
  const code = e.cause?.code || e.code;
  const map = {
    ENOTFOUND: 'Domain tidak ditemukan (DNS)',
    EAI_AGAIN: 'DNS gagal sementara',
    ECONNREFUSED: 'Koneksi ditolak server',
    ECONNRESET: 'Koneksi diputus server',
    ETIMEDOUT: 'Koneksi timeout',
    EHOSTUNREACH: 'Host tidak terjangkau',
    CERT_HAS_EXPIRED: 'Sertifikat SSL kedaluwarsa',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'Sertifikat SSL self-signed',
    SELF_SIGNED_CERT_IN_CHAIN: 'Sertifikat SSL self-signed',
    ERR_TLS_CERT_ALTNAME_INVALID: 'Sertifikat SSL tidak cocok dengan domain',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'Rantai sertifikat SSL tidak lengkap',
    UND_ERR_CONNECT_TIMEOUT: 'Koneksi timeout',
    UND_ERR_HEADERS_TIMEOUT: 'Timeout menunggu header',
  };
  if (code && map[code]) return `${map[code]} (${code})`;
  return code ? `${e.message} (${code})` : e.message || String(e);
}

/**
 * Request HTTP. Tidak pernah melempar error: hasil selalu objek.
 * body hanya dibaca jika wantBody dan content-type berupa teks/HTML/XML.
 */
export async function request(url, { method = 'GET', timeoutMs = 20000, redirect = 'follow', wantBody = true } = {}) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      method,
      redirect,
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'id,en;q=0.8',
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ms = Math.round(performance.now() - t0);
    const ctype = res.headers.get('content-type') || '';
    let body = '';
    if (wantBody && method !== 'HEAD' && /text|html|xml|json/i.test(ctype)) {
      body = await res.text();
    } else {
      await res.body?.cancel().catch(() => {});
    }
    return {
      ok: true,
      status: res.status,
      url: res.url || url,
      redirected: res.redirected,
      headers: res.headers,
      contentType: ctype,
      body,
      ms,
      totalMs: Math.round(performance.now() - t0),
    };
  } catch (e) {
    return { ok: false, status: 0, url, error: describeError(e), ms: Math.round(performance.now() - t0) };
  }
}

/** Cek sebuah URL (link/gambar): HEAD dulu, fallback GET jika server tidak mendukung HEAD. */
export async function probe(url, opts = {}) {
  let r = await request(url, { ...opts, method: 'HEAD', wantBody: false });
  if (!r.ok || [403, 405, 400, 404, 429, 500, 501, 503].includes(r.status)) {
    const g = await request(url, { ...opts, method: 'GET', wantBody: false });
    if (g.ok || !r.ok) r = g;
  }
  return r;
}

/** Pembatas paralel sederhana (seperti p-limit) + jeda antar tugas. */
export function limiter(concurrency, delayMs = 0) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= concurrency || !queue.length) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    (async () => {
      try {
        if (delayMs) await sleep(delayMs);
        resolve(await fn());
      } catch (e) {
        reject(e);
      } finally {
        active--;
        next();
      }
    })();
  };
  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
}

/** Ambil info sertifikat SSL langsung via TLS. */
export function sslInfo(host, port = 443, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const sock = tls.connect({ host, port, servername: host, rejectUnauthorized: false, timeout: timeoutMs }, () => {
      const c = sock.getPeerCertificate();
      const authorized = sock.authorized;
      const authError = sock.authorizationError ? String(sock.authorizationError) : '';
      sock.end();
      if (!c || !c.valid_to) return resolve({ ok: false, error: 'Sertifikat tidak terbaca' });
      const validTo = new Date(c.valid_to);
      resolve({
        ok: true,
        validTo,
        daysLeft: Math.floor((validTo - Date.now()) / 86400000),
        issuer: c.issuer?.O || c.issuer?.CN || '',
        authorized,
        authError,
      });
    });
    sock.on('timeout', () => {
      sock.destroy();
      resolve({ ok: false, error: 'Timeout koneksi TLS' });
    });
    sock.on('error', (e) => resolve({ ok: false, error: describeError(e) }));
  });
}
