/**
 * 渲染层：只做三件事——把指针事件翻译成状态机事件、把快照画出来、报告命中区域。
 *
 * 业务判断全在 `src/` 里，这里不允许出现任何"该不该显示余额"之类的逻辑。
 */

import { poseForSnapshot, poseUrl } from '../src/core/poses.ts'
import { formatInfoLines } from '../src/core/format.ts'
import { PetController } from '../src/pet-controller.ts'
import type { PetDataPorts } from '../src/data/ports.ts'
import type { PetInfo, PetSnapshot } from '../src/core/state.ts'

/* ------------------------------------------------------------------ *
 * 数据：一次 HTTP 拿两路，避免打开气泡时打两次请求
 * ------------------------------------------------------------------ */

const POSE_BASE = './dist/poses'
const API_INFO = './pet/info'

let inflight: Promise<PetInfo> | null = null

/**
 * 服务端随数据一起下发的提示（例如"演示数据"）。
 * 它不属于"哪一路失败"，所以不会被聚合层转成 warnings，
 * 但绝不能让用户把演示余额当成真实余额，界面必须照实显示。
 */
let serverNotices: string[] = []

async function fetchInfo(): Promise<PetInfo> {
  if (inflight !== null) return inflight
  inflight = (async () => {
    try {
      const res = await fetch(API_INFO, { headers: { accept: 'application/json' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const info = (await res.json()) as PetInfo
      serverNotices = (info.warnings ?? []).filter((w) => w.includes('演示'))
      return info
    } finally {
      // 不缓存：余额和上下文占用每次打开都该是新的
      queueMicrotask(() => {
        inflight = null
      })
    }
  })()
  return inflight
}

/** 从服务端的 warnings 里挑出属于这一路的那条，用来还原"哪一路挂了"。 */
function warningFor(info: PetInfo, keyword: string): string {
  const hit = info.warnings?.find((w) => w.includes(keyword))
  return hit ?? `${keyword}不可用`
}

const ports: PetDataPorts = {
  balance: {
    label: '余额',
    async query() {
      const info = await fetchInfo()
      if (info.balance === null) throw new Error(warningFor(info, '余额'))
      return info.balance
    },
  },
  tokens: {
    label: 'token',
    async query() {
      const info = await fetchInfo()
      if (info.tokens === null) throw new Error(warningFor(info, 'token'))
      return info.tokens
    },
  },
}

const pet = new PetController({ ports, hideDelayMs: 420 })

/* ------------------------------------------------------------------ *
 * DOM
 * ------------------------------------------------------------------ */

const root = document.getElementById('pet-root') as HTMLDivElement
const character = document.getElementById('character') as HTMLDivElement
const poseImg = document.getElementById('pose') as HTMLImageElement
const bubble = document.getElementById('bubble') as HTMLDivElement
const bubbleContent = document.getElementById('bubble-content') as HTMLDivElement
const bubbleHint = document.getElementById('bubble-hint') as HTMLDivElement

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;'
      case '<': return '&lt;'
      case '>': return '&gt;'
      case '"': return '&quot;'
      default: return '&#39;'
    }
  })
}

function renderBubbleBody(snapshot: PetSnapshot): string {
  if (snapshot.phase === 'quote' && snapshot.quote !== null) {
    return [
      `<span class="quote-cn">${escapeHtml(snapshot.quote.cn)}</span>`,
      `<span class="quote-jp">${escapeHtml(snapshot.quote.jp)}</span>`,
    ].join('')
  }

  if (snapshot.phase === 'info') {
    if (snapshot.status === 'loading') {
      return '<span class="loading">正在查询…</span>'
    }

    const lines = formatInfoLines(snapshot.info?.balance ?? null, snapshot.info?.tokens ?? null)
    const rows = [
      `<div class="row"><span class="label">余额</span><span class="value${
        snapshot.info?.balance === null || snapshot.info?.balance === undefined ? ' warn' : ''
      }">${escapeHtml(lines.balance)}</span></div>`,
      `<div class="row"><span class="label">token</span><span class="value${
        snapshot.info?.tokens === null || snapshot.info?.tokens === undefined ? ' warn' : ''
      }">${escapeHtml(lines.tokens)}</span></div>`,
    ]
    const notes = [...serverNotices]
    if (snapshot.message !== null) notes.push(snapshot.message)
    for (const note of new Set(notes)) {
      rows.push(`<div class="warn-note">${escapeHtml(note)}</div>`)
    }
    return rows.join('')
  }

  return ''
}

const HINT: Record<string, string> = {
  quote: '点气泡看余额',
  info: '再点一下收起',
}

function render(snapshot: PetSnapshot): void {
  root.dataset.phase = snapshot.phase

  // 立绘：状态一变就换图，六张图尺寸一致所以不会跳位
  const pose = poseForSnapshot(snapshot)
  const nextSrc = poseUrl(pose, POSE_BASE)
  if (poseImg.dataset.pose !== pose) {
    poseImg.dataset.pose = pose
    poseImg.src = nextSrc
  }

  // 气泡
  if (snapshot.phase === 'hidden') {
    bubble.hidden = true
    bubbleContent.innerHTML = ''
    bubbleHint.textContent = ''
    return
  }

  bubble.hidden = false
  bubbleContent.innerHTML = renderBubbleBody(snapshot)
  bubbleHint.textContent = HINT[snapshot.phase] ?? ''
}

pet.subscribe(render)
render(pet.snapshot)

/* ------------------------------------------------------------------ *
 * 人物：悬停出气泡、拖拽移动、点击是空操作
 * ------------------------------------------------------------------ */

/** 拖拽阈值：超过这个像素才算拖，否则算点击。 */
const DRAG_THRESHOLD = 4

let pointerDown = false
let dragging = false
let startScreenX = 0
let startScreenY = 0

character.addEventListener('pointerenter', () => {
  flushHoverReports()
  pet.dispatch({ kind: 'character/enter' })
})

character.addEventListener('pointerleave', () => {
  pet.dispatch({ kind: 'character/leave' })
})

character.addEventListener('pointerdown', (event: PointerEvent) => {
  if (event.button !== 0) return
  pointerDown = true
  dragging = false
  startScreenX = event.screenX
  startScreenY = event.screenY
  // 合成事件（自动化测试 / 某些输入法）没有真实 pointerId，捕获会抛错
  try {
    character.setPointerCapture(event.pointerId)
  } catch {
    /* 没有指针捕获也能拖，只是移出窗口后会断 */
  }
})

character.addEventListener('pointermove', (event: PointerEvent) => {
  if (!pointerDown) return

  // 关键：位移必须用屏幕坐标（screenX/screenY）。
  // 用 clientX 会出问题——窗口跟着鼠标一起动，窗口内坐标几乎不变，
  // 算出来增量接近 0，手感就是"拖不动"。
  if (!dragging) {
    const moved = Math.hypot(event.screenX - startScreenX, event.screenY - startScreenY)
    if (moved > DRAG_THRESHOLD) {
      dragging = true
      window.petBridge?.beginDrag(event.screenX, event.screenY)
    }
    return
  }

  window.petBridge?.dragTo(event.screenX, event.screenY)
})

character.addEventListener('pointerup', (event: PointerEvent) => {
  if (!pointerDown) return
  pointerDown = false
  try {
    if (character.hasPointerCapture(event.pointerId)) character.releasePointerCapture(event.pointerId)
  } catch {
    /* 忽略 */
  }

  if (dragging) {
    window.petBridge?.endDrag()
  } else {
    // 点人物：状态机里是显式空操作，这里照样派发，让契约在代码里看得见。
    pet.dispatch({ kind: 'character/click' })
  }
  dragging = false
})

character.addEventListener('pointercancel', () => {
  if (dragging) window.petBridge?.endDrag()
  pointerDown = false
  dragging = false
})

/* ------------------------------------------------------------------ *
 * 气泡：点它才推进相位
 * ------------------------------------------------------------------ */

bubble.addEventListener('pointerenter', () => {
  flushHoverReports()
  pet.dispatch({ kind: 'bubble/enter' })
})

bubble.addEventListener('pointerleave', () => {
  pet.dispatch({ kind: 'bubble/leave' })
})

bubble.addEventListener('click', (event: MouseEvent) => {
  // 气泡内部点击一律算"点气泡"；不再向上冒泡到人物
  event.stopPropagation()
  pet.dispatch({ kind: 'bubble/click' })
})

// 空白处点击 = 收起（桌面壳里点不到空白处，这里主要给浏览器预览用）
document.addEventListener('click', (event: MouseEvent) => {
  const target = event.target as Node | null
  if (target !== null && (bubble.contains(target) || character.contains(target))) return
  pet.dispatch({ kind: 'dismiss' })
})

/* ------------------------------------------------------------------ *
 * 桌面壳：像素级点击穿透
 *
 * Electron 的透明窗口默认整块都吃鼠标。这里用立绘的 alpha 判断指针是不是
 * 真的压在人物上（而不是人物图片的透明边角），再把结果报给主进程。
 * ------------------------------------------------------------------ */

interface PetBridge {
  beginDrag(screenX: number, screenY: number): void
  dragTo(screenX: number, screenY: number): void
  endDrag(): void
  setIgnoreMouse(ignore: boolean): void
  setHover(over: boolean): void
}

declare global {
  interface Window { petBridge?: PetBridge }
}

const alphaCache = new Map<string, { width: number; height: number; data: Uint8ClampedArray }>()

async function alphaMaskFor(src: string): Promise<{ width: number; height: number; data: Uint8ClampedArray } | null> {
  const cached = alphaCache.get(src)
  if (cached !== undefined) return cached

  try {
    const img = new Image()
    img.src = src
    await img.decode()
    const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight)
    const ctx = canvas.getContext('2d')
    if (ctx === null) return null
    ctx.drawImage(img, 0, 0)
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const entry = { width: canvas.width, height: canvas.height, data: image.data }
    alphaCache.set(src, entry)
    return entry
  } catch {
    return null
  }
}

/** 指针是否落在当前立绘的不透明区域上。 */
function overOpaquePose(event: PointerEvent): boolean {
  const rect = poseImg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  const relX = (event.clientX - rect.left) / rect.width
  const relY = (event.clientY - rect.top) / rect.height
  if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return false

  const mask = alphaMaskFor(poseImg.currentSrc || poseImg.src)
  void mask.then((entry) => {
    if (entry === null || window.petBridge === undefined) return
    const px = Math.min(entry.width - 1, Math.max(0, Math.round(relX * (entry.width - 1))))
    const py = Math.min(entry.height - 1, Math.max(0, Math.round(relY * (entry.height - 1))))
    const alpha = entry.data[(py * entry.width + px) * 4 + 3] ?? 0
    const interactive = alpha > 24
    window.petBridge.setIgnoreMouse(!interactive)
    window.petBridge.setHover(interactive)
  })

  // 在 alpha 结果回来之前，先按包围盒粗判，避免"鼠标明明在人物上却没反应"
  return true
}

// Electron 的 forward:true 会把 mousemove 送进来，即使窗口当前是穿透状态
document.addEventListener('mousemove', (event) => {
  if (window.petBridge === undefined) return
  // 拖拽中固定为可点，且不做命中检测——否则窗口一移动就判定"指针不在人物上"，
  // 把穿透打开，拖动直接断掉。
  if (pointerDown || dragging) return

  const overBubble = !bubble.hidden && bubble.contains(event.target as Node | null)
  const overCharacter = character.contains(event.target as Node | null) && overOpaquePose(event)

  window.petBridge.setIgnoreMouse(!(overBubble || overCharacter))
})

/** 打开气泡后立即把命中区域刷新一次，不用等下一次 mousemove。 */
function flushHoverReports(): void {
  if (window.petBridge === undefined) return
  window.petBridge.setIgnoreMouse(false)
}
