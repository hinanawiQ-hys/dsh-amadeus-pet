/**
 * 崩溃回归：DSH 会因为 unhandledRejection 判定 fatal 并直接退出。
 *
 * 现场：本鱼在 readCapacity 里调了 `ctx.llm.resolveModelInfo()`（async）却没 await，
 * 它返回一个被拒绝的 Promise（provider "undefined" 没有适配器），
 * 同步 try/catch 抓不住 → unhandledRejection → 整个 DSH 进程退出。
 *
 * 这组用例就是防它复发。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createTokenServer } from '../plugin/token-server.mjs'
import { readTokenViewFromCtx } from '../plugin/token-service.mjs'

/** 收集测试期间的 unhandledRejection。 */
function watchRejections() {
  const seen = []
  const onRejection = (reason) => seen.push(reason)
  process.on('unhandledRejection', onRejection)
  return {
    seen,
    stop: () => process.off('unhandledRejection', onRejection),
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 60))

/** 模拟一个 async 服务，调用即返回被拒绝的 Promise（就像 resolveModelInfo）。 */
function rejectingLlm() {
  return {
    resolveModelInfo: async () => {
      const error = new Error('no adapter registered for provider "undefined"')
      error.name = 'LlmError'
      throw error
    },
  }
}

function ctxWith(provided) {
  return new Proxy(
    { reflect: { get: (name) => provided[name] } },
    {
      get(target, prop) {
        if (prop in target) return target[prop]
        throw new Error(`cannot get property "${String(prop)}" without inject`)
      },
    },
  )
}

test('读取 token 时绝不会留下 unhandledRejection（即使 llm 服务会拒绝）', async () => {
  const watcher = watchRejections()
  try {
    const ctx = ctxWith({
      tokenMeter: { contextPressure: () => ({ contextWindow: 128_000, projectedTokens: 1_000 }) },
      sessions: { list: () => [{ id: 's1', events: [1] }] },
      llm: rejectingLlm(),
    })

    const view = readTokenViewFromCtx(ctx)
    assert.equal(view.remaining, 127_000)
    assert.equal(view.contextWindow, 128_000, '容量应来自 contextPressure，不依赖 llm')

    await tick()
    assert.deepEqual(watcher.seen, [], `不该有未处理的拒绝：${watcher.seen}`)
  } finally {
    watcher.stop()
  }
})

test('token 服务在 readView 抛错时返回 ok:false，且不产生未处理拒绝', async () => {
  const watcher = watchRejections()
  const server = createTokenServer({
    readView: () => {
      throw new Error('boom')
    },
    readBalance: async () => {
      throw new Error('balance boom')
    },
    port: 0,
  })
  const port = await server.listen()
  try {
    const token = await (await fetch(`http://127.0.0.1:${port}/pet/token`)).json()
    assert.equal(token.ok, false)

    const balance = await (await fetch(`http://127.0.0.1:${port}/pet/balance`)).json()
    assert.equal(balance.ok, false)

    await tick()
    assert.deepEqual(watcher.seen, [], `不该有未处理的拒绝：${watcher.seen}`)
  } finally {
    await server.close()
    watcher.stop()
  }
})

test('服务方法是 async 却被当成同步用 → 必须已被修复（不得再出现）', async () => {
  // 这条是"契约测试"：源码里不允许再出现裸调用 async 服务
  const source = await import('node:fs/promises').then((fs) =>
    fs.readFile(new URL('../plugin/token-service.mjs', import.meta.url), 'utf8'),
  )
  assert.equal(
    /(?<!await\s)services\.llm\?\.resolveModelInfo\?\.\(\)/.test(source),
    false,
    'resolveModelInfo 是 async，裸调用会产生未处理的拒绝',
  )
  assert.equal(
    /resolveModelInfo\?\.\(\)/.test(source.replace(/\/\*[\s\S]*?\*\//g, '')),
    false,
    '不能在注释外再调用 resolveModelInfo()',
  )
})
