/**
 * 剩余 token 数据源：读 DSH 的 `ctx.tokenMeter`。
 *
 * 「剩余 token」= 模型上下文容量 − 当前已占用。
 *   - 已占用优先取 `projectedTokens`（下一个请求的提示词规模，前瞻值），
 *     没有再退回 `pressureTokens`（提供方报告的最新提示词规模）。
 *   - 容量取 `contextPressure().contextWindow`，没有再退回调用方传入的容量。
 *
 * token-meter 的测量是"回放会话日志"得到的，确定且不调模型，但**它是参考数字不是计费记录**，
 * 所以这里额外标注 `accuracy`，让前端能决定要不要加个"约"字。
 *
 * @module dsh-amadeus-pet/src/data/tokens
 */

import type { TokenView } from '../core/state.ts'
import type { TokenQuery } from './ports.ts'

/** `ctx.tokenMeter.contextPressure(session)` 的返回形状（只取用到的字段）。 */
export interface ContextPressureLike {
  /** 提供方报告的最新提示词规模。 */
  readonly pressureTokens?: number
  /** 下一个请求的提示词将花费多少。 */
  readonly projectedTokens?: number
  /** 最新一条 request/context 记录里的上下文容量。 */
  readonly contextWindow?: number
}

/** `ctx.tokenMeter` 的最小接口（便于注入假实现做测试）。 */
export interface TokenMeterLike {
  contextPressure(session: unknown): ContextPressureLike | null | undefined
  measure(session: unknown): { readonly totalTokens: number } | null | undefined
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null
}

function nonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null
}

/**
 * 由压力快照 + 会话累计用量算出视图。
 *
 * 任一关键量缺失就返回 null 字段，让上层显示「不可用」，而不是冒充 0%。
 */
export function tokenViewFromPressure(
  pressure: ContextPressureLike | null | undefined,
  options: {
    readonly sessionTotalTokens?: number | null
    /** 容量兜底：pressure 里没有 contextWindow 时用这个。 */
    readonly fallbackContextWindow?: number | null
  } = {},
): TokenView {
  const sessionTotalTokens = nonNegativeInt(options.sessionTotalTokens ?? null)

  const contextWindow = positiveInt(pressure?.contextWindow) ?? positiveInt(options.fallbackContextWindow)

  const projected = nonNegativeInt(pressure?.projectedTokens)
  const reported = nonNegativeInt(pressure?.pressureTokens)
  const used = projected ?? reported

  if (contextWindow === null || used === null) {
    return {
      contextWindow,
      used,
      remaining: null,
      remainingPercent: null,
      sessionTotalTokens,
      accuracy: reported === null ? 'unknown' : 'provider',
    }
  }

  const remaining = Math.max(0, contextWindow - used)
  return {
    contextWindow,
    used,
    remaining,
    remainingPercent: (remaining / contextWindow) * 100,
    sessionTotalTokens,
    // 用 projectedTokens 时是"下一个请求的预估"，用 pressureTokens 时是提供方实测。
    accuracy: projected !== null && projected !== reported ? 'estimate' : 'provider',
  }
}

/**
 * 建一个读 token-meter 的查询。
 *
 * `measure()` 在计量历史有误时会抛/报错，这里降级：压力还算得出来就返回只有压力的视图，
 * 累计用量记 null，不让整个气泡变成"不可用"。
 */
export function createTokenMeterQuery(options: {
  readonly tokenMeter: TokenMeterLike
  readonly session: unknown
  readonly fallbackContextWindow?: number | null
}): TokenQuery {
  const { tokenMeter, session, fallbackContextWindow = null } = options

  return {
    label: '剩余 token',
    async query() {
      const pressure = tokenMeter.contextPressure(session)

      let sessionTotalTokens: number | null = null
      try {
        const measured = tokenMeter.measure(session)
        sessionTotalTokens = nonNegativeInt(measured?.totalTokens ?? null)
      } catch {
        // 计量历史有误时 measure() 会失败；这不影响"还剩多少上下文"。
        sessionTotalTokens = null
      }

      return tokenViewFromPressure(pressure, { sessionTotalTokens, fallbackContextWindow })
    },
  }
}
