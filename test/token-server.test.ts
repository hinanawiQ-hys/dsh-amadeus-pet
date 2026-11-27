/**
 * 插件 token 服务：路由形状与失败降级。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createTokenServer } from '../plugin/token-server.mjs'

async function withServer(readView, fn) {
  const server = createTokenServer({ readView, port: 0 })
  const port = await server.listen()
  try {
    return await fn(`http://127.0.0.1:${port}`)
  } finally {
    await server.close()
  }
}

test('/pet/health 返回 ok', async () => {
  await withServer(() => null, async (base) => {
    const body = await (await fetch(`${base}/pet/health`)).json()
    assert.equal(body.ok, true)
  })
})

test('/pet/token 原样透传视图', async () => {
  const view = { contextWindow: 8000, used: 1000, remaining: 7000, remainingPercent: 87.5 }
  await withServer(() => view, async (base) => {
    const body = await (await fetch(`${base}/pet/token`)).json()
    assert.deepEqual(body.token, view)
    assert.equal(body.ok, true)
  })
})

test('/pet/token 读取抛错 → ok:false 且带原因', async () => {
  await withServer(
    () => {
      throw new Error('计量历史有误')
    },
    async (base) => {
      const body = await (await fetch(`${base}/pet/token`)).json()
      assert.equal(body.ok, false)
      assert.equal(body.token, null)
      assert.match(body.error, /计量历史有误/)
    },
  )
})

test('未知路径 404', async () => {
  await withServer(() => null, async (base) => {
    const res = await fetch(`${base}/nope`)
    assert.equal(res.status, 404)
  })
})

test('/pet/balance 正常返回余额', async () => {
  const server = createTokenServer({
    readView: () => null,
    readBalance: async () => ({ wallets: [{ currency: 'CNY', total: '9.99' }], via: 'account' }),
    port: 0,
  })
  const port = await server.listen()
  try {
    const body = await (await fetch(`http://127.0.0.1:${port}/pet/balance`)).json()
    assert.equal(body.ok, true)
    assert.equal(body.balance.wallets[0].total, '9.99')
  } finally {
    await server.close()
  }
})

test('/pet/balance 失败 → ok:false 且带原因（不编 0）', async () => {
  const server = createTokenServer({
    readView: () => null,
    readBalance: async () => {
      throw new Error('未登录 DSH 账号，也未配置 DEEPSEEK_API_KEY')
    },
    port: 0,
  })
  const port = await server.listen()
  try {
    const body = await (await fetch(`http://127.0.0.1:${port}/pet/balance`)).json()
    assert.equal(body.ok, false)
    assert.equal(body.balance, null)
    assert.match(body.error, /未配置/)
  } finally {
    await server.close()
  }
})
