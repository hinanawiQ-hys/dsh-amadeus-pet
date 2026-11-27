/**
 * Electron 主进程：透明、无边框、置顶的桌宠窗口。
 *
 * 三件事值得注意：
 *   1. 点击穿透 —— 默认整窗穿透，渲染层用立绘 alpha 判断命中后再关掉
 *   2. 拖拽 —— 用屏幕坐标 + 抓取偏移定位窗口，避免窗口跟手时坐标互相抵消
 *   3. 生命周期跟随 DSH —— `--parent-pid` 指定的进程一消失，桌宠立即退出
 *
 * 注意：这是 .mjs，不能写 TypeScript 语法。
 */
import { app, BrowserWindow, ipcMain, screen } from 'electron'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { startServer } from '../frontend/server.mjs'
import { offsetForCursor, positionForCursor } from './drag-math.mjs'
import { isProcessAlive, startParentWatch } from './lifecycle.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const WIDTH = 340
const HEIGHT = 560
/** 父进程存活检查间隔。 */
const PARENT_CHECK_MS = 1500

/** @type {BrowserWindow | null} */
let win = null
/** @type {import('node:http').Server | null} */
let server = null
/** @type {{ x: number, y: number } | null} */
let dragOffset = null

function argValue(name) {
  const prefix = `--${name}=`
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  if (hit !== undefined) return hit.slice(prefix.length)
  const index = process.argv.indexOf(`--${name}`)
  if (index !== -1) return process.argv[index + 1]
  return undefined
}

/** 父进程（DSH）pid；没传就不做生命周期绑定。 */
const parentPid = Number(argValue('parent-pid') ?? process.env.DSH_PET_PARENT_PID ?? NaN)

function initialPosition() {
  const { workArea } = screen.getPrimaryDisplay()
  return {
    x: workArea.x + workArea.width - WIDTH - 24,
    y: workArea.y + workArea.height - HEIGHT - 8,
  }
}

/**
 * 让窗口浮在所有东西之上，包括**其他 App 的全屏窗口**。
 *
 * 关键点（踩过的坑）：
 *   - 窗层用 'screen-saver'，不是 'floating'。macOS 全屏窗口的窗层比 floating 高，
 *     用 floating 时桌宠一进全屏就被压到后面看不见了。
 *   - setVisibleOnAllWorkspaces 要带 visibleOnFullScreen，否则不跟随全屏 Space。
 *   - skipTransformProcessType 避免 Electron 为了这个设置去改进程类型（会闪 Dock）。
 */
function applyOverlayBehavior(target) {
  if (target === null || target.isDestroyed()) return
  target.setAlwaysOnTop(true, 'screen-saver')
  target.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  })
}

async function createWindow() {
  server = await startServer({ port: 0 })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  const { x, y } = initialPosition()

  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    x,
    y,
    transparent: true,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: '牧濑红莉栖',
    webPreferences: {
      preload: join(HERE, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })

  applyOverlayBehavior(win)
  win.setIgnoreMouseEvents(true, { forward: true })

  await win.loadURL(`http://127.0.0.1:${port}/`)
  // 加载完再设一次：有些系统版本在窗口映射前后会重置窗层
  applyOverlayBehavior(win)
  // 显式显示：透明窗口在部分 macOS 版本上加载后并不会自动出现在屏上。
  // 用 showInactive 是为了不把焦点从用户正在用的 App 抢走。
  win.showInactive()
  // 临时诊断：把窗口真实状态打到日志里
  setTimeout(() => {
    if (win === null || win.isDestroyed()) return
    console.log(
      '[pet] visible=%s alwaysOnTop=%s minimized=%s bounds=%s',
      win.isVisible(), win.isAlwaysOnTop(), win.isMinimized(), JSON.stringify(win.getBounds()),
    )
  }, 1500)

  win.on('closed', () => {
    win = null
  })
}

/* ---------------- 拖拽：屏幕坐标 + 抓取偏移 ---------------- */

ipcMain.on('pet:drag-begin', (_event, screenX, screenY) => {
  if (win === null || win.isDestroyed()) return
  const [x, y] = win.getPosition()
  dragOffset = offsetForCursor({ x: screenX, y: screenY }, { x, y })
})

ipcMain.on('pet:drag-to', (_event, screenX, screenY) => {
  if (win === null || win.isDestroyed() || dragOffset === null) return
  // 直接用"光标 - 偏移"定位：不累积增量，也就不会有漂移和掉帧感
  const next = positionForCursor({ x: screenX, y: screenY }, dragOffset)
  win.setPosition(next.x, next.y)
})

ipcMain.on('pet:drag-end', () => {
  dragOffset = null
})

/* ---------------- 穿透与退出 ---------------- */

ipcMain.on('pet:ignore-mouse', (_event, ignore) => {
  if (win === null || win.isDestroyed()) return
  win.setIgnoreMouseEvents(ignore === true, { forward: true })
})

ipcMain.on('pet:quit', () => {
  app.quit()
})

/* ---------------- 跟随 DSH 生命周期 ---------------- */

function watchParent() {
  if (!Number.isInteger(parentPid) || parentPid <= 0) return

  // 启动时父进程就已经没了，直接不显示
  if (!isProcessAlive(parentPid)) {
    app.quit()
    return
  }

  startParentWatch(parentPid, {
    intervalMs: PARENT_CHECK_MS,
    isAlive: isProcessAlive,
    onGone: () => app.quit(),
  })
}

// DSH 正常关闭时会给自己拉起的子进程发 SIGTERM
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  process.on(signal, () => app.quit())
}

// 单实例：已经在跑就不再开第二个
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win !== null && !win.isDestroyed()) win.show()
  })

  app
    .whenReady()
    .then(() => {
      watchParent()
      return createWindow()
    })
    .catch((error) => {
      console.error('桌宠启动失败：', error)
      app.quit()
    })

  app.on('window-all-closed', () => {
    if (server !== null) server.close()
    app.quit()
  })
}
