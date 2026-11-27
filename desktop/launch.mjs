/**
 * 桌面版启动器。
 *
 * 本机有个坑：环境里带着 `ELECTRON_RUN_AS_NODE=1` 时，Electron 会退化成纯 Node，
 * `app` 变成 undefined 直接崩。所以这里显式把它删掉再启动。
 *
 * 注意：.mjs 里不能写 TypeScript 类型注解。
 */
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const HERE = dirname(fileURLToPath(import.meta.url))

let electronBinary
try {
  electronBinary = require('electron')
} catch {
  console.error('找不到 electron，请先运行：npm install')
  process.exit(1)
}

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const child = spawn(electronBinary, [join(HERE, 'main.mjs')], {
  cwd: HERE,
  env,
  stdio: 'inherit',
  detached: true,
})

// 启动器退出后桌宠继续活着
child.unref()

child.on('error', (error) => {
  console.error('启动失败：', error)
  process.exit(1)
})
