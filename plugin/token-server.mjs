/**
 * 插件内的只读 HTTP 服务：把 DSH 进程里的 token 状态暴露给桌宠进程。
 *
 * 独立起一个小服务（而不是挂到 DSH 的 webServer 上）的原因：
 *   - 桌宠是另一个进程，走 webServer 要处理鉴权，还得知道 DSH 的端口（每次启动会变）
 *   - 这里固定 127.0.0.1 的端口，桌宠一个常量 URL 就能连
 */
import { createServer } from 'node:http'

export const DEFAULT_PORT = 38571

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  })
  res.end(JSON.stringify(body))
}

/**
 * 建服务对象（不自动监听）。
 *
 * @param {object} options
 * @param {() => object | null} options.readView 读取当前 token 视图
 * @param {() => Promise<object>} [options.readBalance] 读取余额视图
 * @param {number} [options.port]
 * @param {string} [options.host]
 * @param {Function} [options.logger]
 */
export function createTokenServer(options) {
  const { readView, readBalance, port = DEFAULT_PORT, host = '127.0.0.1', logger = () => {} } = options

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${host}`)

    if (req.method !== 'GET') {
      res.writeHead(405).end()
      return
    }

    if (url.pathname === '/pet/health') {
      sendJson(res, 200, { ok: true })
      return
    }

    if (url.pathname === '/pet/token') {
      let token = null
      let error = null
      try {
        const value = readView()
        // 兜底：万一返回的是 Promise（或被拒绝），绝不留悬空
        if (value !== null && typeof value === 'object' && typeof value.then === 'function') {
          value.then(
            (resolved) => sendJson(res, 200, { ok: true, token: resolved, error: null }),
            (cause) => sendJson(res, 200, { ok: false, token: null, error: String(cause) }),
          )
          return
        }
        token = value
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause)
      }
      // 拿不到就明确回 token: null，绝不编数字
      sendJson(res, 200, { ok: error === null, token, error })
      return
    }

    if (url.pathname === '/pet/balance') {
      if (typeof readBalance !== 'function') {
        sendJson(res, 200, { ok: false, balance: null, error: '余额数据源未配置' })
        return
      }
      void readBalance()
        .then((balance) => sendJson(res, 200, { ok: true, balance }))
        .catch((error) => {
          // 注意：catch 回调里再抛错同样是 unhandledRejection，必须自己兜住
          try {
            sendJson(res, 200, {
              ok: false,
              balance: null,
              error: error instanceof Error ? error.message : String(error),
            })
          } catch {
            /* 响应已断开等，忽略 */
          }
        })
      return
    }

    sendJson(res, 404, { ok: false, error: 'not found' })
  })

  return {
    server,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => {
          server.off('error', reject)
          resolve()
        })
      })
      // 关键：不 unref 的话，这个监听句柄会拖住 DSH 的事件循环，
      // 让 DSH 关闭时迟迟退不出去
      server.unref?.()
      const address = server.address()
      const actual = typeof address === 'object' && address !== null ? address.port : port
      logger(`token 服务已监听 ${host}:${actual}`)
      return actual
    },
    async close() {
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}
