/**
 * 桌宠交互状态的数据形状。
 *
 * 这里只有形状与常量，不含任何 UI、DOM、框架依赖：
 * 前端（未来任何渲染层）只负责把指针事件翻译成 {@link PetEvent}，
 * 再把 {@link PetSnapshot} 画出来。
 *
 * @module dsh-amadeus-pet/src/core/state
 */

/** 气泡的三个相位。 */
export type BubblePhase =
  /** 不显示气泡。 */
  | 'hidden'
  /** 显示一条命运石之门台词。 */
  | 'quote'
  /** 显示余额 + 剩余 token。 */
  | 'info'

/** 气泡数据的加载状态（只在 quote → info 的切换过程中有意义）。 */
export type InfoStatus = 'idle' | 'loading' | 'ready' | 'partial' | 'failed'

/** 一个币种的余额。金额是接口原样的十进制字符串，不做换算、不重算。 */
export interface WalletView {
  readonly currency: string
  readonly total: string
  /** 赠送部分，缺省表示该数据源不提供拆分。 */
  readonly granted?: string
  /** 充值部分，缺省表示该数据源不提供拆分。 */
  readonly toppedUp?: string
}

/** 余额视图。 */
export interface BalanceView {
  readonly wallets: readonly WalletView[]
  /** 数据来自哪里：DSH 账号服务，还是 DeepSeek 官方 API Key。 */
  readonly source: 'account' | 'official-api'
}

/** 剩余 token 视图。全部为 null 表示这一路数据没拿到，绝不填假数。 */
export interface TokenView {
  /** 模型上下文容量。 */
  readonly contextWindow: number | null
  /** 当前已占用的上下文 token（提供方报告的提示词规模，或估算的下一请求提示词规模）。 */
  readonly used: number | null
  /** 剩余可用上下文 token = contextWindow - used（不足 0 时取 0）。 */
  readonly remaining: number | null
  /** 剩余占比 0-100，缺一不可算时为 null。 */
  readonly remainingPercent: number | null
  /** 本次会话累计消耗（输入 + 输出），来自 token-meter 的 measure()。 */
  readonly sessionTotalTokens: number | null
  /** 数字是提供方报告的，还是本地启发式估算的。 */
  readonly accuracy: 'provider' | 'estimate' | 'unknown'
}

/** 气泡里要展示的完整信息。 */
export interface PetInfo {
  readonly balance: BalanceView | null
  readonly tokens: TokenView | null
  /** 哪几路失败、失败原因；成功时为 null。 */
  readonly warnings: readonly string[] | null
}

/** 一条台词。原文与中文译文一起存，方便以后做双语或换语言。 */
export interface Quote {
  readonly id: string
  readonly jp: string
  readonly cn: string
}

/** 状态机对外暴露的完整快照（不可变，每次变更产生新对象）。 */
export interface PetSnapshot {
  readonly phase: BubblePhase
  /** phase 为 quote 时非空。 */
  readonly quote: Quote | null
  /** phase 为 info 时非空（loading 期间为 null）。 */
  readonly info: PetInfo | null
  readonly status: InfoStatus
  /** 加载失败或部分成功时给气泡显示的原因。 */
  readonly message: string | null
  /** 已展示过多少条台词，用于避免连续重复。 */
  readonly quoteCount: number
}

/** 初始快照：什么都不显示。 */
export const INITIAL_SNAPSHOT: PetSnapshot = Object.freeze({
  phase: 'hidden',
  quote: null,
  info: null,
  status: 'idle',
  message: null,
  quoteCount: 0,
})

/**
 * 状态机可以收到的全部事件。
 *
 * 注意 `character/click` 与 `bubble/click` 是**两个不同事件**，语义完全分开：
 * 需求明确要求「点气泡才推进，点人物不算」，因此人物点击在 reducer 里是显式空操作，
 * 而不是"没处理到的默认分支"。
 */
export type PetEvent =
  /** 指针移入人物。 */
  | { readonly kind: 'character/enter' }
  /** 指针移出人物。 */
  | { readonly kind: 'character/leave' }
  /** 点击人物本体。按需求，这个事件不改变气泡相位。 */
  | { readonly kind: 'character/click' }
  /** 指针移入气泡。用于取消"移出人物即隐藏"的宽限计时。 */
  | { readonly kind: 'bubble/enter' }
  /** 指针移出气泡。 */
  | { readonly kind: 'bubble/leave' }
  /** 点击气泡本体。quote → info → hidden。 */
  | { readonly kind: 'bubble/click' }
  /** 余额/token 数据回来了。 */
  | { readonly kind: 'data/loaded'; readonly info: PetInfo }
  /** 数据获取失败。 */
  | { readonly kind: 'data/failed'; readonly message: string }
  /** 宽限计时到点。 */
  | { readonly kind: 'hide-timeout' }
  /** 点击空白处 / 按 Esc：强制收起（不会凭空造数据）。 */
  | { readonly kind: 'dismiss' }

/** reducer 产出的副作用，由调用方（前端或宿主）执行。 */
export type PetEffect =
  /** 去拉余额与剩余 token。 */
  | { readonly kind: 'load-info' }
  /** 开始"移出后延时隐藏"的宽限计时。 */
  | { readonly kind: 'schedule-hide' }
  /** 取消宽限计时。 */
  | { readonly kind: 'cancel-hide' }

/** reducer 的一次输出。 */
export interface PetStep {
  readonly snapshot: PetSnapshot
  readonly effects: readonly PetEffect[]
}
