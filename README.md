# 米哈游官网工具（三个版本）

米哈游旗下游戏官网资讯聚合、检索与离线归档工具。仓库里是三个共用同一份前端源码、体积/依赖各不相同的版本。

| 版本 | 目录 | 解压后 | 压缩包 | 界面 | 后端 |
| --- | --- | --- | --- | --- | --- |
| 完整版 | `apps/full` | 358 MB | 151 MB | Electron（自带 Chromium） | Node / Electron |
| Python 精简版 | `apps/lite-python` | 21.9 MB | 10.9 MB | 系统 Edge `--app` | Python embeddable |
| C# 版 | `apps/lite-cs` | 0.5 MB | 0.23 MB | 系统 Edge `--app` | 单个 C# exe |

## 目录结构

```
shared/
  frontend/        React 源码 + build.mjs + tsconfig（三版共用，只此一份）
  web-src/         api-shim.js（精简版把 Electron IPC 映射成 HTTP）
  assets/          icon.ico / icon.png
apps/
  full/            Electron 主进程、服务、免安装打包脚本、启动器源码
  lite-python/     Python 后端（server/）、C# 启动器（host/）、打包脚本
  lite-cs/         C# 后端（cs/）、编译/打包脚本
tools/
  prepare-apps.cjs 把 shared/frontend/dist 分发给三个版本（精简版注入 shim）
docs/              截图
release/           构建产物（gitignore）
```

三个版本共用 `shared/frontend`，不再各存一份 `src/dist`；各自只保留版本相关的代码。

## 构建

需要 Node 20+、.NET Framework 4.x（Windows 自带）：

```bash
npm install          # 首次
npm run build        # 共享前端 -> shared/frontend/dist
npm run prepare      # 分发给 apps/full/dist 和两个精简版的 web/
npm run pack:full    # 完整版  -> release/MiHoYo-Toolkit-win64
npm run pack:lite    # Python 版 -> release/MiHoYo-Toolkit-Lite-win64
npm run pack:cs      # C# 版    -> release/MiHoYo-Toolkit-CS-win64
npm run pack:all     # 三个一起
```

单独编译启动器：

```bash
powershell -ExecutionPolicy Bypass -File apps/full/scripts/build-launcher.ps1
powershell -ExecutionPolicy Bypass -File apps/lite-python/scripts/build-launcher.ps1
node apps/lite-cs/scripts/build-cs.cjs
```

## 版本说明

- **完整版**：自带 Electron/Chromium，拷走即用，不依赖系统组件。
- **Python 精简版**：用系统 Edge 渲染，Python embeddable 提供后端；需要 Edge。
- **C# 版**：单 exe 内置 HTTP 服务，不需要 Python；需要 .NET Framework 4.8 + Edge，体积最小。

两个精简版都没有代码签名，第一次运行可能被 SmartScreen 拦一次。

## 协议

代码：Unlicense（公共领域）。内容版权归米哈游及各游戏官方所有。
