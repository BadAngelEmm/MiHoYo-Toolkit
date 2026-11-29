'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { download } = require('./fetcher');
const { htmlToMarkdown } = require('./html2md');

const EXT_BY_TYPE = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

function sanitizeName(name, max = 70) {
  let s = String(name || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  if (!s) s = '未命名';
  if (s.length > max) s = s.slice(0, max).trim();
  return s;
}

function datePrefix(dateStr) {
  const m = String(dateStr || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '0000-00-00';
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function uniqueDir(baseDir, name) {
  let dir = path.join(baseDir, name);
  let i = 2;
  while (fs.existsSync(dir)) {
    dir = path.join(baseDir, `${name} (${i})`);
    i++;
  }
  return dir;
}

function collectImageUrls(html) {
  const urls = [];
  const re = /<img[^>]+src\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) urls.push(m[1]);
  return urls;
}

function collectVideoUrls(html) {
  const urls = [];
  const re = /<(?:video|source)[^>]+src\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) urls.push(m[1]);
  return urls;
}

function extFromUrl(url, contentType) {
  const fromType = EXT_BY_TYPE[String(contentType || '').split(';')[0].trim()];
  if (fromType) return fromType;
  try {
    const p = new URL(url).pathname;
    const m = p.match(/\.(png|jpe?g|webp|gif|mp4|webm)$/i);
    if (m) return '.' + m[1].toLowerCase().replace('jpeg', 'jpg');
  } catch {}
  return '.bin';
}

function isRemote(u) {
  return /^https?:\/\//i.test(u);
}

const SITE_CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0; padding: 32px 20px 64px;
  font-family: "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif;
  font-size: 15px; line-height: 1.75;
  color: #1b1b1f; background: #f6f6f8;
}
article { max-width: 820px; margin: 0 auto; background: #fff; border-radius: 14px; padding: 40px 44px;
  box-shadow: 0 2px 18px rgba(0,0,0,.06); }
h1.title { font-size: 26px; line-height: 1.4; margin: 0 0 8px; }
.meta { color: #6b6b73; font-size: 13px; margin-bottom: 28px; display: flex; gap: 12px; flex-wrap: wrap; }
.meta a { color: inherit; }
img, video { max-width: 100%; height: auto; border-radius: 8px; display: block; margin: 14px auto; }
p { margin: 0 0 14px; white-space: pre-wrap; }
a { color: #0b6fc2; }
blockquote { margin: 14px 0; padding: 8px 16px; border-left: 3px solid #c9a063; background: #faf7f0; }
table { border-collapse: collapse; width: 100%; }
td, th { border: 1px solid #e3e3e8; padding: 6px 10px; }
@media (prefers-color-scheme: dark) {
  body { background: #1a1a1e; color: #e8e8ee; }
  article { background: #242429; box-shadow: none; }
  .meta { color: #a0a0ab; }
  a { color: #7cb8ff; }
  blockquote { background: #2b2b31; border-color: #c9a063; }
  td, th { border-color: #3a3a42; }
}
@media (max-width: 640px) { article { padding: 24px 18px; } }
`;

function buildHtmlDocument({ title, metaLine, html, sourceUrl }) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${SITE_CSS}</style></head>
<body><article>
<h1 class="title">${escapeHtml(title)}</h1>
<div class="meta"><span>${escapeHtml(metaLine)}</span>${sourceUrl ? `<a href="${escapeAttr(sourceUrl)}" target="_blank" rel="noreferrer">官网原文</a>` : ''}</div>
${html}
</article></body></html>`;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;');
}

/**
 * 归档一篇文章。
 */
async function saveArticle({ game, item, detail, settings, signal, onProgress }) {
  const safeTitle = sanitizeName(item.title);
  const folderName = `${datePrefix(item.date)}_${safeTitle}`;
  const root = path.join(settings.downloadDir, sanitizeName(game.name, 30));
  let dir = path.join(root, folderName);
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    // 同一篇文章重复下载时覆盖原目录，避免堆积「(2)」「(3)」
    if (String(meta.id) !== String(item.id)) dir = uniqueDir(root, folderName);
  } catch {
    if (fs.existsSync(dir)) dir = uniqueDir(root, folderName);
  }
  fs.mkdirSync(dir, { recursive: true });

  let html = detail.html || '';
  const candidates = [...collectImageUrls(html), ...(detail.images || [])];
  if (detail.cover && !(detail.images || []).includes(detail.cover)) candidates.push(detail.cover);
  const imgUrls = [...new Set(candidates.filter(Boolean).filter(isRemote))];
  const imgMap = new Map();
  let done = 0;
  onProgress?.({ stage: 'images', done: 0, total: imgUrls.length });

  const imageDir = path.join(dir, 'images');
  const limit = 3;
  const queue = [...imgUrls];
  let downloadedBytes = 0;
  const workers = new Array(Math.min(limit, Math.max(1, queue.length))).fill(0).map(async () => {
    while (queue.length) {
      if (signal?.aborted) throw new Error('已取消');
      const url = queue.shift();
      const idx = imgUrls.indexOf(url) + 1;
      try {
        await fs.promises.mkdir(imageDir, { recursive: true });
        const tmpName = `img_${String(idx).padStart(3, '0')}`;
        const guess = extFromUrl(url, '');
        const file = path.join(imageDir, tmpName + guess);
        const res = await download(url, file, { signal, timeout: 60000 });
        const ext = extFromUrl(url, res.contentType);
        const finalFile = path.join(imageDir, tmpName + ext);
        if (finalFile !== file) await fs.promises.rename(file, finalFile);
        imgMap.set(url, `images/${tmpName}${ext}`);
        downloadedBytes += res.bytes;
      } catch (err) {
        // 单张图片失败不影响整篇
      }
      done++;
      onProgress?.({ stage: 'images', done, total: imgUrls.length, bytes: downloadedBytes });
    }
  });
  await Promise.all(workers);

  // 图片视频地址替换为本地相对路径
  for (const [remote, local] of imgMap) {
    html = html.split(remote).join(local);
  }
  html = html.replace(/(src|href)=(["'])images\//gi, '$1=$2images/');

  const md0 = htmlToMarkdown(html, { resolveImage: (u) => imgMap.get(u) || u });
  let md = md0;
  if (!md.trim() && imgMap.size) {
    md = [...imgMap.values()].map((local, i) => `![第 ${i + 1} 页](${local})`).join('\n\n');
  }

  // 正文没有图片时，把封面补在开头，离线 HTML 不至于空着
  let bodyHtml = html;
  const localImages = [...imgMap.values()];
  if (!/<img/i.test(bodyHtml)) {
    if (localImages.length) {
      bodyHtml =
        localImages.map((p) => `<p style="text-align:center"><img src="${p}" alt=""></p>`).join('\n') + bodyHtml;
    } else if (detail.cover) {
      bodyHtml = `<p style="text-align:center"><img src="${detail.cover}" alt=""></p>` + bodyHtml;
    }
  }
  if (!md.trim() && bodyHtml.trim() === '' && detail.cover && !imgMap.size) {
    md = `![封面](${detail.cover})`;
  }

  const metaLine = [game.name, item.date, (item.cats || []).join(' / ')].filter(Boolean).join(' · ');
  const sourceUrl = detail.url || '';

  const doc = buildHtmlDocument({ title: item.title, metaLine, html: bodyHtml, sourceUrl });
  await fs.promises.writeFile(path.join(dir, 'content.html'), doc, 'utf8');

  const mdText = `# ${item.title}\n\n> ${metaLine}${sourceUrl ? `\n> 原文：${sourceUrl}` : ''}\n\n${md}\n`;
  await fs.promises.writeFile(path.join(dir, 'content.md'), mdText, 'utf8');

  const meta = {
    id: item.id,
    gameId: game.id,
    game: game.name,
    title: item.title,
    date: item.date,
    cats: item.cats,
    url: sourceUrl,
    downloadedAt: new Date().toISOString(),
    images: imgMap.size,
  };
  await fs.promises.writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

  return { dir, images: imgMap.size, meta, bytes: downloadedBytes };
}

module.exports = { saveArticle, sanitizeName, datePrefix };
