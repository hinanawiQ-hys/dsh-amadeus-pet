/**
 * 桌宠控制器：把纯状态机、数据端口和计时器粘在一起。
 *
 * 前端（无论是 Electron 还是 DSH 的浏览器插件）只需要做两件事：
 *   1. 把指针/点击事件丢给 {@link PetController.dispatch}
 *   2. 订阅 {@link PetController.subscribe}，拿快照去渲染
 *
 * 所有"副作用"（拉数据、宽限计时）都在这里执行，状态机本身保持纯净。
 *
 * @module dsh-amadeus-pet/src/pet-controller
 */

import { reduce } from './core/machine.ts'
import { createQuotePicker } from './core/quotes.ts'
import { INITIAL_SNAPSHOT } from './core/state.ts'
import type { PetEvent, PetSnapshot, Quote } from './core/state.ts'
import { loadPetInfo } from './data/aggregate.ts'
import type { PetDataPorts } from './data/ports.ts'

export interface PetControllerOptions {
  readonly ports: PetDataPorts
  /** 移出后多久隐藏台词气泡。默认 400ms：够指针从人物挪到气泡上。 */
  readonly hideDelayMs?: number
  /** 单路数据超时。默认 8000ms。 */
  readonly loadTimeoutMs?: number
  /** 随机源，测试可注入。 */
  readonly random?: () => number
}

type Listener = (snapshot: PetSnapshot) => void

export class PetController {
  #snapshot: PetSnapshot = INITIAL_SNAPSHOT
  readonly #listeners = new Set<Listener>()
  readonly #ports: PetDataPorts
  readonly #hideDelayMs: number
  readonly #loadTimeoutMs: number
  readonly #pickQuote: () => Quote
  #hideTimer: ReturnType<typeof setTimeout> | null = null
  #loadController: AbortController | null = null
  #disposed = false

  constructor(options: PetControllerOptions) {
    this.#ports = options.ports
    this.#hideDelayMs = options.hideDelayMs ?? 400
    this.#loadTimeoutMs = options.loadTimeoutMs ?? 8000
    this.#pickQuote = createQuotePicker(undefined, options.random)
  }

  /** 当前快照。 */
  get snapshot(): PetSnapshot {
    return this.#snapshot
  }

  /** 订阅快照变化；返回取消订阅函数。 */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  /** 把事件喂给状态机，并执行它要求的副作用。 */
  dispatch(event: PetEvent): PetSnapshot {
    if (this.#disposed) return this.#snapshot

    const { snapshot, effects } = reduce(this.#snapshot, event, { pickQuote: this.#pickQuote })
    const changed = snapshot !== this.#snapshot
    this.#snapshot = snapshot
    if (changed) this.#emit()

    for (const effect of effects) {
      switch (effect.kind) {
        case 'schedule-hide':
          this.#scheduleHide()
          break
        case 'cancel-hide':
          this.#cancelHide()
          break
        case 'load-info':
          void this.#loadInfo()
          break
      }
    }

    return this.#snapshot
  }

  /** 停止计时器、取消在途请求。 */
  dispose(): void {
    this.#disposed = true
    this.#cancelHide()
    this.#loadController?.abort()
    this.#loadController = null
    this.#listeners.clear()
  }

  async #loadInfo(): Promise<void> {
    // 上一次还没回来就再点，先把旧的取消掉，避免两个响应抢同一个气泡。
    this.#loadController?.abort()
    const controller = new AbortController()
    this.#loadController = controller

    try {
      const info = await loadPetInfo(this.#ports, {
        timeoutMs: this.#loadTimeoutMs,
        signal: controller.signal,
      })
      if (controller.signal.aborted || this.#disposed) return
      this.dispatch({ kind: 'data/loaded', info })
    } catch (error) {
      if (controller.signal.aborted || this.#disposed) return
      this.dispatch({ kind: 'data/failed', message: (error as Error).message })
    } finally {
      if (this.#loadController === controller) this.#loadController = null
    }
  }

  #scheduleHide(): void {
    this.#cancelHide()
    this.#hideTimer = setTimeout(() => {
      this.#hideTimer = null
      this.dispatch({ kind: 'hide-timeout' })
    }, this.#hideDelayMs)
    // 计时器不应该拖住进程退出（Node 场景）。
    this.#hideTimer.unref?.()
  }

  #cancelHide(): void {
    if (this.#hideTimer !== null) {
      clearTimeout(this.#hideTimer)
      this.#hideTimer = null
    }
  }

  #emit(): void {
    for (const listener of this.#listeners) {
      try {
        listener(this.#snapshot)
      } catch {
        // 单个订阅者抛错不能影响其他订阅者。
      }
    }
  }
}
