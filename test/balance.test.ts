/**
 * 余额数据源测试：解析、失败即抛、以及"0 只能来自接口"。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  OFFICIAL_BALANCE_URL,
  accountBalanceFromSnapshot,
  createAccountBalanceQuery,
  createFallbackBalanceQuery,
  createOfficialApiBalanceQuery,
  officialBalanceFromBody,
} from '../src/data/balance.ts'

test('账号快照 → 钱包列表，多币种都要保留', () => {
  const view = accountBalanceFromSnapshot({
    status: 'ready',
    value: [
      { currency: 'CNY', balance: '12.34' },
      { currency: 'USD', balance: '1.00' },
    ],
  })
  assert.equal(view.source, 'account')
  assert.deepEqual(
    view.wallets.map((w) => [w.currency, w.total]),
    [
      ['CNY', '12.34'],
      ['USD', '1.00'],
    ],
  )
})

test('赠送钱包单独列出，不与充值相加', () => {
  const view = accountBalanceFromSnapshot({
    status: 'ready',
    value: [{ currency: 'CNY', balance: '10.00' }],
    bonusWallets: [{ currency: 'CNY', balance: '2.50' }],
  })
  assert.equal(view.wallets[0]!.total, '10.00')
  assert.equal(view.wallets[0]!.granted, '2.50')
})

test('账号查询失败必须抛错，不能返回 0 余额', () => {
  assert.throws(() => accountBalanceFromSnapshot({ status: 'failed' }), /账号余额查询失败/)
})

test('没有钱包时抛错', () => {
  assert.throws(() => accountBalanceFromSnapshot({ status: 'ready', value: [] }), /没有可用的钱包/)
})

test('非法金额被拒绝', () => {
  assert.throws(
    () => accountBalanceFromSnapshot({ status: 'ready', value: [{ currency: 'CNY', balance: 'NaN' }] }),
    /不是合法十进制/,
  )
})

test('官方响应解析：三种金额都搬出来', () => {
  const view = officialBalanceFromBody({
    is_available: true,
    balance_infos: [
      { currency: 'CNY', total_balance: '12.34', granted_balance: '2.00', topped_up_balance: '10.34' },
    ],
  })
  assert.equal(view.source, 'official-api')
  assert.deepEqual(view.wallets[0], {
    currency: 'CNY',
    total: '12.34',
    granted: '2.00',
    toppedUp: '10.34',
  })
})

test('官方响应里 0E-16 这类科学计数法合法', () => {
  const view = officialBalanceFromBody({
    balance_infos: [{ currency: 'CNY', total_balance: '0E-16', granted_balance: '0', topped_up_balance: '0' }],
  })
  assert.equal(view.wallets[0]!.total, '0E-16')
})

test('官方响应缺 balance_infos 时抛错', () => {
  assert.throws(() => officialBalanceFromBody({}), /缺少 balance_infos/)
})

test('官方查询走对地址与 Authorization 头', async () => {
  let seenUrl = ''
  let seenAuth = ''
  const query = createOfficialApiBalanceQuery({
    apiKey: 'sk-test',
    fetchImpl: (async (url: string, init: RequestInit) => {
      seenUrl = String(url)
      seenAuth = String((init.headers as Record<string, string>).Authorization)
      return new Response(
        JSON.stringify({ balance_infos: [{ currency: 'CNY', total_balance: '1.23', granted_balance: '1.23', topped_up_balance: '0' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as typeof fetch,
  })

  const view = await query.query()
  assert.equal(seenUrl, OFFICIAL_BALANCE_URL)
  assert.equal(seenAuth, 'Bearer sk-test')
  assert.equal(view.wallets[0]!.total, '1.23')
})

test('官方查询非 2xx 抛错', async () => {
  const query = createOfficialApiBalanceQuery({
    apiKey: 'sk-test',
    fetchImpl: (async () => new Response('nope', { status: 401 })) as typeof fetch,
  })
  await assert.rejects(() => query.query(), /HTTP 401/)
})

test('空 API Key 直接拒绝，不发请求', async () => {
  let called = false
  const query = createOfficialApiBalanceQuery({
    apiKey: '   ',
    fetchImpl: (async () => {
      called = true
      return new Response('{}')
    }) as typeof fetch,
  })
  await assert.rejects(() => query.query(), /未配置 DEEPSEEK_API_KEY/)
  assert.equal(called, false)
})

test('请求超时会抛错而不是一直挂着', async () => {
  const query = createOfficialApiBalanceQuery({
    apiKey: 'sk-test',
    timeoutMs: 30,
    fetchImpl: ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })) as typeof fetch,
  })
  await assert.rejects(() => query.query())
})

test('回退链：第一个失败就用第二个', async () => {
  const query = createFallbackBalanceQuery([
    { label: '坏源', query: async () => { throw new Error('boom') } },
    { label: '好源', query: async () => ({ wallets: [{ currency: 'CNY', total: '9.99' }], source: 'account' as const }) },
  ])
  const view = await query.query()
  assert.equal(view.wallets[0]!.total, '9.99')
})

test('回退链全挂时把所有原因合起来抛', async () => {
  const query = createFallbackBalanceQuery([
    { label: 'A', query: async () => { throw new Error('甲') } },
    { label: 'B', query: async () => { throw new Error('乙') } },
  ])
  await assert.rejects(() => query.query(), /A: 甲；B: 乙/)
})

test('账号查询包一层后可用', async () => {
  const query = createAccountBalanceQuery({
    getBalance: async () => ({ status: 'ready', value: [{ currency: 'CNY', balance: '3.00' }] }),
  })
  const view = await query.query()
  assert.equal(view.wallets[0]!.total, '3.00')
})
