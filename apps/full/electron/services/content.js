'use strict';

const { getJSON, request, sleep } = require('./fetcher');

/* ------------------------------------------------------------------ */
/* 工具函数                                                             */
/* ------------------------------------------------------------------ */

function parseExt(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function cleanText(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTs(s) {
  if (!s) return 0;
  const t = Date.parse(String(s).replace(' ', 'T'));
  return Number.isFinite(t) ? t : 0;
}

function isImageUrl(u) {
  return typeof u === 'string' && /^https?:\/\/.+\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(u);
}

function collectUrls(value, out, depth = 0) {
  if (depth > 4 || value == null) return;
  if (typeof value === 'string') {
    if (isImageUrl(value)) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectUrls(v, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    if (typeof value.url === 'string' && isImageUrl(value.url)) out.push(value.url);
    for (const [k, v] of Object.entries(value)) {
      if (['name', 'url', 'status', 'uid'].includes(k)) continue;
      collectUrls(v, out, depth + 1);
    }
  }
}

function firstImgInHtml(html) {
  const m = String(html || '').match(/<img[^>]+src=["']([^"']+)["']/i);
  return m ? m[1] : null;
}

function pickCover(item, ext) {
  const preferredKeys = ['news-poster', 'news-banner', 'news_cover', 'cover', 'banner', 'banner_src_url'];
  for (const k of preferredKeys) {
    const v = ext[k];
    if (typeof v === 'string' && isImageUrl(v)) return v;
    const arr = [];
    collectUrls(v, arr);
    if (arr.length) return arr[0];
  }
  const urls = [];
  collectUrls(ext, urls);
  if (urls.length) return urls[0];
  return firstImgInHtml(item.sContent) || null;
}

/* ------------------------------------------------------------------ */
/* content_v2 渠道 → 分类                                                */
/* ------------------------------------------------------------------ */

const CATEGORY_RULES = {
  ys: (raw) => {
    const ch = (raw.sChanId || []).map(String);
    if (ch.includes('725')) return '漫画';
    if (ch.includes('721')) return '公告';
    return '资讯';
  },
  bh3: (raw) => {
    const ch = (raw.sChanId || []).map(String);
    if (ch.includes('695')) return '公告';
    if (ch.includes('696')) return '活动';
    if (ch.includes('697')) return '补给';
    return '资讯';
  },
  sr: (raw) => cleanText(raw.sCategoryName) || '资讯',
  zzz: (raw) => {
    const ch = (raw.sChanId || []).map(String);
    return ch.includes('279') ? '公告' : '资讯';
  },
  wd: (raw) => {
    const ch = (raw.sChanId || []).map(String);
    if (ch.includes('51')) return '公告';
    if (ch.includes('52')) return '活动';
    if (ch.includes('50')) return '新闻';
    return '资讯';
  },
  planet: (raw) => {
    const ch = (raw.sChanId || []).map(String);
    if (ch.includes('1264')) return '公告';
    if (ch.includes('1263')) return '活动';
    if (ch.includes('1265')) return '新闻';
    return '资讯';
  },
  nodusfall: () => '新闻',
};

function normalizeItem(game, raw, categoryHint) {
  const ext = parseExt(raw.sExt);
  const cats = new Set();
  if (categoryHint) cats.add(categoryHint);
  const derived = CATEGORY_RULES[game.id]?.(raw);
  if (derived) cats.add(derived);
  if (!cats.size) cats.add('资讯');
  return {
    id: String(raw.iInfoId),
    title: cleanText(raw.sTitle),
    intro: cleanText(raw.sIntro).slice(0, 240),
    date: raw.dtStartTime || raw.dtCreateTime || '',
    ts: toTs(raw.dtCreateTime) || toTs(raw.dtStartTime),
    cats: [...cats],
    cover: pickCover(raw, ext),
    kind: [...cats].includes('漫画') ? 'manga' : 'article',
    channels: (raw.sChanId || []).map(String),
  };
}

/* ------------------------------------------------------------------ */
/* HTML 清理                                                            */
/* ------------------------------------------------------------------ */

const ALLOWED_TAGS = null; // 允许全部，仅剔除危险内容

function sanitizeHtml(html) {
  let s = String(html || '');
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, '');
  s = s.replace(/<(iframe|object|embed|form|input|button|meta|link)[\s\S]*?>/gi, '');
  s = s.replace(/<\/?(iframe|object|embed|form|input|button|meta|link)[^>]*>/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/javascript:/gi, '');
  s = s.replace(/(src|href)\s*=\s*(["'])\/\//gi, '$1=$2https://');
  s = s.replace(/(src|href)\s*=\s*(["'])(?!https?:|data:|#|mailto:|\/|\.)/gi, '$1=$2https://');
  return s;
}

function absolutize(src, base) {
  if (!src) return src;
  if (/^(https?:|data:|file:)/i.test(src)) return src;
  if (src.startsWith('//')) return 'https:' + src;
  try {
    return new URL(src, base).href;
  } catch {
    return src;
  }
}

function sanitizeAndAbsolutize(html, base) {
  let s = sanitizeHtml(html);
  s = s.replace(/<video\b(?![^>]*\bcontrols\b)/gi, '<video controls');
  s = s.replace(/(src|href)=(["'])(\/\/[^"']+)/gi, '$1=$2https:$3');
  s = s.replace(/(src|href)=(["'])(\/[^/"'][^"']*)/gi, (m, attr, q, p) => {
    try {
      return `${attr}=${q}${new URL(p, base).href}`;
    } catch {
      return m;
    }
  });
  return s;
}

/* ------------------------------------------------------------------ */
/* content_v2 适配                                                      */
/* ------------------------------------------------------------------ */

function contentBase(game) {
  return `${game.api.base}/app/${game.api.appId}`;
}

async function fetchContentPage(game, channel, page, pageSize, signal) {
  const url =
    `${contentBase(game)}/getContentList?iPage=${page}&iPageSize=${pageSize}` +
    `&sLangKey=zh-cn&iChanId=${channel}&iOrder=0`;
  const data = await getJSON(url, { signal, retries: 3 });
  if (!data || data.retcode !== 0) {
    throw new Error(`接口返回错误：${data?.message || data?.retcode || '未知'}`);
  }
  return { total: Number(data.data?.iTotal || 0), list: data.data?.list || [] };
}

async function fetchContentDetail(game, item, signal) {
  const channel = (item.channels && item.channels[0]) || game.api.mainChannel;
  const url =
    `${contentBase(game)}/getContent?iInfoId=${encodeURIComponent(item.id)}` +
    `&iChanId=${channel}&sLangKey=zh-cn&iAround=0`;
  const data = await getJSON(url, { signal, retries: 3 });
  if (!data || data.retcode !== 0) {
    throw new Error(`详情接口返回错误：${data?.message || data?.retcode || '未知'}`);
  }
  const d = data.data || {};
  const ext = parseExt(d.sExt);
  const images = [];
  if (item.kind === 'manga') {
    const urls = [];
    collectUrls(ext, urls);
    const seen = new Set();
    for (const u of urls) {
      if (!seen.has(u)) {
        seen.add(u);
        images.push(u);
      }
    }
  }
  const html = sanitizeAndAbsolutize(d.sContent || '', game.site);
  return {
    id: item.id,
    title: cleanText(d.sTitle) || item.title,
    intro: cleanText(d.sIntro),
    date: d.dtStartTime || item.date,
    ts: toTs(d.dtCreateTime) || item.ts,
    html,
    images,
    ext,
    cover: pickCover(d, ext) || item.cover,
    url: game.detailUrl ? game.detailUrl(item.id, item) : game.site,
    fetchedAt: Date.now(),
  };
}

/* ------------------------------------------------------------------ */
/* 崩坏学园2 适配                                                       */
/* ------------------------------------------------------------------ */

const BH2_CATS = [
  ['new', '最新公告'],
  ['version', '版本信息'],
  ['gach', '祈愿信息'],
  ['event', '活动介绍'],
];

async function fetchBh2List(signal) {
  const { text } = await request('https://www.benghuai.com/news/getNotice', {
    method: 'POST',
    signal,
    retries: 3,
    headers: { Referer: 'https://www.benghuai.com/news/' },
  });
  const data = JSON.parse(text);
  const payload = data?.data || {};
  const items = [];
  for (const [key, cat] of BH2_CATS) {
    for (const raw of payload[key] || []) {
      items.push({
        id: String(raw.id),
        title: cleanText(raw.title),
        intro: '',
        date: raw.time || '',
        ts: toTs(raw.time),
        cats: [cat],
        cover: null,
        kind: 'article',
        channels: [key],
      });
    }
  }
  return items;
}

async function fetchBh2Detail(item, signal) {
  const { text } = await request(
    `https://www.benghuai.com/news/getNoticeByID?id=${encodeURIComponent(item.id)}`,
    { method: 'POST', signal, retries: 3, headers: { Referer: 'https://www.benghuai.com/news/' } },
  );
  const data = JSON.parse(text)?.data || {};
  return {
    id: item.id,
    title: cleanText(data.title) || item.title,
    intro: item.intro,
    date: data.time || item.date,
    ts: toTs(data.time) || item.ts,
    html: sanitizeAndAbsolutize(data.text || '', 'https://www.benghuai.com/'),
    images: [],
    ext: {},
    cover: data.banner_src_url || item.cover,
    url: `https://www.benghuai.com/news/?para=1_${item.id}`,
    fetchedAt: Date.now(),
  };
}

/* ------------------------------------------------------------------ */
/* 视频候选：标题里出现这些词才值得去拉详情核实                          */
/* ------------------------------------------------------------------ */

const VIDEO_HINT_RE =
  /(?:^|[^A-Za-z])(?:PV|EP|MV|CM)(?![A-Za-z])|短片|动画|视频|音乐|主题曲|印象曲|实录|演示|预告|宣传片|幕后|演唱会|录播|直播回放|角色展示|版本前瞻/i;

function isVideoCandidate(title) {
  return VIDEO_HINT_RE.test(String(title || ''));
}

/* ------------------------------------------------------------------ */
/* 对外接口                                                             */
/* ------------------------------------------------------------------ */

async function fetchDetail(game, item, signal) {
  if (game.kind === 'content-v2') return fetchContentDetail(game, item, signal);
  if (game.kind === 'bh2') return fetchBh2Detail(item, signal);
  throw new Error('该游戏暂无可用的资讯接口');
}

/**
 * 同步一个游戏的全部索引（主渠道 + 附加渠道）。
 * @param {object} game
 * @param {{signal?:AbortSignal, pageSize?:number, concurrency?:number,
 *          onProgress?:(p:{gameId:string,done:number,total:number,phase:string})=>void}} opts
 */
async function syncGame(game, opts = {}) {
  const { signal, pageSize = 100, concurrency = 4, onProgress } = opts;
  const map = new Map();

  if (game.kind === 'bh2') {
    onProgress?.({ gameId: game.id, done: 0, total: 1, phase: '拉取公告列表' });
    const list = await fetchBh2List(signal);
    for (const it of list) {
      const old = map.get(it.id);
      if (old) {
        old.cats = [...new Set([...old.cats, ...it.cats])];
      } else {
        map.set(it.id, it);
      }
    }
    onProgress?.({ gameId: game.id, done: 1, total: 1, phase: '完成' });
  } else if (game.kind === 'content-v2') {
    const feeds = [
      { channel: game.api.mainChannel, category: null },
      ...(game.api.extraFeeds || []),
    ];
    // 先取主渠道第一页，拿到总数
    const first = await fetchContentPage(game, game.api.mainChannel, 1, pageSize, signal);
    const total = first.total;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    let done = 0;
    const absorb = (raws, hint) => {
      for (const raw of raws) {
        const it = normalizeItem(game, raw, hint);
        const old = map.get(it.id);
        if (old) {
          old.cats = [...new Set([...old.cats, ...it.cats])];
          old.kind = old.cats.includes('漫画') ? 'manga' : old.kind;
          if (!old.cover && it.cover) old.cover = it.cover;
        } else {
          map.set(it.id, it);
        }
      }
    };
    absorb(first.list, null);
    done = 1;
    onProgress?.({ gameId: game.id, done, total: pages + (game.api.extraFeeds?.length || 0), phase: '同步列表' });

    let nextPage = 2;
    const workers = new Array(Math.min(concurrency, Math.max(1, pages - 1))).fill(0).map(async () => {
      while (nextPage <= pages) {
        if (signal?.aborted) throw new Error('已取消');
        const p = nextPage++;
        try {
          const { list } = await fetchContentPage(game, game.api.mainChannel, p, pageSize, signal);
          absorb(list, null);
        } catch (err) {
          if (signal?.aborted) throw err;
          // 单页失败重试一次
          await sleep(600);
          const { list } = await fetchContentPage(game, game.api.mainChannel, p, pageSize, signal);
          absorb(list, null);
        }
        done++;
        onProgress?.({
          gameId: game.id,
          done,
          total: pages + (game.api.extraFeeds?.length || 0),
          phase: `同步列表 ${p}/${pages}`,
        });
      }
    });
    await Promise.all(workers);

    for (const feed of game.api.extraFeeds || []) {
      if (signal?.aborted) throw new Error('已取消');
      const res = await fetchContentPage(game, feed.channel, 1, 200, signal);
      absorb(res.list, feed.category);
      done++;
      onProgress?.({ gameId: game.id, done, total: pages + 1, phase: `同步「${feed.category}」` });
    }
  } else {
    return { items: [], total: 0 };
  }

  const items = [...map.values()].sort((a, b) => b.ts - a.ts || (a.id < b.id ? 1 : -1));
  return { items, total: items.length };
}

module.exports = {
  syncGame,
  fetchDetail,
  sanitizeHtml,
  sanitizeAndAbsolutize,
  cleanText,
  toTs,
  pickCover,
  parseExt,
  contentBase,
  fetchContentPage,
  isVideoCandidate,
};
