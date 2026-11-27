/**
 * 拉起/停止桌宠进程的纯逻辑（spawn 可注入，方便测试）。
 */
import { spawn as nodeSpawn } from 'node:child_process'

/**
 * 启动桌宠。
 *
 * @param {object} options
 * @param {string} options.electron   Electron 可执行文件路径
 * @param {string} options.main       桌宠主进程入口
 * @param {number} options.parentPid  发起方（DSH）pid，桌宠据此判断何时自杀
 * @param {string} options.cwd        工作目录（桌宠项目根）
 * @param {Record<string,string|undefined>} [options.env] 环境变量
 * @param {Function} [options.spawnImpl] 注入 spawn，默认 node:child_process
 * @param {Function} [options.logger]
 */
export function spawnPet(options) {
  const {
    electron,
    main,
    parentPid,
    cwd,
    env = process.env,
    spawnImpl = nodeSpawn,
    logger = () => {},
  } = options

  if (typeof electron !== 'string' || electron === '') {
    throw new Error('dsh-amadeus-pet: 缺少 Electron 可执行文件路径')
  }
  if (typeof main !== 'string' || main === '') {
    throw new Error('dsh-amadeus-pet: 缺少桌宠入口路径')
  }

  // ❗ 必须去掉：这个变量会让 Electron 退化成一个普通 Node 进程
  const childEnv = { ...env }
  delete childEnv.ELECTRON_RUN_AS_NODE

  const args = typeof parentPid === 'number' && parentPid > 0 ? [main, `--parent-pid=${parentPid}`] : [main]

  const child = spawnImpl(electron, args, {
    cwd,
    env: childEnv,
    detached: true,
    stdio: 'ignore',
  })

  // 让桌宠独立于 DSH 的事件循环存活；DSH 退出时由 disposer 或看门狗收掉
  child.unref?.()
  logger('已启动桌宠，pid =', child.pid)

  return child
}

/**
 * 停止桌宠：先 SIGTERM 让 Electron 正常收窗口，避免残留。
 *
 * @returns 是否真的发了信号
 */
export function stopPet(child, options = {}) {
  const { signal = 'SIGTERM', logger = () => {} } = options
  if (child === null || child === undefined) return false
  if (child.killed || child.pid === undefined) return false

  try {
    child.kill(signal)
    logger('已停止桌宠，pid =', child.pid)
    return true
  } catch (error) {
    logger('停止桌宠失败：', error)
    return false
  }
}
