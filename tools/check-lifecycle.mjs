/**
 * 生命周期验证（不重启 DSH 也能验）：
 *
 *   A. 模拟 cordis 插件被激活 → 桌宠进程真的出现
 *   B. 模拟插件被销毁     → 桌宠进程真的消失
 *   C. 看门狗            → 父进程被杀后，桌宠自己退出
 *
 * 用法：node tools/check-lifecycle.mjs
 */
import { execFileSync, spawn } from 'node:child_process'
import { apply } from '../plugin/index.js'

const results = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function petProcesses() {
  try {
    const out = execFileSync('ps', ['-ax', '-o', 'pid,command'], { encoding: 'utf8' })
    return out
      .split('\n')
      // 只认 Electron 本体拉起的桌宠进程：
      // 命令行里既有 Electron 可执行文件，又有我们的 main.mjs
      .filter(
        (line) =>
          line.includes('Electron.app/Contents/MacOS/Electron') &&
          line.includes('desktop/main.mjs') &&
          !line.includes('bash -c') &&
          !line.includes('grep'),
      )
      .map((line) => line.trim())
  } catch {
    return []
  }
}

function check(name, ok, detail = '') {
  results.push(`  ${ok ? '✔' : '✘'} ${name}${ok || detail === '' ? '' : `\n      ${detail}`}`)
  if (!ok) process.exitCode = 1
}

/* ---------- A / B：插件激活与销毁 ---------- */

const disposers = []
const fakeCtx = {
  effect(fn) {
    disposers.push(fn())
  },
}

const before = petProcesses().length
apply(fakeCtx)
await sleep(4000)

const running = petProcesses()
check('插件激活 → 桌宠进程出现', running.length > before, `激活前 ${before} 个，激活后 ${running.length} 个`)
check(
  '桌宠带着父进程 pid（用于跟随启停）',
  running.some((line) => line.includes(`--parent-pid=${process.pid}`)),
  running.join(' / ') || '(没有进程)',
)

for (const dispose of disposers) dispose()
await sleep(2500)

const afterDispose = petProcesses()
check('插件销毁 → 桌宠进程消失', afterDispose.length === 0, afterDispose.join(' / ') || '')

/* ---------- C：看门狗 ---------- */

const victim = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], { stdio: 'ignore' })
const victimPid = victim.pid
if (typeof victimPid !== 'number') throw new Error('拿不到受害者 pid')

const { spawnPet } = await import('../plugin/spawn-pet.mjs')
const electron = (await import('node:module')).createRequire(import.meta.url)('electron')
const pet = spawnPet({
  electron,
  main: new URL('../desktop/main.mjs', import.meta.url).pathname,
  parentPid: victimPid,
  cwd: new URL('..', import.meta.url).pathname,
  env: process.env,
  spawnImpl: (await import('node:child_process')).spawn,
  logger: () => {},
})

await sleep(4000)
check('看门狗：父进程还在 → 桌宠活着', petProcesses().length > 0, '')

victim.kill('SIGKILL')
await sleep(5000)
check(
  '看门狗：父进程被杀 → 桌宠在数秒内自行退出',
  petProcesses().length === 0,
  petProcesses().join(' / ') || '',
)

try {
  pet.kill('SIGTERM')
} catch {
  /* 已经没了 */
}

console.log(results.join('\n'))
const failed = results.filter((r) => r.startsWith('  ✘')).length
console.log(`\n${failed === 0 ? '生命周期验证全部通过' : `${failed} 项失败`}`)
process.exit(failed === 0 ? 0 : 1)
