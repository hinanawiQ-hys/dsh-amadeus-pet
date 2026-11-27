/**
 * 构建渲染层：把 TypeScript 打成浏览器能直接跑的单个 ESM 文件。
 *
 * 之所以用 esbuild 而不是让浏览器直接跑 .ts：浏览器不认 TypeScript，
 * 而项目里所有模块都用 `.ts` 扩展名互相引用（Node 原生剥离类型的写法）。
 */
import { build } from 'esbuild'
import { cp, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'frontend', 'dist')

await mkdir(dist, { recursive: true })

const result = await build({
  entryPoints: [join(root, 'frontend', 'app.ts')],
  outfile: join(dist, 'app.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome120', 'safari17'],
  sourcemap: true,
  minify: false,
  logLevel: 'info',
})

// 素材单独拷一份到 dist，Electron 打包或纯静态服务都能直接找到
await cp(join(root, 'assets', 'poses'), join(dist, 'poses'), { recursive: true })

if (result.errors.length > 0) process.exit(1)
console.log('构建完成 → frontend/dist/app.js + dist/poses/')
