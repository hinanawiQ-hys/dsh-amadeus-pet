/**
 * 余额数据源：两条路，二选一或按优先级回退。
 *
 * 1. **DSH 账号服务**（`ctx.deepseekAccount.getBalance()`）——用户登录了 DSH 平台账号时可用。
 *    它把平台响应投影成 `{ status, value: normal_wallets[], bonusWallets[] }`，
 *    金额是保留服务端精度的十进制字符串。
 * 2. **DeepSeek 官方 API Key**——`GET https://api.deepseek.com/user/balance`，
 *    `Authorization: Bearer <key>`，响应里的 `balance_infos[]` 按币种逐条给出。
 *
 * 两条路都遵守同一条铁律：**失败就抛错，绝不返回 0**。
 * 0 余额只能来自接口真的说 0。
 *
 * @module dsh-amadeus-pet/src/data/balance
 */

import type { BalanceView, WalletView } from '../core/state.ts'
import type { BalanceQuery } from './ports.ts'

/**
 * 平台金额字符串的文法：允许省略整数或小数部分，也允许十进制指数
 * （`0E-16`、`5.0000000000000000` 都合法）。与 DSH 账号服务的校验口径一致。
 */
const DECIMAL = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

function asDecimal(value: unknown, field: string): string {
  if (typeof value !== 'string' || !DECIMAL.test(value)) {
    throw new Error(`dsh-amadeus-pet: 余额字段 ${field} 不是合法十进制：${String(value)}`)
  }
  return value
}

/** DSH 账号服务 `getBalance()` 的返回形状（只取用到的字段）。 */
export interface AccountBalanceSnapshotLike {
  readonly status: 'ready' | 'failed'
  readonly value?: readonly { readonly currency?: unknown; readonly balance?: unknown }[]
  readonly bonusWallets?: readonly { readonly currency?: unknown; readonly balance?: unknown }[]
}

/** 把账号服务快照投影成 {@link BalanceView}。 */
export function accountBalanceFromSnapshot(raw: AccountBalanceSnapshotLike): BalanceView {
  if (raw.status !== 'ready') {
    throw new Error('dsh-amadeus-pet: DSH 账号余额查询失败')
  }

  const wallets: WalletView[] = []

  // 多个币种要逐条搬出来，只取首条会让后面的币种凭空消失。
  for (const entry of raw.value ?? []) {
    const currency = typeof entry.currency === 'string' ? entry.currency : null
    if (currency === null) continue
    const total = asDecimal(entry.balance, `${currency}.balance`)
    // 赠送钱包单独列出，不与充值余额相加。
    const bonus = (raw.bonusWallets ?? []).find((w) => w.currency === currency)
    const granted = bonus === undefined ? undefined : asDecimal(bonus.balance, `${currency}.bonus`)
    wallets.push(granted === undefined ? { currency, total } : { currency, total, granted })
  }

  if (wallets.length === 0) {
    throw new Error('dsh-amadeus-pet: 账号余额响应里没有可用的钱包')
  }

  return { wallets, source: 'account' }
}

/** DeepSeek 官方余额响应的形状（只取用到的字段）。 */
interface OfficialBalanceBody {
  readonly is_available?: unknown
  readonly balance_infos?: readonly {
    readonly currency?: unknown
    readonly total_balance?: unknown
    readonly granted_balance?: unknown
    readonly topped_up_balance?: unknown
  }[]
}

/** 把官方 API 响应投影成 {@link BalanceView}。 */
export function officialBalanceFromBody(body: unknown): BalanceView {
  const infos = (body as OfficialBalanceBody | null)?.balance_infos
  if (!Array.isArray(infos) || infos.length === 0) {
    throw new Error('dsh-amadeus-pet: DeepSeek 余额响应缺少 balance_infos')
  }

  const wallets: WalletView[] = infos.map((info) => {
    const currency = typeof info.currency === 'string' ? info.currency : ''
    if (currency === '') throw new Error('dsh-amadeus-pet: DeepSeek 余额条目缺少 currency')
    return {
      currency,
      total: asDecimal(info.total_balance, `${currency}.total_balance`),
      granted: asDecimal(info.granted_balance, `${currency}.granted_balance`),
      toppedUp: asDecimal(info.topped_up_balance, `${currency}.topped_up_balance`),
    }
  })

  return { wallets, source: 'official-api' }
}

/** DeepSeek 官方余额接口地址。 */
export const OFFICIAL_BALANCE_URL = 'https://api.deepseek.com/user/balance'

/** 建一个走 DeepSeek 官方 API Key 的余额查询。 */
export function createOfficialApiBalanceQuery(options: {
  readonly apiKey: string
  readonly fetchImpl?: typeof fetch
  readonly timeoutMs?: number
}): BalanceQuery {
  const { apiKey, fetchImpl = fetch, timeoutMs = 8000 } = options

  return {
    label: 'DeepSeek 官方余额',
    async query({ signal } = {}) {
      if (apiKey.trim() === '') throw new Error('dsh-amadeus-pet: 未配置 DEEPSEEK_API_KEY')

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      // 调用方取消时一并中断
      signal?.addEventListener('abort', () => controller.abort(), { once: true })

      try {
        const res = await fetchImpl(OFFICIAL_BALANCE_URL, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        })
        if (!res.ok) {
          throw new Error(`dsh-amadeus-pet: DeepSeek 余额 HTTP ${res.status}`)
        }
        return officialBalanceFromBody(await res.json())
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

/** DSH 账号服务的最小接口（便于注入假实现做测试）。 */
export interface AccountServiceLike {
  getBalance(): Promise<AccountBalanceSnapshotLike>
}

/** 建一个走 DSH 账号服务的余额查询。 */
export function createAccountBalanceQuery(account: AccountServiceLike): BalanceQuery {
  return {
    label: 'DSH 账号余额',
    async query() {
      return accountBalanceFromSnapshot(await account.getBalance())
    },
  }
}

/**
 * 按顺序尝试多个余额源，第一个成功的赢。
 *
 * 全挂时把每个源的失败原因都抛出来，方便定位到底缺 API Key 还是没登录。
 */
export function createFallbackBalanceQuery(sources: readonly BalanceQuery[]): BalanceQuery {
  if (sources.length === 0) throw new Error('dsh-amadeus-pet: 没有可用的余额数据源')
  if (sources.length === 1) return sources[0]!

  return {
    label: sources.map((s) => s.label).join(' → '),
    async query(options) {
      const failures: string[] = []
      for (const source of sources) {
        try {
          return await source.query(options)
        } catch (error) {
          failures.push(`${source.label}: ${(error as Error).message}`)
        }
      }
      throw new Error(failures.join('；'))
    },
  }
}
