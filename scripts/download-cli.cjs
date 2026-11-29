'use strict';
const path = require('node:path');
const store = require('../electron/services/store');
const { getGame } = require('../electron/services/games');
const { fetchDetail } = require('../electron/services/content');
const { saveArticle } = require('../electron/services/downloader');
const { htmlToMarkdown } = require('../electron/services/html2md');

const root = path.join(__dirname, '..');
store.init(path.join(root, 'userdata'), root);

(async () => {
  const settings = { ...store.getSettings() };
  const cases = [
    ['ys', (items) => items.find((i) => i.cats.includes('资讯'))],
    ['ys', (items) => items.find((i) => i.kind === 'manga')],
    ['bh2', (items) => items[0]],
    ['wd', (items) => items[0]],
  ];
  for (const [gid, pick] of cases) {
    const game = getGame(gid);
    if (!game) continue;
    const items = store.loadCache(gid).items;
    const item = pick(items);
    if (!item) {
      console.log(`[${gid}] no item`);
      continue;
    }
    const t0 = Date.now();
    try {
      const detail = await fetchDetail(game, item, undefined);
      const saved = await saveArticle({ game, item, detail, settings, onProgress: () => {} });
      console.log(`[${gid}] saved "${item.title}" -> ${path.relative(root, saved.dir)} images=${saved.images} ms=${Date.now() - t0} html=${detail.html.length}`);
      const md = htmlToMarkdown(detail.html, { resolveImage: (u) => u });
      console.log('   md head:', md.replace(/\s+/g, ' ').slice(0, 120));
    } catch (err) {
      console.log(`[${gid}] FAILED ${err.message}`);
    }
  }
})();
