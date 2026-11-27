/**
 * 展示格式化：把接口给的原始字符串变成气泡里能看的一行。
 *
 * 原则：**只做排版，不做换算**。余额字符串原样保留精度，
 * 这里只负责加货币符号、分隔符和万/亿后缀。
 *
 * @module dsh-amadeus-pet/src/core/format
 */

import type { BalanceView, TokenView } from './state.ts'

const CURRENCY_SYMBOL: Record<string, string> = {
  CNY: '¥',
  USD: '$',
  EUR: '€',
}

/** 1234567 → "1,234,567" */
export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '—'
  const sign = value < 0 ? '-' : ''
  const digits = Math.round(Math.abs(value)).toString()
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 1234567 → "123.5万"；小于一万时退回逐位分隔。 */
export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs < 10_000) return formatCount(value)
  if (abs < 100_000_000) return `${sign}${trimZero(abs / 10_000)}万`
  return `${sign}${trimZero(abs / 100_000_000)}亿`
}

function trimZero(value: number): string {
  return value.toFixed(1).replace(/\.0$/, '')
}

/**
 * 金额：`formatMoney('12.345', 'CNY')` → `"¥12.35"`。
 *
 * 只做**显示层**处理：
 *   - 统一保留两位小数（用户要求），四舍五入
 *   - 整数部分加千分位，`1234567.891` → `"¥1,234,567.89"`
 *   - 数据层仍是接口给的原始字符串，这里不改写、不回传
 *
 * 解析不了的值（不是合法十进制）原样输出，绝不擅自改成 0。
 * 未知币种保留代码前缀（`XXX 12.34`），不猜符号。
 */
export function formatMoney(amount: string, currency: string): string {
  const symbol = CURRENCY_SYMBOL[currency.toUpperCase()]
  const rounded = toTwoDecimals(amount)
  // 空串给个占位，别渲染成一个孤零零的货币符号
  const shown = rounded === null ? (amount.trim() === '' ? '—' : amount) : rounded.text
  const body = symbol ? `${symbol}${shown}` : `${currency} ${shown}`
  // 负数把符号提到货币符号前面：-¥3.14 而不是 ¥-3.14
  return rounded !== null && rounded.negative ? `-${body}` : body
}

/** 十进制字符串 → 两位小数 + 千分位；非法值返回 null。 */
function toTwoDecimals(raw: string): { text: string; negative: boolean } | null {
  const text = raw.trim()
  // 与 DSH 账号服务一致：允许省略整数或小数部分，也允许十进制指数（0E-16）
  const matched = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(text)
  if (matched === null) return null

  const [, sign = '', intPart = '', fracPartA, fracPartB, expPart] = matched
  const fraction = fracPartA ?? fracPartB ?? ''
  const digits = `${intPart}${fraction}`.replace(/^0+(?=\d)/, '')
  const exponent = expPart === undefined ? 0 : Number(expPart)

  // 用 BigInt 做精确缩放：value * 100 再四舍五入，避免 Number 的二进制误差
  let scaled = BigInt(digits === '' ? '0' : digits)
  let power = exponent - fraction.length + 2

  if (power >= 0) {
    scaled *= 10n ** BigInt(power)
  } else {
    const divisor = 10n ** BigInt(-power)
    const quotient = scaled / divisor
    const remainder = scaled % divisor
    // 四舍五入（half-up）
    scaled = remainder * 2n >= divisor ? quotient + 1n : quotient
  }

  const negative = sign === '-' && scaled !== 0n
  const cents = scaled.toString().padStart(3, '0')
  const integer = cents.slice(0, -2)
  const decimals = cents.slice(-2)
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return { text: `${grouped}.${decimals}`, negative }
}

/** 余额整体：多币种时用 · 连接，例如 `"¥12.34 · $1.00"`。 */
export function formatBalance(balance: BalanceView | null): string {
  if (balance === null || balance.wallets.length === 0) return '余额不可用'
  return balance.wallets.map((w) => formatMoney(w.total, w.currency)).join(' · ')
}

/**
 * token 一行文案：**只显示剩余量**。
 *
 * 需求明确要窄气泡，所以不再拼「剩余 / 总量（百分比）」那一长串。
 * 标签在渲染层就是 `token`，这里只提供数值；拿不到就写「不可用」，
 * 绝不显示 0，那会被当成真实数值。
 */
export function formatTokens(tokens: TokenView | null): string {
  if (tokens === null) return '不可用'
  if (tokens.remaining === null) return '不可用'
  return formatCompact(tokens.remaining)
}

/** 气泡两行的完整内容。 */
export function formatInfoLines(
  balance: BalanceView | null,
  tokens: TokenView | null,
): { readonly balance: string; readonly tokens: string } {
  return {
    balance: formatBalance(balance),
    tokens: formatTokens(tokens),
  }
}
