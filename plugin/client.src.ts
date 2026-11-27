/**
 * 桌宠的浏览器半（在 DSH 页面里跑）。
 *
 * 为什么改成页面内渲染：独立 Electron 窗口在 macOS 全屏 Space 里出不来——
 * 窗口层级提到 screen-saver 也没用，只有反复抢焦点才能进去，会打断用户打字。
 * 做进 DSH 自己的页面就没有 Space 这回事了。
 *
 * 交互契约与桌面版完全一致，复用 `src/` 里同一套状态机，
 * 这里只负责 DOM 与取数，不自己判断相位。
 */
import { PetController } from '../src/pet-controller.ts'
import { formatInfoLines } from '../src/core/format.ts'
import { poseForSnapshot } from '../src/core/poses.ts'
import type { PetDataPorts } from '../src/data/ports.ts'
import type { PetInfo, PetSnapshot } from '../src/core/state.ts'

/** 宿主插件监听的端口范围（被占用会顺延，和 plugin/token-server.mjs 保持一致）。 */
const PORT_BASE = 38571
const PORT_TRIES = 10

let baseUrl: string | null = null

declare global {
  interface Window { __AMADEUS_PET_BASE__?: string }
}

async function resolveBase(): Promise<string | null> {
  if (baseUrl !== null) return baseUrl
  // 测试/调试可以直接指定宿主地址，省掉端口探测
  const forced = typeof window !== 'undefined' ? window.__AMADEUS_PET_BASE__ : undefined
  if (typeof forced === 'string' && forced !== '') {
    baseUrl = forced
    return forced
  }
  for (let offset = 0; offset < PORT_TRIES; offset += 1) {
    const candidate = `http://127.0.0.1:${PORT_BASE + offset}`
    try {
      const res = await fetch(`${candidate}/pet/health`, { signal: AbortSignal.timeout(800) })
      if (!res.ok) continue
      const info = (await res.json()) as { ok?: boolean; pet?: number }
      // 只认协议版本对得上的宿主；老实例没有 pet 字段，跳过
      if (info.ok === true && info.pet === 2) {
        baseUrl = candidate
        return candidate
      }
    } catch {
      /* 试下一个端口 */
    }
  }
  return null
}

let inflight: Promise<PetInfo> | null = null

async function fetchInfo(): Promise<PetInfo> {
  if (inflight !== null) return inflight
  inflight = (async () => {
    try {
      const base = await resolveBase()
      if (base === null) throw new Error('未连接到桌宠插件（宿主没有启动）')
      const res = await fetch(`${base}/pet/info`, { headers: { accept: 'application/json' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return (await res.json()) as PetInfo
    } finally {
      queueMicrotask(() => {
        inflight = null
      })
    }
  })()
  return inflight
}

function warningFor(info: PetInfo, keyword: string): string {
  return info.warnings?.find((w) => w.includes(keyword)) ?? `${keyword}不可用`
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

const CSS = `
.ap-pet{position:fixed;right:24px;bottom:20px;z-index:2147483000;display:flex;flex-direction:column;align-items:center;
  font-family:"PingFang SC","Hiragino Sans GB",system-ui,sans-serif;user-select:none;-webkit-user-select:none;pointer-events:none}
.ap-pet *{box-sizing:border-box}
.ap-char{pointer-events:auto;cursor:grab;width:150px;line-height:0}
.ap-char:active{cursor:grabbing}
.ap-char img{width:100%;height:auto;display:block;filter:drop-shadow(0 6px 10px rgba(40,20,30,.22))}
.ap-bubble{pointer-events:auto;cursor:pointer;order:-1;margin-bottom:8px;max-width:240px;padding:9px 11px 10px;
  background:rgba(252,250,255,.97);color:#2a1d28;border:1.5px solid rgba(150,92,122,.55);border-radius:14px;
  box-shadow:0 10px 26px rgba(60,20,40,.26);font-size:13px;line-height:1.5;
  animation:ap-in .14s ease-out}
.ap-bubble[hidden]{display:none}
.ap-bubble:hover{border-color:#a8335b}
.ap-quote-cn{display:block;font-weight:600;color:#a8335b}
.ap-quote-jp{display:block;margin-top:3px;font-size:11.5px;opacity:.72}
.ap-row{display:flex;justify-content:space-between;gap:14px;padding:2px 0}
.ap-row+.ap-row{border-top:1px dashed rgba(150,92,122,.25)}
.ap-label{color:rgba(42,29,40,.62)}
.ap-value{font-weight:600}
.ap-value.warn{color:#b3261e;font-weight:500}
.ap-note{margin-top:6px;padding-top:6px;border-top:1px dashed rgba(150,92,122,.25);font-size:11px;color:#8a5a2b}
.ap-hint{margin-top:6px;font-size:10.5px;opacity:.5;text-align:right}
.ap-loading{opacity:.6}
@keyframes ap-in{from{opacity:0;transform:translateY(5px) scale(.97)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.ap-bubble{animation:none}}
`

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (ch) =>
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;',
  )
}

/** 供 DSH 的客户端模块加载器调用。 */
export function apply(ctx: { effect?: (fn: () => () => void) => void } = {}): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('.ap-pet') !== null) return

  const style = document.createElement('style')
  style.textContent = CSS

  const root = document.createElement('div')
  root.className = 'ap-pet'
  root.innerHTML = `
    <div class="ap-bubble" hidden>
      <div class="ap-body"></div>
      <div class="ap-hint"></div>
    </div>
    <div class="ap-char"><img alt="牧濑红莉栖" draggable="false"></div>
  `

  const char = root.querySelector('.ap-char') as HTMLDivElement
  const img = root.querySelector('.ap-char img') as HTMLImageElement
  const bubble = root.querySelector('.ap-bubble') as HTMLDivElement
  const body = root.querySelector('.ap-body') as HTMLDivElement
  const hint = root.querySelector('.ap-hint') as HTMLDivElement

  const pet = new PetController({ ports, hideDelayMs: 420 })

  let poseBase = ''

  function render(snap: PetSnapshot): void {
    const pose = poseForSnapshot(snap)
    const src = `${poseBase}/${pose}.png`
    if (img.dataset.pose !== pose) {
      img.dataset.pose = pose
      img.src = src
    }

    if (snap.phase === 'hidden') {
      bubble.hidden = true
      body.innerHTML = ''
      hint.textContent = ''
      return
    }

    bubble.hidden = false
    if (snap.phase === 'quote' && snap.quote !== null) {
      body.innerHTML = `<span class="ap-quote-cn">${esc(snap.quote.cn)}</span><span class="ap-quote-jp">${esc(snap.quote.jp)}</span>`
      hint.textContent = '点气泡看余额'
      return
    }

    if (snap.phase === 'info') {
      if (snap.status === 'loading') {
        body.innerHTML = '<span class="ap-loading">正在查询…</span>'
        hint.textContent = ''
        return
      }
      const lines = formatInfoLines(snap.info?.balance ?? null, snap.info?.tokens ?? null)
      const parts = [
        `<div class="ap-row"><span class="ap-label">余额</span><span class="ap-value${
          snap.info?.balance == null ? ' warn' : ''
        }">${esc(lines.balance)}</span></div>`,
        `<div class="ap-row"><span class="ap-label">token</span><span class="ap-value${
          snap.info?.tokens == null ? ' warn' : ''
        }">${esc(lines.tokens)}</span></div>`,
      ]
      if (snap.message !== null) parts.push(`<div class="ap-note">${esc(snap.message)}</div>`)
      body.innerHTML = parts.join('')
      hint.textContent = '再点一下收起'
    }
  }

  pet.subscribe(render)

  /* ---------- 事件：人物与气泡分开挂，点人物是空操作 ---------- */
  const onCharEnter = () => pet.dispatch({ kind: 'character/enter' })
  const onCharLeave = () => pet.dispatch({ kind: 'character/leave' })
  const onCharClick = () => pet.dispatch({ kind: 'character/click' })
  const onBubbleEnter = () => pet.dispatch({ kind: 'bubble/enter' })
  const onBubbleLeave = () => pet.dispatch({ kind: 'bubble/leave' })
  const onBubbleClick = (event: Event) => {
    event.stopPropagation()
    pet.dispatch({ kind: 'bubble/click' })
  }

  char.addEventListener('pointerenter', onCharEnter)
  char.addEventListener('pointerleave', onCharLeave)
  char.addEventListener('click', onCharClick)
  bubble.addEventListener('pointerenter', onBubbleEnter)
  bubble.addEventListener('pointerleave', onBubbleLeave)
  bubble.addEventListener('click', onBubbleClick)

  document.head.appendChild(style)
  document.body.appendChild(root)

  // 立绘走宿主的图片路由
  void resolveBase().then((base) => {
    if (base === null) return
    poseBase = `${base}/pet/pose`
    img.dataset.pose = ''
    render(pet.snapshot)
  })

  render(pet.snapshot)

  const cleanup = () => {
    pet.dispose()
    char.removeEventListener('pointerenter', onCharEnter)
    char.removeEventListener('pointerleave', onCharLeave)
    char.removeEventListener('click', onCharClick)
    bubble.removeEventListener('pointerenter', onBubbleEnter)
    bubble.removeEventListener('pointerleave', onBubbleLeave)
    bubble.removeEventListener('click', onBubbleClick)
    root.remove()
    style.remove()
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => cleanup)
  }
}
