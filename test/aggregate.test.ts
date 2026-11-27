/**
 * 聚合层测试：永不上抛、缺一路不影响另一路、超时可控。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadPetInfo } from '../src/data/aggregate.ts'
import type { BalanceQuery, TokenQuery } from '../src/data/ports.ts'

const okBalance: BalanceQuery = {
  label: '余额',
  query: async () => ({ wallets: [{ currency: 'CNY', total: '5.00' }], source: 'account' }),
}

const okTokens: TokenQuery = {
  label: '剩余 token',
  query: async () => ({
    contextWindow: 64_000,
    used: 4_000,
    remaining: 60_000,
    remainingPercent: 93.75,
    sessionTotalTokens: 4_000,
    accuracy: 'provider',
  }),
}

test('两路都成功：warnings 为 null', async () => {
  const info = await loadPetInfo({ balance: okBalance, tokens: okTokens })
  assert.equal(info.warnings, null)
  assert.equal(info.balance?.wallets[0]!.total, '5.00')
  assert.equal(info.tokens?.remaining, 60_000)
})

test('余额失败：token 照常返回，并记录原因', async () => {
  const info = await loadPetInfo({
    balance: { label: '余额', query: async () => { throw new Error('没登录') } },
    tokens: okTokens,
  })
  assert.equal(info.balance, null)
  assert.equal(info.tokens?.remaining, 60_000)
  assert.equal(info.warnings?.length, 1)
  assert.match(info.warnings![0]!, /余额: 没登录/)
})

test('两路都没配置：给两条提示，不抛错', async () => {
  const info = await loadPetInfo({ balance: null, tokens: null })
  assert.equal(info.balance, null)
  assert.equal(info.tokens, null)
  assert.equal(info.warnings?.length, 2)
})

test('一路超时：另一路结果不受影响', async () => {
  const slow: BalanceQuery = {
    label: '慢余额',
    query: () => new Promise(() => {}), // 永不返回
  }
  const started = Date.now()
  const info = await loadPetInfo({ balance: slow, tokens: okTokens }, { timeoutMs: 40 })
  const elapsed = Date.now() - started

  assert.ok(elapsed < 1_000, '应该被超时切断，而不是一直等')
  assert.equal(info.balance, null)
  assert.equal(info.tokens?.remaining, 60_000)
  assert.match(info.warnings![0]!, /超时/)
})

test('查询抛非 Error 值也不炸', async () => {
  const info = await loadPetInfo({
    balance: { label: '余额', query: async () => { throw '字符串错误' } },
    tokens: okTokens,
  })
  assert.equal(info.balance, null)
  assert.equal(info.tokens?.remaining, 60_000)
})

test('外部取消会中断在途查询', async () => {
  const controller = new AbortController()
  const cancelable: BalanceQuery = {
    label: '可取消余额',
    query: ({ signal } = {}) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('已取消')), { once: true })
      }),
  }
  setTimeout(() => controller.abort(), 10)
  const info = await loadPetInfo({ balance: cancelable, tokens: okTokens }, { signal: controller.signal, timeoutMs: 5_000 })

  assert.equal(info.balance, null)
  assert.match(info.warnings![0]!, /已取消/)
})
