'use strict';
// 命令行预同步：node scripts/sync-cli.cjs ys bh3 ...
const path = require('node:path');
const store = require('../electron/services/store');
const { getGame, GAMES } = require('../electron/services/games');
const { syncGame } = require('../electron/services/content');

const root = path.join(__dirname, '..');
store.init(path.join(root, 'userdata'), root);

(async () => {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : GAMES.filter((g) => g.kind !== 'none').map((g) => g.id);
  for (const id of ids) {
    const game = getGame(id);
    if (!game || game.kind === 'none') {
      console.log('skip', id);
      continue;
    }
    const t0 = Date.now();
    process.stdout.write(`sync ${id} ... `);
    try {
      const { items } = await syncGame(game, {
        pageSize: 100,
        concurrency: 4,
        onProgress: (p) => {
          if (p.done % 10 === 0) process.stdout.write(`\r sync ${id} ${p.phase} ${p.done}/${p.total}   `);
        },
      });
      store.saveCache(id, { syncedAt: Date.now(), items });
      console.log(`\r sync ${id} done: ${items.length} items in ${((Date.now() - t0) / 1000).toFixed(1)}s          `);
    } catch (err) {
      console.log(`\r sync ${id} FAILED: ${err.message}`);
    }
  }
})();
