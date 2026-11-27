/**
 * 把浏览器半打包成 DSH 客户端模块加载器认的格式。
 *
 * DSH 的客户端插件是预构建包（`window.__ModuleLoader__.load`），
 * 所以这里先用 esbuild 打成 CJS，再套一层 ModuleLoader 的壳。
 */
import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const result = await build({
  entryPoints: [join(root, 'plugin', 'client.src.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome120', 'safari17'],
  write: false,
  logLevel: 'warning',
  // 不允许引入任何外部依赖，保证浏览器里自包含
  external: [],
})

const code = result.outputFiles[0].text

// id 必须是**包名**：DSH 的客户端加载器按 id 解析模块，
// 写成别的名字会在 queue 里永远匹配不上（踩过：写成 'dsh-amadeus-pet' 导致整只桌宠不出现）
const MODULE_ID = 'dsh-amadeus-pet'

const wrapped = `// 由 tools/build-client.mjs 生成，请勿手改
// 源码：plugin/client.src.ts
window.__ModuleLoader__.load({
  id: ${JSON.stringify(MODULE_ID)},
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    ;(function (module, exports, require) {
${code}
    })(module, exports, require)
    return module.exports
  },
})
`

await writeFile(join(root, 'plugin', 'client.js'), wrapped)
const size = (await readFile(join(root, 'plugin', 'client.js'))).byteLength
console.log(`client.js 生成完成 → plugin/client.js (${(size / 1024).toFixed(1)}KB)`)
