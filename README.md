# 米哈游官网工具（miHoYo Toolkit）

把散落在米哈游各游戏官网的资讯、公告、活动收集到一个可以搜索、筛选、批量离线归档的桌面工具里。

- 免安装：`release/MiHoYo-Toolkit-win64` 整个文件夹拷走就能用，依赖（Electron / Chromium）已包含。
- 前端完整：Win11 风格，深浅色跟随系统自动切换，每个游戏有自己的主色、纹理与专属频道。
- 检索：全局/单游戏关键词搜索、分类、日期范围、排序，全部在本地索引上完成，输入即出结果。
- 下载：单篇或勾选批量，图文一起落盘（`content.html` / `content.md` / `images/` / `meta.json`）；批量归档有二次确认。
- 媒体筛选：「含视频（PV / 短片）」单独一行，与分类是“并且”关系；开启后逐篇检查正文里是否真的有 `<video>`。支持**增量扫描**（只查新内容）和**全量重扫**，结果写进本地索引，之后秒开。
- 媒体下载：正文里的图片/视频可单独下载——单篇在详情底部点「图片 N / 视频 N · 大小」，多选后在工具栏「下载媒体 ▾」里选「仅图片 / 仅视频 / 图片 + 视频」。
- 媒体归档：同一游戏的媒体统一放在 `媒体/images`、`媒体/videos`，文件名带「日期_标题」，不按子网页分文件夹；每篇的来源地址记录在 `媒体/logs/<日期_标题>.json`。
- 多选：支持勾选框、`Ctrl+点击` 点选、`Shift+点击` 连选、`Ctrl+A` 全选本页。
- 记录管理：下载记录支持勾选、全选、删除记录、删除记录和文件、清空记录；下载一开始就出现在记录里，实时显示「50% · 395.5 MB / 795.2 MB」这类进度，异常退出会标记为中断。

## 界面

| 全部资料（深色） | 原神（浅色） |
| --- | --- |
| ![](docs/screenshots/01-library-dark.png) | ![](docs/screenshots/02-game-ys-light.png) |

| 正文详情（深色） | 设置（浅色） |
| --- | --- |
| ![](docs/screenshots/03-detail-dark.png) | ![](docs/screenshots/04-settings-light.png) |

| 视频详情 / 媒体下载（深色） | 批量下载媒体（浅色） |
| --- | --- |
| ![](docs/screenshots/06-media-detail.png) | ![](docs/screenshots/07-batch-media.png) |

| 星布谷地（浅色） | 视频/PV 筛选（深色） |
| --- | --- |
| ![](docs/screenshots/08-planet-light.png) | ![](docs/screenshots/09-video-filter.png) |

| 下载记录管理（浅色） | 下载进度（深色） |
| --- | --- |
| ![](docs/screenshots/10-downloads-manage.png) | ![](docs/screenshots/11-download-progress.png) |

| 应用内确认框（深色） |
| --- |
| ![](docs/screenshots/12-confirm.png) |

## 直接使用

1. 双击 `release/MiHoYo-Toolkit-win64/米哈游官网工具.exe`。
2. 首次打开点「全部资料 → 同步全部官网」（约 15 秒），或进入某个游戏后点「同步官网」。
3. 数据保存在程序目录的 `data/` 里：`cache/` 是索引，`detail/` 是正文缓存，`downloads/` 是下载归档。换电脑时连同 `data/` 一起拷走即可继续用。

下载后的目录结构：

```
data/downloads/<游戏名>/
  <日期_标题>/            整篇归档：content.html、content.md、images/、meta.json
  媒体/
    images/               所有图片（文件名：日期_标题_01.jpg）
    videos/               所有视频（文件名：日期_标题_01.mp4）
    logs/                 每篇的来源清单（日期_标题.json）
```

> 目录名是英文的 `MiHoYo-Toolkit-win64`，但放在**含中文的路径下也能启动**——外层 `米哈游官网工具.exe` 是一个很小的启动器，会带 `--no-sandbox` 拉起 `runtime/` 里的 Electron 内核，绕开 Chromium 在中文路径/受限环境下初始化失败的问题（否则会表现为双击没反应）。请不要把 `runtime` 目录单独拷走。

> 第一次运行如果 Windows 弹出「已保护你的电脑」，点「更多信息 → 仍要运行」；杀软误报时可把整个文件夹加入信任区。启动异常时查看 `%LOCALAPPDATA%\MihoyoArchive\startup.log`。

## 数据来源

| 游戏 | 官网 | 接口 |
| --- | --- | --- |
| 原神 | ys.mihoyo.com | content_v2_user `16471662a82d418a`（719 总 / 721 公告 / 725 漫画） |
| 崩坏3 | bh3.mihoyo.com | content_v2_user `b9d5f96cd69047eb`（693 总 / 705 角色 / 703 圣痕） |
| 崩坏：星穹铁道 | sr.mihoyo.com | content_v2_user `1963de8dc19e461c`（255 总） |
| 绝区零 | zzz.mihoyo.com | content_v2_user `706fd13a87294881`（273 总） |
| 未定事件簿 | wd.mihoyo.com | content_v2 `15`（49 总） |
| 崩坏学园2 | benghuai.com | `POST /news/getNotice`、`/news/getNoticeByID` |
| 星布谷地 | planet.mihoyo.com | content_v2_user `26702175a73c4f67`（1262 总 / 1264 公告 / 1263 活动 / 1265 新闻） |
| 源初之结 | nodusfall.mihoyo.com | content_v2_user `24e9cffb534749ad`（1342 新闻 / 1347 世界观） |
| 崩坏：因缘精灵 | yyjl.mihoyo.com | 官网暂无可抓取的资讯栏目，应用内仅提供官网入口 |

分类由渠道 ID / `sCategoryName` 推导；搜索基于标题与简介的本地索引；正文按需从官网拉取并缓存。

## 开发 / 重新打包

```bash
npm install --ignore-scripts
node node_modules/electron/install.js   # 下载 Electron 运行时

npm run sync        # 可选：命令行预同步全部游戏（写入 data/cache）
npm run build       # Rollup 打包渲染进程 -> dist/
npm run launcher    # 编译 build/launcher.exe（免安装版外层启动器）
npm run pack        # 生成 release/MiHoYo-Toolkit-win64（含 exe 图标替换）
npm start           # 开发运行
npm run smoke -- --smoke=shot.png    # 无头截图（调试用）
```

打包脚本 `scripts/package.cjs` 纯 JS 完成：复制 Electron 运行时、写入 `resources/app`、用 `resedit` 替换 exe 图标与版本信息，不依赖 electron-builder / rcedit。

## 发布到 GitHub

**可以发，但要分开：源码进仓库，成品进 Release。**

- 仓库只放源码：本项目文本源码约 **440 KB**（连文档截图也就几 MB），远低于限制。
- GitHub 对单个文件有 **100 MB 硬上限**（超过 50 MB 会警告）。`node_modules` 里的 `electron.exe` 约 250 MB、整个 `release/` 约 358 MB，不能也无法直接提交。
- 成品 151 MB 的 zip 放到 **Releases → Attach binaries**：GitHub Release 单个附件上限 **2 GiB**，完全够用。
- `.gitignore` 已排除 `node_modules/`、`dist/`、`release/`、`data/`、`build/launcher.exe`。
- 如果坚持把二进制放进仓库，只能走 Git LFS；免费额度约 1 GB 存储 + 1 GB/月流量，一个版本就接近用完，不划算。
- 仓库自带 `.github/workflows/build-windows.yml`：推送 `v1.0.0` 这类 tag 时自动构建并把 zip 挂到 Release，也可以在 Actions 页面手动触发。

```bash
# 首次发布
git init
git add .
git commit -m "米哈游官网工具 v1.0.0"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
git tag v1.0.0
git push origin v1.0.0   # 触发 Actions 自动出包并挂 Release
```

## 目录

```
electron/            主进程
  main.js            窗口、IPC、同步与下载调度
  preload.js         contextBridge 暴露的 API
  services/
    games.js         9 个游戏的站点 / 配色 / 接口配置
    content.js       content_v2 与崩坏学园2适配、HTML 清理
    store.js         索引缓存、设置、查询、下载记录
    downloader.js    单篇归档（html/md/图片/meta）
    html2md.js       轻量 HTML→Markdown
    fetcher.js       带重试的 HTTP
src/                 React 渲染进程
build/               图标、启动器源码与编译产物（launcher.cs / launcher.exe）
scripts/             预同步 / 打包 / 图标生成
release/             免安装成品（MiHoYo-Toolkit-win64 + zip）
```

## 已知限制

- 崩坏：因缘精灵的官网目前没有可抓取的资讯栏目，只能跳转官网。
- 视频下载的是官网原始文件，**单个可能几百 MB 到 1 GB**，应用会在开始前提示确认；请留足磁盘空间。
- 整篇归档默认只保存图片与正文，视频请用「下载媒体」单独下载。
- 官网接口属于非公开文档化接口，若官方调整参数可能需要更新 `electron/services/games.js` 与 `content.js`。

## 排障

- 「打开官网 / 打开文件夹」在个别环境下会被 Windows 的 ShellExecute 拦截，程序会自动改用 `explorer` / `rundll32` 打开；仍失败时会把链接或路径复制到剪贴板并弹提示。
- 启动或运行异常看 `%LOCALAPPDATA%\MihoyoArchive\startup.log`（不可写时退到程序目录的 `startup.log`）。
- 程序目录含中文也能启动：外层 `米哈游官网工具.exe` 是启动器，会带 `--no-sandbox` 拉起 `runtime` 里的内核。

## 声明

本项目的代码采用 **Unlicense**（公共领域）授权：随便复制、修改、商用、分发，不需要署名，也不提供任何担保，出了任何问题自己负责。全文见 [`LICENSE`](LICENSE)。

内容版权归米哈游及各游戏官方所有。本工具仅抓取官网公开页面信息，供个人检索与离线存档，请勿用于商业用途或二次分发。
