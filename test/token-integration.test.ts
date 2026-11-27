/**
 * 端到端：DSH 插件转发 → 桌宠服务 → 气泡数据。
 *
 * 用假插件服务模拟真实链路（端口探测、HTTP 形状、失败降级都走真代码）。
 */

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

/** 起一个假的 DSH 插件 token 服务。 */
function fakePluginServer(payload, health = true) {
  const server = createServer((req, res) => {
    if (req.url === '/pet/balance') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({ ok: true, balance: { wallets: [{ currency: 'CNY', total: '42.50' }], via: 'account' } }),
      )
      return
    }
    if (req.url === '/pet/health') {
      if (!health) {
        res.writeHead(500).end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
      return
    }
    if (req.url === '/pet/token') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(payload))
      return
    }
    res.writeHead(404).end()
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({ server, port: typeof address === 'object' && address !== null ? address.port : 0 })
    })
  })
}

/** 让桌宠服务去连指定端口（模块加载时读环境变量，所以必须先设再 import）。 */
async function loadPetServer(port) {
  process.env.DSH_AMADEUS_PET_PORT = String(port)
  delete process.env.PET_DEMO
  // 每次都要全新模块，否则会缓存上一次的端口
  const url = new URL('../frontend/server.mjs', import.meta.url)
  url.search = `?v=${Math.random()}`
  return import(url.href)
}

async function fetchJson(base, path) {
  const res = await fetch(base + path)
  return res.json()
}

test('插件转发正常 → 气泡拿到真实剩余 token', async () => {
  const token = {
    contextWindow: 128_000,
    used: 30_000,
    remaining: 98_000,
    remainingPercent: 76.5625,
    sessionTotalTokens: null,
    accuracy: 'provider',
    sessionId: 's1',
  }
  const { server: plugin, port: pluginPort } = await fakePluginServer({ ok: true, token })

  const petServerModule = await loadPetServer(pluginPort)
  const pet = await petServerModule.startServer({ port: 0 })
  const address = pet.address()
  const petPort = typeof address === 'object' && address !== null ? address.port : 0

  try {
    const info = await fetchJson(`http://127.0.0.1:${petPort}`, '/pet/info')
    assert.equal(info.tokens?.remaining, 98_000)
    assert.equal(info.tokens?.contextWindow, 128_000)
    assert.equal(info.tokens?.sessionId, 's1')
  } finally {
    await new Promise((r) => pet.close(r))
    await new Promise((r) => plugin.close(r))
  }
})

test('插件没运行 → token 为 null 且明确写未连接（绝不编数字）', async () => {
  // 指向一个肯定没人监听的端口
  const petServerModule = await loadPetServer(38999)
  const pet = await petServerModule.startServer({ port: 0 })
  const address = pet.address()
  const petPort = typeof address === 'object' && address !== null ? address.port : 0

  try {
    const info = await fetchJson(`http://127.0.0.1:${petPort}`, '/pet/info')
    assert.equal(info.tokens, null)
    assert.ok(
      (info.warnings ?? []).some((w) => w.includes('未连接')),
      `应该提示未连接，实际：${JSON.stringify(info.warnings)}`,
    )
  } finally {
    await new Promise((r) => pet.close(r))
  }
})

test('插件返回 token: null → 明确报错，不显示 0', async () => {
  const { server: plugin, port: pluginPort } = await fakePluginServer({
    ok: false,
    token: null,
    error: '这台 DSH 没装 token-meter',
  })

  const petServerModule = await loadPetServer(pluginPort)
  const pet = await petServerModule.startServer({ port: 0 })
  const address = pet.address()
  const petPort = typeof address === 'object' && address !== null ? address.port : 0

  try {
    const info = await fetchJson(`http://127.0.0.1:${petPort}`, '/pet/info')
    assert.equal(info.tokens, null)
    assert.ok((info.warnings ?? []).some((w) => w.includes('没装 token-meter')))
  } finally {
    await new Promise((r) => pet.close(r))
    await new Promise((r) => plugin.close(r))
  }
})

test('插件转发余额 → 气泡拿到真实余额（不再是未配置）', async () => {
  const { server: plugin, port: pluginPort } = await fakePluginServer({ ok: false, token: null })

  const petServerModule = await loadPetServer(pluginPort)
  const pet = await petServerModule.startServer({ port: 0 })
  const address = pet.address()
  const petPort = typeof address === 'object' && address !== null ? address.port : 0

  try {
    const info = await fetchJson(`http://127.0.0.1:${petPort}`, '/pet/info')
    assert.equal(info.balance?.wallets?.[0]?.total, '42.50')
    assert.equal(info.balance?.via, 'account')
    assert.equal(
      (info.warnings ?? []).some((w) => w.includes('余额')),
      false,
      `余额已拿到就不该再有余额相关的警告：${JSON.stringify(info.warnings)}`,
    )
  } finally {
    await new Promise((r) => pet.close(r))
    await new Promise((r) => plugin.close(r))
  }
})
