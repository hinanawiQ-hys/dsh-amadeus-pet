/** Parallel information queries. A failed, cancelled or unresponsive port never invents a value. */
import type { BalanceView, PetInfo, TokenView } from '../core/state.ts'
import type { PetDataPorts } from './ports.ts'
export interface LoadOptions { readonly timeoutMs?: number; readonly signal?: AbortSignal }

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 取消原因统一成中文。
 *
 * 直接读 `signal.reason` 时拿到的是浏览器给的 DOMException
 * （"This operation was aborted"），它会被当成用户可见的提示显示在气泡里，
 * 所以要换成明确的一句人话。
 */
function cancelReason(signal: AbortSignal | undefined): Error {
  const reason: unknown = signal?.reason
  if (reason instanceof Error && reason.message !== '' && !/aborted/i.test(reason.message)) {
    return reason
  }
  return new Error('已取消')
}

function bounded<T>(label: string, run: (signal: AbortSignal) => Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error('已取消'))
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController()
    let done = false
    const finish = (error: unknown, value?: T) => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      if (error !== undefined) reject(error)
      else resolve(value as T)
    }
    const cancel = () => {
      const reason = cancelReason(signal)
      finish(reason)
      controller.abort(reason)
    }
    const timer = setTimeout(() => {
      const error = new Error(`${label} 超时（${timeoutMs}ms）`)
      finish(error)
      controller.abort(error)
    }, timeoutMs)
    signal?.addEventListener('abort', cancel, { once: true })
    // Synchronous throws and non-Error rejections are both contained.
    Promise.resolve().then(() => {
      if (signal?.aborted) throw cancelReason(signal)
      return run(controller.signal)
    }).then(value => finish(undefined, value), error => finish(error ?? new Error(String(error))))
  })
}

export async function loadPetInfo(ports: PetDataPorts, options: LoadOptions = {}): Promise<PetInfo> {
  const timeoutMs = options.timeoutMs ?? 8000
  async function query<T>(port: { label: string; query(options?: { signal?: AbortSignal }): Promise<T> } | null, missing: string): Promise<[T | null, string | null]> {
    if (!port) return [null, missing]
    try { return [await bounded(port.label, signal => port.query({ signal }), timeoutMs, options.signal), null] }
    catch (error) { return [null, `${port.label}: ${errorText(error)}`] }
  }
  const [[balance, balanceWarning], [tokens, tokensWarning]] = await Promise.all([
    query<BalanceView>(ports.balance, '未配置余额数据源'),
    query<TokenView>(ports.tokens, '未配置剩余 token 数据源'),
  ])
  const warnings = [balanceWarning, tokensWarning].filter((s): s is string => s !== null)
  return { balance, tokens, warnings: warnings.length ? warnings : null }
}
