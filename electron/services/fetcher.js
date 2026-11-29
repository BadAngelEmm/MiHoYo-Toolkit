'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

class HttpError extends Error {
  constructor(message, status, url) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchOnce(url, { method = 'GET', headers = {}, body, timeout = 30000, signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  try {
    return await fetch(url, {
      method,
      body,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        ...headers,
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 带重试的请求。返回 { status, headers, text }。
 */
async function request(url, opts = {}) {
  const retries = opts.retries ?? 3;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchOnce(url, opts);
      const text = await res.text();
      if (res.status >= 500 || res.status === 429) {
        throw new HttpError(`HTTP ${res.status}`, res.status, url);
      }
      return { status: res.status, headers: res.headers, text };
    } catch (err) {
      lastErr = err;
      if (opts.signal?.aborted) throw err;
      if (attempt < retries) await sleep(400 * Math.pow(2, attempt) + Math.random() * 200);
    }
  }
  throw lastErr;
}

async function getJSON(url, opts = {}) {
  const { text, status, headers } = await request(url, opts);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(`返回内容不是 JSON（HTTP ${status}）: ${text.slice(0, 120)}`, status, url);
  }
}

async function getText(url, opts = {}) {
  const { text } = await request(url, opts);
  return text;
}

/**
 * 下载二进制到文件，返回 { bytes, contentType }。
 */
async function download(url, filePath, opts = {}) {
  const res = await fetchOnce(url, { ...opts, timeout: opts.timeout ?? 60000 });
  if (!res.ok) throw new HttpError(`下载失败 HTTP ${res.status}`, res.status, url);
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.part`;
  const totalBytes = Number(res.headers.get('content-length') || 0);
  let received = 0;
  let lastEmit = 0;
  const stream = Readable.fromWeb(res.body);
  stream.on('data', (chunk) => {
    received += chunk.length;
    const now = Date.now();
    if (opts.onProgress && (now - lastEmit >= 400 || (totalBytes > 0 && received >= totalBytes))) {
      lastEmit = now;
      try {
        opts.onProgress({ received, total: totalBytes });
      } catch {}
    }
  });
  await pipeline(stream, fs.createWriteStream(tmp));
  await fs.promises.rename(tmp, filePath);
  const stat = await fs.promises.stat(filePath);
  return { bytes: stat.size, contentType: res.headers.get('content-type') || '', totalBytes };
}

module.exports = { request, getJSON, getText, download, sizeOf, HttpError, UA, sleep };

/**
 * 用 HEAD 拿文件大小（拿不到返回 0），用于在下载视频前提示体积。
 */
async function sizeOf(url, timeout = 15000) {
  try {
    const res = await fetchOnce(url, { method: 'HEAD', timeout });
    const len = Number(res.headers.get('content-length') || 0);
    return Number.isFinite(len) ? len : 0;
  } catch {
    return 0;
  }
}
