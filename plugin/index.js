/**
 * dsh-amadeus-pet —— 宿主半：提供数据接口，并（可选）拉起独立桌面窗口。
 *
 * 默认只做数据服务：桌宠本体由 `client.js` 渲染在 DSH 页面里，
 * 这样全屏时天然可见（不用跟 macOS 的 Space 较劲）。
 * 想要独立的桌面窗口时设 `DSH_AMADEUS_PET_DESKTOP=1`。
 *
 * 三件事：
 *   1. `apply()` 里拉起 Electron 桌宠，并把 DSH 的 pid 传给它（跟随启停）
 *   2. 起一个只读 HTTP 服务（127.0.0.1:38571），把 `ctx.tokenMeter` 的
 *      上下文占用暴露给桌宠进程
 *   3. 插件销毁时：杀掉桌宠、关掉服务
 *
 * 双保险：即使 dispose 没执行（DSH 崩溃），桌宠自己也会发现父进程消失而退出。
 *
 * 约束：插件任何异常都不能让 DSH 起不来，所有可能出错的地方都吞掉。
 */
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { spawnPet, stopPet } from './spawn-pet.mjs'
import { readBalanceFromCtx, readTokenViewFromCtx } from './token-service.mjs'
import { createTokenServer, DEFAULT_PORT } from './token-server.mjs'

/**
 * 桌宠工程根目录。
 *
 * 默认按本文件位置推导（plugin/ 的上一级就是项目根），这样 clone 到任何路径都能跑；
 * 需要指向别处时用 `DSH_AMADEUS_PET_ROOT` 覆盖。
 */
const PET_ROOT = process.env.DSH_AMADEUS_PET_ROOT ?? fileURLToPath(new URL('..', import.meta.url))
const MAIN = join(PET_ROOT, 'desktop', 'main.mjs')
/** token 服务端口，从 38571 起，最多尝试 10 个。 */
const TOKEN_PORT = Number(process.env.DSH_AMADEUS_PET_PORT ?? DEFAULT_PORT)
/** 是否额外拉起独立 Electron 桌宠（默认关：页面内渲染就够，且全屏可见）。 */
const SPAWN_DESKTOP = process.env.DSH_AMADEUS_PET_DESKTOP === '1'

export const name = 'amadeus-pet'

/** 关服务：吞掉拒绝，避免任何异步异常漏到 DSH 里。 */
function closeQuietly(server) {
  try {
    const result = server?.close?.()
    if (result !== undefined && typeof result.then === 'function') {
      result.catch(() => {})
    }
  } catch {
    /* 忽略 */
  }
}

function log(...args) {
  try {
    console.log('[dsh-amadeus-pet]', ...args)
  } catch {
    /* 忽略 */
  }
}

function resolveElectron() {
  try {
    const require = createRequire(join(PET_ROOT, 'desktop', 'noop.cjs'))
    const binary = require('electron')
    return typeof binary === 'string' && existsSync(binary) ? binary : null
  } catch {
    return null
  }
}

/** 端口被占用时往后顺延，避免和别的进程打架。 */
async function listenWithFallback(readView, readBalance, startPort) {
  for (let offset = 0; offset < 10; offset += 1) {
    const candidate = createTokenServer({
      readView,
      readBalance,
      port: startPort + offset,
      logger: log,
    })
    try {
      const port = await candidate.listen()
      return { server: candidate, port }
    } catch (error) {
      if (error?.code !== 'EADDRINUSE') {
        log('token 服务启动失败：', error)
        return null
      }
    }
  }
  log('token 服务：连续 10 个端口都被占用，放弃启动')
  return null
}

/** cordis 插件入口。 */
export function apply(ctx) {
  /* ---------- 1. token 转发服务 ---------- */
  const readView = () => readTokenViewFromCtx(ctx)
  const readBalance = () => readBalanceFromCtx(ctx)

  let stopped = false
  let activeServer = null

  listenWithFallback(readView, readBalance, TOKEN_PORT)
    .then((started) => {
      if (stopped) {
        closeQuietly(started?.server)
        return
      }
      activeServer = started
    })
    // 悬空的 Promise 绝不能留：被拒绝就成了 unhandledRejection，
    // DSH 会把它当成致命错误直接退出（本鱼已经这么崩过一次）
    .catch((error) => log('token 服务启动失败：', error))

  /* ---------- 2. （可选）拉起独立桌面窗口 ---------- */
  let child = null
  const electron = SPAWN_DESKTOP ? resolveElectron() : null

  if (SPAWN_DESKTOP && electron === null) {
    log('找不到 Electron，未启动独立桌宠窗口。请先在', PET_ROOT, '执行 npm install')
  } else if (!SPAWN_DESKTOP) {
    log('桌宠在 DSH 页面内渲染（如需独立桌面窗口，设 DSH_AMADEUS_PET_DESKTOP=1）')
  } else {
    try {
      child = spawnPet({
        electron,
        main: MAIN,
        parentPid: process.pid,
        cwd: PET_ROOT,
        env: process.env,
        logger: log,
      })
      child.on?.('error', (error) => log('桌宠进程错误：', error))
    } catch (error) {
      log('启动桌宠失败：', error)
      child = null
    }
  }

  /* ---------- 3. 清理 ---------- */
  const dispose = () => {
    stopped = true
    if (activeServer !== null) {
      closeQuietly(activeServer.server)
      activeServer = null
    }
    if (child !== null) stopPet(child, { logger: log })
  }

  if (typeof ctx?.effect === 'function') {
    ctx.effect(() => dispose)
  } else if (typeof ctx?.on === 'function') {
    ctx.on('dispose', dispose)
  }
}
