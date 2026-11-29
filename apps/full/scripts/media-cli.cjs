'use strict';
const path = require('node:path');
const store = require('../electron/services/store');
const { getGame } = require('../electron/services/games');
const { fetchDetail } = require('../electron/services/content');
const { saveMedia, collectMedia } = require('../electron/services/media');

const root = path.join(__dirname, '..');
store.init(path.join(root, 'userdata'), root);

(async () => {
  const settings = { ...store.getSettings(), downloadDir: path.join(root, 'data', 'downloads') };
  const cases = [
    ['sr', /EP：「无中生有」/],
    ['sr', /动画短片/],
    ['zzz', /代理人档案/],
  ];
  for (const [gid, re] of cases) {
    const game = getGame(gid);
    const items = store.loadCache(gid).items;
    const item = items.find((i) => re.test(i.title));
    if (!item) {
      console.log('no item', gid, re);
      continue;
    }
    const detail = await fetchDetail(game, item, undefined);
    const m = collectMedia(detail);
    console.log(`\n${gid} "${item.title}" images=${m.images.length} videos=${m.videos.length}`);
    for (const url of m.videos.slice(0, 2)) console.log('  video', url);
    try {
      const saved = await saveMedia({
        game,
        item,
        detail,
        settings,
        types: ['image', 'video'],
        onProgress: (p) => process.stdout.write(`\r  ${p.stage} ${p.done}/${p.total}   `),
      });
      console.log(`\n  saved -> ${path.relative(root, saved.dir)} imgs=${saved.images} vids=${saved.videos} bytes=${(saved.bytes / 1024 / 1024).toFixed(1)}MB`);
    } catch (err) {
      console.log('\n  FAILED', err.message);
    }
  }
})();
