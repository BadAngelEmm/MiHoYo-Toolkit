'use strict';
const path = require('node:path');
const store = require('../electron/services/store');
const { getGame } = require('../electron/services/games');
const { fetchDetail } = require('../electron/services/content');

const root = path.join(__dirname, '..');
store.init(path.join(root, 'userdata'), root);

function mediaOf(html) {
  const images = [];
  const videos = [];
  for (const m of html.matchAll(/<img[^>]+src\s*=\s*["']([^"']+)["']/gi)) images.push(m[1]);
  for (const m of html.matchAll(/<(?:video|source)[^>]+src\s*=\s*["']([^"']+)["']/gi)) videos.push(m[1]);
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>]+\.(?:mp4|webm|mov)(?:\?[^\s"'<>]*)?/gi)) videos.push(m[0]);
  return { images: [...new Set(images)], videos: [...new Set(videos)] };
}

(async () => {
  for (const gid of ['sr', 'zzz', 'ys', 'bh3']) {
    const game = getGame(gid);
    const items = store.loadCache(gid).items;
    const candidates = items.filter((i) => /PV|EP|动画|短片|音乐|MV|视频/i.test(i.title)).slice(0, 4);
    console.log(`\n### ${gid} candidates ${candidates.length}`);
    for (const item of candidates) {
      try {
        const d = await fetchDetail(game, item, undefined);
        const m = mediaOf(d.html);
        console.log(`- ${item.title.slice(0, 40)} | imgs=${m.images.length} videos=${m.videos.length} htmlLen=${d.html.length}`);
        if (m.videos.length) console.log('   video:', m.videos.slice(0, 2).join(' , '));
      } catch (e) {
        console.log('  ERR', item.title, e.message);
      }
    }
  }
})();
