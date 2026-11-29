'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { download } = require('./fetcher');
const { sanitizeName, datePrefix } = require('./downloader');

function isRemote(u) {
  return typeof u === 'string' && /^https?:\/\//i.test(u);
}

/**
 * 从正文 HTML 里收集图片与视频地址（排除视频封面快照这类派生图）。
 */
function collectMedia(detail) {
  const html = String(detail?.html || '');
  const images = new Set();
  const videos = new Set();

  for (const m of html.matchAll(/<img[^>]+src\s*=\s*["']([^"']+)["']/gi)) {
    if (!/video\/snapshot/i.test(m[1])) images.add(m[1]);
  }
  for (const m of html.matchAll(/<(?:video|source)[^>]+src\s*=\s*["']([^"']+)["']/gi)) {
    if (!/video\/snapshot/i.test(m[1])) videos.add(m[1]);
  }
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>]+?\.(?:mp4|webm|mov|m4v)(?=["'\s<>]|$)/gi)) {
    if (!/video\/snapshot/i.test(m[0])) videos.add(m[0]);
  }
  if (Array.isArray(detail?.images)) {
    for (const u of detail.images) if (isRemote(u)) images.add(u);
  }
  if (isRemote(detail?.cover)) images.add(detail.cover);

  return {
    images: [...images].filter(isRemote),
    videos: [...videos].filter(isRemote),
  };
}

function extOf(url, fallback) {
  try {
    const p = new URL(url).pathname;
    const m = p.match(/\.([a-z0-9]{2,5})$/i);
    if (m) return '.' + m[1].toLowerCase().replace('jpeg', 'jpg');
  } catch {}
  return fallback;
}

const EXT_BY_TYPE = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

function extFromType(ct) {
  const key = String(ct || '').split(';')[0].trim().toLowerCase();
  return EXT_BY_TYPE[key] || '';
}

function uniqueFile(dir, base, ext) {
  let file = path.join(dir, `${base}${ext}`);
  let i = 2;
  while (fs.existsSync(file)) file = path.join(dir, `${base}-${i++}${ext}`);
  return file;
}

/**
 * 只下载某篇内容里的图片 / 视频。
 * 所有游戏的媒体统一放在 <downloads>/<game>/媒体/{images,videos,logs}，
 * 文件名带 日期_标题，避免批量下载后文件散落在不同文件夹。
 */
async function saveMedia({ game, item, detail, settings, types, signal, onProgress }) {
  const media = collectMedia(detail);
  const wantImages = types.includes('image');
  const wantVideos = types.includes('video');
  const images = wantImages ? media.images : [];
  const videos = wantVideos ? media.videos : [];
  if (!images.length && !videos.length) {
    const wanted = [wantImages ? '图片' : '', wantVideos ? '视频' : ''].filter(Boolean).join(' / ');
    return { skipped: true, reason: `这篇内容里没有${wanted}` };
  }

  const mediaRoot = path.join(settings.downloadDir, sanitizeName(game.name, 30), '媒体');
  const imageDir = path.join(mediaRoot, 'images');
  const videoDir = path.join(mediaRoot, 'videos');
  const logDir = path.join(mediaRoot, 'logs');
  fs.mkdirSync(imageDir, { recursive: true });
  if (videos.length) fs.mkdirSync(videoDir, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });

  const base = `${datePrefix(item.date)}_${sanitizeName(item.title, 40)}`;
  const total = images.length + videos.length;
  let done = 0;
  let bytes = 0;
  const records = { images: [], videos: [] };
  let imgSeq = 0;
  let vidSeq = 0;

  const downloadOne = async (url, kind) => {
    const isImage = kind === 'image';
    const seq = isImage ? ++imgSeq : ++vidSeq;
    const guessedExt = extOf(url, isImage ? '.jpg' : '.mp4');
    const suffix = total > 1 ? `_${String(seq).padStart(2, '0')}` : '';
    const dir = isImage ? imageDir : videoDir;
    // 先下到临时文件，按服务端返回的 content-type 定扩展名，避免扩展名不符导致“图片打不开”
    const tmp = path.join(dir, `.dl_${item.id}_${Date.now()}_${seq}`);
    try {
      const res = await download(url, tmp, {
        signal,
        timeout: isImage ? 60000 : 30 * 60 * 1000,
        onProgress: (p) =>
          onProgress?.({
            stage: isImage ? '图片' : '视频',
            done,
            total,
            bytes: p.received,
            bytesTotal: p.total,
            kind: isImage ? 'image' : 'video',
            fileIndex: seq,
          }),
      });
      const ext = extFromType(res.contentType) || guessedExt;
      const file = uniqueFile(dir, `${base}${suffix}`, ext);
      fs.renameSync(tmp, file);
      bytes += res.bytes;
      records[isImage ? 'images' : 'videos'].push({
        url,
        file: path.relative(mediaRoot, file).replace(/\\/g, '/'),
        bytes: res.bytes,
      });
    } catch (err) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {}
      records[isImage ? 'images' : 'videos'].push({ url, file: null, error: err.message });
    } finally {
      done++;
      onProgress?.({ stage: isImage ? '图片' : '视频', done, total });
    }
  };

  // 图片 3 并发
  const imageQueue = [...images];
  await Promise.all(
    new Array(Math.min(3, imageQueue.length || 1)).fill(0).map(async () => {
      while (imageQueue.length) {
        if (signal?.aborted) throw new Error('已取消');
        await downloadOne(imageQueue.shift(), 'image');
      }
    }),
  );

  // 视频顺序下载，避免占满带宽
  for (const url of videos) {
    if (signal?.aborted) throw new Error('已取消');
    await downloadOne(url, 'video');
  }

  const okImages = records.images.filter((r) => r.file).length;
  const okVideos = records.videos.filter((r) => r.file).length;

  const meta = {
    id: item.id,
    gameId: game.id,
    game: game.name,
    title: item.title,
    date: item.date,
    url: detail.url || '',
    savedAt: new Date().toISOString(),
    images: records.images,
    videos: records.videos,
  };
  fs.writeFileSync(path.join(logDir, `${base}.json`), JSON.stringify(meta, null, 2), 'utf8');

  if (!okImages && !okVideos) {
    throw new Error('媒体下载全部失败，请检查网络后重试');
  }

  return { dir: mediaRoot, images: okImages, videos: okVideos, bytes };
}

module.exports = { collectMedia, saveMedia };
