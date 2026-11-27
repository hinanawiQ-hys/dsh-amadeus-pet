/**
 * 插件侧 token 服务测试：会话挑选、取值口径、以及"拿不到就不编"。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  clientIdentity,
  pickSession,
  readBalanceFromCtx,
  readBalanceView,
  readTokenView,
  readTokenViewFromCtx,
  service,
} from '../plugin/token-service.mjs'

function fakeSession(id, events = 0) {
  return { id, events: new Array(events).fill(null) }
}

function fakeServices(overrides = {}) {
  return {
    tokenMeter: {
      contextPressure: () => ({ contextWindow: 128_000, projectedTokens: 30_000 }),
    },
    sessions: { list: () => [fakeSession('s1', 3)] },
    ...overrides,
  }
}

test('挑会话：取最近活动的那个', () => {
  const services = {
    sessions: { list: () => [fakeSession('old', 2), fakeSession('new', 9)] },
    agents: { list: () => [] },
  }
  assert.equal(pickSession(services).id, 'new')
})

test('挑会话：优先用 agent 持有的会话', () => {
  const services = {
    sessions: { list: () => [fakeSession('s1', 1)] },
    agents: { list: () => [{ session: fakeSession('agent-session', 0) }] },
  }
  assert.equal(pickSession(services).id, 'agent-session')
})

test('挑会话：没有会话时返回 null', () => {
  assert.equal(pickSession({ sessions: { list: () => [] } }), null)
  assert.equal(pickSession({}), null)
})

test('读取剩余 token：容量 − 已占用', () => {
  const view = readTokenView(fakeServices())
  assert.equal(view.contextWindow, 128_000)
  assert.equal(view.used, 30_000)
  assert.equal(view.remaining, 98_000)
  assert.ok(Math.abs(view.remainingPercent - 76.5625) < 1e-9)
  assert.equal(view.sessionId, 's1')
})

test('不把 measure().totalTokens 当成"本会话已用"', () => {
  const services = fakeServices()
  services.tokenMeter.measure = () => ({ totalTokens: 55_000 })
  const view = readTokenView(services)
  assert.equal(view.sessionTotalTokens, null, '上下文压力不是累计用量，不能冒充')
})

test('没有 token-meter 服务 → null（而不是 0）', () => {
  assert.equal(readTokenView({ tokenMeter: null, sessions: { list: () => [] } }), null)
  assert.equal(readTokenView({ sessions: { list: () => [] } }), null)
})

test('没有会话 → null', () => {
  const services = { tokenMeter: fakeServices().tokenMeter, sessions: { list: () => [] } }
  assert.equal(readTokenView(services), null)
})

test('contextPressure 抛错时不崩，剩余显示不可用', () => {
  const services = fakeServices({
    tokenMeter: {
      contextPressure: () => {
        throw new Error('计量历史有误')
      },
    },
  })
  const view = readTokenView(services)
  assert.equal(view.remaining, null)
  assert.equal(view.remainingPercent, null)
})

test('绝不调用 llm.resolveModelInfo（它是 async，裸调用会崩 DSH）', () => {
  let called = false
  const services = fakeServices({
    tokenMeter: { contextPressure: () => ({ projectedTokens: 1_000 }) },
    llm: {
      resolveModelInfo: () => {
        called = true
        return { context: 64_000 }
      },
    },
  })
  const view = readTokenView(services)
  assert.equal(called, false, '这个调用会让 DSH fatal 退出，禁止再调')
  // 容量缺失就如实为 null，让上层显示不可用
  assert.equal(view.contextWindow, null)
  assert.equal(view.remaining, null)
})

test('容量缺失但压力里有 contextWindow 时正常计算', () => {
  const services = fakeServices({
    tokenMeter: { contextPressure: () => ({ contextWindow: 32_000, projectedTokens: 2_000 }) },
  })
  const view = readTokenView(services)
  assert.equal(view.contextWindow, 32_000)
  assert.equal(view.remaining, 30_000)
})

/* ---------------- 余额 ---------------- */

function accountServices(snapshot) {
  return {
    deepseekAccount: {
      getBalance: async () => {
        if (snapshot instanceof Error) throw snapshot
        return snapshot
      },
    },
  }
}

test('余额：优先走 DSH 账号服务', async () => {
  const view = await readBalanceView(
    accountServices({
      status: 'ready',
      value: [{ currency: 'CNY', balance: '42.50' }],
      bonusWallets: [{ currency: 'CNY', balance: '2.00' }],
    }),
    { env: {} },
  )
  assert.equal(view.wallets[0].total, '42.50')
  assert.equal(view.wallets[0].granted, '2.00')
  assert.equal(view.via, 'account')
})

test('余额：账号服务挂了 → 退回 API Key', async () => {
  const view = await readBalanceView(accountServices(new Error('未登录')), {
    env: { DEEPSEEK_API_KEY: 'sk-test' },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          balance_infos: [{ currency: 'CNY', total_balance: '7.00', granted_balance: '0', topped_up_balance: '7.00' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
  })
  assert.equal(view.wallets[0].total, '7.00')
  assert.equal(view.via, 'official-api')
})

test('余额：账号没有、也没配 Key → 抛错并说明缺什么', async () => {
  await assert.rejects(
    () => readBalanceView({}, { env: {} }),
    /未登录 DSH 账号，也未配置 DEEPSEEK_API_KEY/,
  )
})

test('余额：账号失败且 Key 也失败 → 两条原因都要带上', async () => {
  await assert.rejects(
    () =>
      readBalanceView(accountServices(new Error('未登录')), {
        env: { DEEPSEEK_API_KEY: 'sk-bad' },
        fetchImpl: async () => new Response('nope', { status: 401 }),
      }),
    /未登录；.*HTTP 401/,
  )
})

test('service()：reflect 取不到就走直接访问，都不行就返回 null', () => {
  const viaReflect = { reflect: { get: (n) => (n === 'a' ? { id: 'A' } : undefined) } }
  assert.equal(service(viaReflect, 'a').id, 'A')
  assert.equal(service(viaReflect, 'b'), null)

  const direct = { a: { id: 'direct' } }
  assert.equal(service(direct, 'a').id, 'direct')

  const throwing = { get a() { throw new Error('cannot get property "a" without inject') } }
  assert.equal(service(throwing, 'a'), null)
})

/* ---------------- 回归：cordis 的 ctx 是 Proxy ---------------- */

/** 模拟真 DSH 的 ctx：没 inject 的服务一访问就抛，只有 reflect.get 能安全取。 */
function proxyCtx(provided) {
  const target = {
    reflect: {
      get(name) {
        return provided[name]
      },
    },
  }
  return new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop]
      // 真 cordis 抛的就是这句
      throw new Error(`cannot get property "${String(prop)}" without inject`)
    },
  })
}

const fakeMeter = { contextPressure: () => ({ contextWindow: 128_000, projectedTokens: 30_000 }) }
const fakeSessions = { list: () => [{ id: 's1', events: [null, null] }] }

test('回归：Proxy ctx 下读 token 不能抛（曾经直接访问 ctx.tokenMeter 炸过）', () => {
  const ctx = proxyCtx({ tokenMeter: fakeMeter, sessions: fakeSessions })
  const view = readTokenViewFromCtx(ctx)
  assert.equal(view.remaining, 98_000)
  assert.equal(view.sessionId, 's1')
})

test('回归：Proxy ctx 下服务缺失要返回 null，而不是抛', () => {
  const ctx = proxyCtx({})
  assert.equal(readTokenViewFromCtx(ctx), null)
})

test('回归：Proxy ctx 下余额走账号服务', async () => {
  const ctx = proxyCtx({
    deepseekAccount: { getBalance: async () => ({ status: 'ready', value: [{ currency: 'CNY', balance: '1.00' }] }) },
  })
  const view = await readBalanceFromCtx(ctx, { env: {} })
  assert.equal(view.wallets[0].total, '1.00')
})

test('回归：Proxy ctx 下账号缺失 → 明确报"未登录 + 没配 Key"', async () => {
  const ctx = proxyCtx({})
  await assert.rejects(() => readBalanceFromCtx(ctx, { env: {} }), /未登录 DSH 账号/)
})

/* ---------------- 客户端身份（getBalance 的必传参数） ---------------- */

test('clientIdentity 形状与官方一致', () => {
  const id = clientIdentity({ DSH_CLIENT_VERSION: '9.9.9', LANG: 'zh_CN.UTF-8' })
  assert.equal(id.version, '9.9.9')
  assert.equal(id.locale, 'zh-CN')
  assert.equal(typeof id.timezoneOffsetSeconds, 'number')
  // 东八区应为 +28800，而不是 -28800
  assert.equal(id.timezoneOffsetSeconds, -new Date().getTimezoneOffset() * 60)
})

test('没有版本环境变量时也能拿到非空版本号', () => {
  const id = clientIdentity({})
  assert.notEqual(id.version, '')
  assert.notEqual(id.version, undefined)
})

test('getBalance 必须收到 client，否则服务内部会抛 version 错误', async () => {
  let received = null
  const services = {
    deepseekAccount: {
      // 模拟真实服务：没有 client 就崩（现场错误就是 "reading \'version\'"）
      async getBalance(client) {
        received = client
        if (client === undefined) throw new Error("Cannot read properties of undefined (reading 'version')")
        return { status: 'ready', value: [{ currency: 'CNY', balance: '66.60' }] }
      },
    },
  }

  const view = await readBalanceView(services, { env: {} })
  assert.equal(view.wallets[0].total, '66.60')
  assert.ok(received !== null && typeof received.version === 'string' && received.version !== '', 'client.version 不能为空')
  assert.equal(typeof received.timezoneOffsetSeconds, 'number')
})

test('从真实 .app 路径能解析出版本号（不是兜底 0.0.0）', () => {
  const id = clientIdentity(
    {},
    '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness',
  )
  assert.match(id.version, /^\d+\.\d+\.\d+/, `应解析出真实版本，实际：${id.version}`)
  assert.notEqual(id.version, '0.0.0', '兜底值说明没解析到 Info.plist')
})

test('拿不到 App 路径时退回兜底值，不抛错', () => {
  const id = clientIdentity({}, '/nonexistent/bin/node')
  assert.equal(id.version, '0.0.0')
})

test('宿主 execPath 是普通 node 时，靠 DSH_INSTALL_DIR 也能拿到版本', () => {
  const id = clientIdentity(
    {
      DSH_INSTALL_DIR:
        '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh',
    },
    '/opt/homebrew/bin/node',
  )
  assert.match(id.version, /^\d+\.\d+\.\d+/, `应从 .app 路径解析出版本，实际：${id.version}`)
  assert.notEqual(id.version, '0.0.0')
})
