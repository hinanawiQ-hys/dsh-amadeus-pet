/**
 * 本地预览服务：静态文件 + 两个只读接口。
 *
 *   GET /pet/quote  → { quote }
 *   GET /pet/info   → { balance, tokens, warnings }
 *
 * 数据来源：
 *   - 默认（未配置）⇒ 两路都返回 null 并在 warnings 里说明原因，界面显示「不可用」
 *   - 设置 DEEPSEEK_API_KEY ⇒ 余额走官方接口，剩余 token 仍不可用（浏览器里没有会话）
 *   - 设置 PET_DEMO=1 ⇒ 使用演示数据，并在 warnings 里明确标注，避免被当成真实余额
 *
 * 注意：这是普通 .mjs，不能写 TypeScript 语法（Node 只对 .ts 剥离类型）。
 */

import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createQuotePicker } from '../src/core/quotes.ts'
import { loadPetInfo } from '../src/data/aggregate.ts'
import { createOfficialApiBalanceQuery } from '../src/data/balance.ts'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const FRONTEND = join(ROOT, 'frontend')
const ASSETS = join(ROOT, 'assets')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
}

function demoPorts() {
  return {
    balance: {
      label: '演示余额',
      async query() {
        await new Promise((done) => setTimeout(done, 120))
        return { wallets: [{ currency: 'CNY', total: '12.34', granted: '2.00' }], source: 'account' }
      },
    },
    tokens: {
      label: '演示剩余 token',
      async query() {
        return {
          contextWindow: 128_000,
          used: 30_000,
          remaining: 98_000,
          remainingPercent: 76.5625,
          sessionTotalTokens: null,
          accuracy: 'provider',
        }
      },
    },
  }
}

/**
 * DSH 插件转发出来的 token 服务地址。
 * 插件端口被占用时会往后顺延，所以这里也按同样的范围探测一次并缓存。
 */
const TOKEN_PORT_BASE = Number(process.env.DSH_AMADEUS_PET_PORT ?? 38571)
let resolvedTokenUrl = null

async function probeTokenService() {
  for (let offset = 0; offset < 10; offset += 1) {
    const base = `http://127.0.0.1:${TOKEN_PORT_BASE + offset}`
    try {
      const res = await fetch(`${base}/pet/health`, { signal: AbortSignal.timeout(600) })
      if (res.ok) return base
    } catch {
      // 试下一个端口
    }
  }
  return null
}

/** 从 DSH 插件读剩余 token；读不到就抛错，让气泡显示「不可用」。 */
function createDshTokenPort() {
  return {
    label: '剩余 token（DSH）',
    async query(options = {}) {
      const base = resolvedTokenUrl ?? (await probeTokenService())
      if (base === null) throw new Error('未连接到 DSH（桌宠插件未运行）')
      resolvedTokenUrl = base

      const res = await fetch(`${base}/pet/token`, { signal: options.signal })
      if (!res.ok) throw new Error(`DSH token 服务 HTTP ${res.status}`)
      const body = await res.json()
      if (body?.token === null || body?.token === undefined) {
        throw new Error(body?.error ?? 'DSH 未提供 token 数据')
      }
      return body.token
    },
  }
}

/** 从 DSH 插件读余额（插件里会先试账号服务，再试 API Key）。 */
function createDshBalancePort() {
  return {
    label: '余额（DSH）',
    async query(options = {}) {
      const base = resolvedTokenUrl ?? (await probeTokenService())
      if (base === null) throw new Error('未连接到 DSH（桌宠插件未运行）')
      resolvedTokenUrl = base

      const res = await fetch(`${base}/pet/balance`, { signal: options.signal })
      if (!res.ok) throw new Error(`DSH 余额服务 HTTP ${res.status}`)
      const body = await res.json()
      if (body?.balance === null || body?.balance === undefined) {
        throw new Error(body?.error ?? '余额数据源未配置')
      }
      return body.balance
    },
  }
}

function configuredPorts() {
  const apiKey = process.env.DEEPSEEK_API_KEY
  return {
    // 优先让插件去取（它能读到 DSH 账号服务）；插件没跑时再退回本地 API Key
    balance: process.env.PET_NO_DSH === '1'
      ? (typeof apiKey === 'string' && apiKey.trim() !== ''
          ? createOfficialApiBalanceQuery({ apiKey })
          : null)
      : createDshBalancePort(),
    // 由 DSH 插件转发会话的上下文占用；插件没跑时如实报"未连接"
    tokens: process.env.PET_NO_DSH === '1' ? null : createDshTokenPort(),
  }
}

const ports = process.env.PET_DEMO === '1' ? demoPorts() : configuredPorts()
const pickQuote = createQuotePicker()

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  })
  res.end(JSON.stringify(body))
}

async function serveFile(res, pathname) {
  // 只允许 frontend/ 与 assets/ 两个根，且禁止越界
  const candidates = pathname.startsWith('/assets/')
    ? [join(ASSETS, pathname.slice('/assets/'.length))]
    : [join(FRONTEND, pathname === '/' ? 'index.html' : pathname.slice(1))]

  for (const candidate of candidates) {
    const target = normalize(candidate)
    if (![FRONTEND, ASSETS].some((root) => target.startsWith(root))) continue

    try {
      const data = await readFile(target)
      res.writeHead(200, {
        'content-type': MIME[extname(target)] ?? 'application/octet-stream',
        'cache-control': 'no-cache',
      })
      res.end(data)
      return
    } catch {
      // 试下一个候选
    }
  }

  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('not found')
}

export function startServer(options = {}) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')

    if (req.method !== 'GET') {
      res.writeHead(405)
      res.end()
      return
    }

    if (url.pathname === '/pet/quote') {
      sendJson(res, 200, { quote: pickQuote() })
      return
    }

    if (url.pathname === '/pet/info') {
      void loadPetInfo(ports, { timeoutMs: 8000 }).then((info) => {
        const warnings = info.warnings === null ? [] : [...info.warnings]
        if (process.env.PET_DEMO === '1') {
          warnings.push('演示数据（PET_DEMO=1），不是你的真实余额')
        }
        sendJson(res, 200, { ...info, warnings: warnings.length === 0 ? null : warnings })
      })
      return
    }

    // 渲染层用 ./dist/poses/xxx.png 引用立绘，这里映射到 assets/poses/
    if (url.pathname.startsWith('/dist/poses/')) {
      void serveFile(res, `/assets/poses/${url.pathname.slice('/dist/poses/'.length)}`)
      return
    }

    void serveFile(res, url.pathname)
  })

  const port = options.port ?? 0
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject)
      resolvePromise(server)
    })
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = await startServer({ port: Number(process.env.PORT ?? 0) })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  console.log(`桌宠预览： http://127.0.0.1:${port}/`)
  console.log(
    process.env.PET_DEMO === '1'
      ? '模式：演示数据（会在气泡里标注）'
      : '模式：真实数据（未连接 DSH 时显示不可用）',
  )
}
