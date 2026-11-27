/**
 * DSH 适配层：把宿主上下文里的服务接成桌宠的数据端口。
 *
 * 用到的两个 DSH 服务（都可缺省）：
 *   - `ctx.tokenMeter`        —— `contextPressure(session)` / `measure(session)`
 *   - `ctx.deepseekAccount`   —— `getBalance()`，只在用户登录了平台账号时存在
 * 余额还有第三条退路：环境变量 `DEEPSEEK_API_KEY` 直连官方余额接口。
 *
 * 这里不 import 任何 DSH 包，只按结构匹配——服务对象形状对得上就能用，
 * 因此在宿主里跑、在测试里塞假对象、在 Electron 主进程里跑，都是同一份代码。
 *
 * @module dsh-amadeus-pet/src/host/dsh
 */

import { createAccountBalanceQuery, createFallbackBalanceQuery, createOfficialApiBalanceQuery } from '../data/balance.ts'
import { createTokenMeterQuery } from '../data/tokens.ts'
import type { AccountServiceLike } from '../data/balance.ts'
import type { TokenMeterLike } from '../data/tokens.ts'
import type { PetDataPorts } from '../data/ports.ts'

/** 从宿主上下文里挑出需要的字段。 */
export interface DshPetContextLike {
  readonly tokenMeter?: TokenMeterLike | null
  readonly deepseekAccount?: AccountServiceLike | null
  /** 当前会话（token-meter 的测量对象）。 */
  readonly session?: unknown
  /** 环境变量来源，默认 process.env。 */
  readonly env?: Record<string, string | undefined>
  /** token-meter 没给 contextWindow 时的容量兜底（例如 ctx.llm.resolveModelInfo().context）。 */
  readonly fallbackContextWindow?: number | null
}

/** 装配数据端口。缺哪一路就返回 null，由聚合层写成 warning。 */
export function portsFromDshContext(ctx: DshPetContextLike): PetDataPorts {
  const env = ctx.env ?? process.env

  const balanceSources = []
  if (ctx.deepseekAccount != null) {
    balanceSources.push(createAccountBalanceQuery(ctx.deepseekAccount))
  }
  const apiKey = env.DEEPSEEK_API_KEY
  if (typeof apiKey === 'string' && apiKey.trim() !== '') {
    balanceSources.push(createOfficialApiBalanceQuery({ apiKey }))
  }

  const balance = balanceSources.length === 0 ? null : createFallbackBalanceQuery(balanceSources)

  const tokens =
    ctx.tokenMeter == null || ctx.session === undefined
      ? null
      : createTokenMeterQuery({
          tokenMeter: ctx.tokenMeter,
          session: ctx.session,
          fallbackContextWindow: ctx.fallbackContextWindow ?? null,
        })

  return { balance, tokens }
}
