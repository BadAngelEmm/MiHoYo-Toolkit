'use strict';

/**
 * 游戏站点与数据源配置。
 * 顺序 = 侧边栏顺序（按公测/首爆时间）。
 * kind:
 *  - 'content-v2' 米哈游内容平台 content_v2_user
 *  - 'bh2'        崩坏学园2 官网老接口
 *  - 'none'       官网暂无可用资讯接口，仅提供官网入口
 */
const GAMES = [
  {
    id: 'bh2',
    name: '崩坏学园2',
    short: '崩坏学园2',
    en: 'Honkai Gakuen 2',
    tagline: '少女们超越「命运」的决意之歌',
    site: 'https://www.benghuai.com/index/',
    newsPage: 'https://www.benghuai.com/news/',
    accent: '#F27BA6',
    accent2: '#7ED0E8',
    motif: 'gakuen',
    kind: 'bh2',
    detailUrl: (id) => `https://www.benghuai.com/news/?para=1_${id}`,
  },
  {
    id: 'bh3',
    name: '崩坏3',
    short: '崩坏3',
    en: 'Honkai Impact 3rd',
    tagline: '为世界上所有的美好而战',
    site: 'https://bh3.mihoyo.com/main',
    newsPage: 'https://bh3.mihoyo.com/main/news',
    accent: '#4FA3E3',
    accent2: '#8B7BF0',
    motif: 'valkyrie',
    kind: 'content-v2',
    api: {
      base: 'https://act-api-takumi-static.mihoyo.com/content_v2_user',
      appId: 'b9d5f96cd69047eb',
      mainChannel: 693,
      extraFeeds: [
        { channel: 705, category: '角色档案' },
        { channel: 703, category: '圣痕' },
      ],
    },
    // 崩3 的详情页：/news/<channel>/<id>，频道用聚合频道 693
    detailUrl: (id) => `https://bh3.mihoyo.com/news/693/${id}`,
  },
  {
    id: 'wd',
    name: '未定事件簿',
    short: '未定事件簿',
    en: 'Tears of Themis',
    tagline: '你是我心动的唯一真相',
    site: 'https://wd.mihoyo.com/main',
    newsPage: 'https://wd.mihoyo.com/main',
    accent: '#B0556B',
    accent2: '#E4C08B',
    motif: 'themis',
    kind: 'content-v2',
    api: {
      base: 'https://wd.mihoyo.com/content_v2',
      appId: '15',
      mainChannel: 49,
      extraFeeds: [],
    },
    detailUrl: (id) => `https://wd.mihoyo.com/information/detail/${id}`,
  },
  {
    id: 'ys',
    name: '原神',
    short: '原神',
    en: 'Genshin Impact',
    tagline: '踏入充满冒险的神奇世界',
    site: 'https://ys.mihoyo.com/main/',
    newsPage: 'https://ys.mihoyo.com/main/news',
    accent: '#C9A063',
    accent2: '#3E7F8F',
    motif: 'anemo',
    kind: 'content-v2',
    api: {
      base: 'https://act-api-takumi-static.mihoyo.com/content_v2_user',
      appId: '16471662a82d418a',
      mainChannel: 719,
      extraFeeds: [{ channel: 725, category: '漫画', special: 'manga' }],
    },
    detailUrl: (id) => `https://ys.mihoyo.com/main/news/detail/${id}`,
  },
  {
    id: 'sr',
    name: '崩坏：星穹铁道',
    short: '崩坏：星穹铁道',
    en: 'Honkai: Star Rail',
    tagline: '愿此行，终抵群星',
    site: 'https://sr.mihoyo.com/main',
    newsPage: 'https://sr.mihoyo.com/main/news',
    accent: '#8A7BE8',
    accent2: '#D9B26A',
    motif: 'starrail',
    kind: 'content-v2',
    api: {
      base: 'https://api-takumi-static.mihoyo.com/content_v2_user',
      appId: '1963de8dc19e461c',
      mainChannel: 255,
      extraFeeds: [],
    },
    detailUrl: (id) => `https://sr.mihoyo.com/news/${id}`,
  },
  {
    id: 'zzz',
    name: '绝区零',
    short: '绝区零',
    en: 'Zenless Zone Zero',
    tagline: '世界全剧终，欢迎来到新艾利都',
    site: 'https://zzz.mihoyo.com/main/',
    newsPage: 'https://zzz.mihoyo.com/main/news',
    accent: '#F0C420',
    accent2: '#FF5C39',
    motif: 'zzz',
    kind: 'content-v2',
    api: {
      base: 'https://api-takumi-static.mihoyo.com/content_v2_user',
      appId: '706fd13a87294881',
      mainChannel: 273,
      extraFeeds: [],
    },
    detailUrl: (id) => `https://zzz.mihoyo.com/news/${id}`,
  },
  {
    id: 'planet',
    name: '星布谷地',
    short: '星布谷地',
    en: 'Petit Planet',
    tagline: '在星球上，慢慢生活',
    site: 'https://planet.mihoyo.com/home',
    newsPage: 'https://planet.mihoyo.com/news',
    accent: '#86C27A',
    accent2: '#F2D06B',
    motif: 'planet',
    kind: 'content-v2',
    api: {
      base: 'https://act-api-takumi-static.mihoyo.com/content_v2_user',
      appId: '26702175a73c4f67',
      mainChannel: 1262,
      extraFeeds: [
        { channel: 1264, category: '公告' },
        { channel: 1263, category: '活动' },
        { channel: 1265, category: '新闻' },
      ],
    },
    detailUrl: (id) => `https://planet.mihoyo.com/news/detail/${id}`,
  },
  {
    id: 'yyjl',
    name: '崩坏：因缘精灵',
    short: '崩坏：因缘精灵',
    en: 'Honkai: Nexus Anima',
    tagline: '幸福测试进行中',
    site: 'https://yyjl.mihoyo.com/',
    newsPage: 'https://yyjl.mihoyo.com/',
    accent: '#E79AC4',
    accent2: '#9C7BE0',
    motif: 'sprite',
    kind: 'none',
    detailUrl: null,
  },
  {
    id: 'nodusfall',
    name: '源初之结',
    short: '源初之结',
    en: 'Nodusfall',
    tagline: '尚未揭晓的旅程',
    site: 'https://nodusfall.mihoyo.com/home',
    newsPage: 'https://nodusfall.mihoyo.com/news',
    accent: '#6FA8DC',
    accent2: '#C9D6E8',
    motif: 'knot',
    kind: 'content-v2',
    api: {
      base: 'https://act-api-takumi-static.mihoyo.com/content_v2_user',
      appId: '24e9cffb534749ad',
      mainChannel: 1342,
      extraFeeds: [{ channel: 1347, category: '世界观' }],
    },
    detailUrl: (id) => `https://nodusfall.mihoyo.com/news/${id}`,
  },
];

const byId = new Map(GAMES.map((g) => [g.id, g]));

function getGame(id) {
  return byId.get(id) || null;
}

module.exports = { GAMES, getGame };
