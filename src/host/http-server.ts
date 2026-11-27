/**
 * 一个极小的 HTTP 宿主：把功能层暴露成两个只读接口，方便未来的前端（Electron 桌面壳
 * 或 DSH 浏览器插件）直接轮询，也方便现在用 curl 验证功能。
 *
 *   GET /pet/quote  → { quote: { id, jp, cn } }     随机一条台词
 *   GET /pet/info   → { balance, tokens, warnings }  余额 + 剩余 token
 *   GET /health     → { ok: true }
 *
 * 之所以先给 HTTP 而不是直接给某个 GUI 框架：功能层与渲染层解耦，
 * 换 Electron / Tauri / 浏览器插件都不用重写。
 *
 * @module dsh-amadeus-pet/src/host/http-server
 */

import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { createQuotePicker } from '../core/quotes.ts'
import { loadPetInfo } from '../data/aggregate.ts'
import type { PetDataPorts } from '../data/ports.ts'

export interface PetHttpServerOptions {
  readonly ports: PetDataPorts
  /** 监听端口，默认 0（让系统分配）。 */
  readonly port?: number
  /** 监听地址，默认 127.0.0.1（只给本机，别默认暴露到局域网）。 */
  readonly host?: string
  readonly loadTimeoutMs?: number
}

export interface RunningPetServer {
  readonly server: Server
  readonly port: number
  readonly url: string
  close(): Promise<void>
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    // 前端可能在 DSH 页面上，允许同源/跨源只读访问。
    'Access-Control-Allow-Origin': '*',
  })
  res.end(payload)
}

/** 启动服务。 */
export async function startPetHttpServer(options: PetHttpServerOptions): Promise<RunningPetServer> {
  const { ports, port = 0, host = '127.0.0.1', loadTimeoutMs = 8000 } = options
  const pickQuote = createQuotePicker()

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', `http://${host}`)

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
      })
      res.end()
      return
    }

    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'method not allowed' })
      return
    }

    switch (url.pathname) {
      case '/health':
        sendJson(res, 200, { ok: true })
        return

      case '/pet/quote':
        sendJson(res, 200, { quote: pickQuote() })
        return

      case '/pet/info': {
        // 永远回 200：某一路失败体现在 body 的 warnings 里，
        // 让前端不需要区分"接口挂了"和"没钱查不到"。
        void loadPetInfo(ports, { timeoutMs: loadTimeoutMs }).then((info) => {
          sendJson(res, 200, info)
        })
        return
      }

      default:
        sendJson(res, 404, { error: 'not found' })
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address()
  const actualPort = typeof address === 'object' && address !== null ? address.port : port

  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  }
}
