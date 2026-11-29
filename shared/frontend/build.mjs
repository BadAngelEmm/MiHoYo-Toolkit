// 渲染进程打包：Rollup + TypeScript（纯 JS 工具链，不依赖原生二进制子进程）。
// 也保留 Vite 配置供常规开发使用（npm run dev:web）。
import { rollup } from 'rollup';
import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import typescript from '@rollup/plugin-typescript';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const assets = path.join(dist, 'assets');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(assets, { recursive: true });

const replaceEnv = {
  name: 'replace-env',
  transform(code) {
    if (!code.includes('process.env.NODE_ENV')) return null;
    return { code: code.replace(/process\.env\.NODE_ENV/g, '"production"'), map: null };
  },
};

const bundle = await rollup({
  input: path.join(root, 'src', 'main.tsx'),
  plugins: [
    replaceEnv,
    resolve({ browser: true, extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'] }),
    commonjs(),
    typescript({
      tsconfig: path.join(root, 'tsconfig.json'),
      compilerOptions: {
        noEmit: false,
        declaration: false,
        declarationMap: false,
        sourceMap: false,
        allowImportingTsExtensions: false,
        noEmitOnError: false,
        jsx: 'react-jsx',
      },
      include: [path.join(root, 'src', '**/*.ts'), path.join(root, 'src', '**/*.tsx')],
    }),
  ],
});

await bundle.write({
  file: path.join(assets, 'app.js'),
  format: 'iife',
  name: 'MihoyoTeamToolkit',
  sourcemap: false,
  inlineDynamicImports: true,
});
await bundle.close();

fs.copyFileSync(path.join(root, 'src', 'styles.css'), path.join(assets, 'app.css'));

const html = `<!doctype html>
<html lang="zh-CN" data-theme="light">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https:; font-src 'self' data:; connect-src 'self' https:; frame-src 'none'" />
    <title>米哈游官网工具</title>
    <link rel="stylesheet" href="./assets/app.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="./assets/app.js"></script>
  </body>
</html>
`;
fs.writeFileSync(path.join(dist, 'index.html'), html, 'utf8');

const jsSize = fs.statSync(path.join(assets, 'app.js')).size;
console.log(`构建完成：dist/index.html + assets/app.js (${(jsSize / 1024).toFixed(0)} KB) + assets/app.css`);
