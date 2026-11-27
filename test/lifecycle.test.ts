/**
 * 生命周期测试：桌宠必须能判断 DSH 还在不在。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isProcessAlive, startParentWatch } from '../desktop/lifecycle.mjs'

function killThrowing(code: string) {
  return () => {
    const error = new Error(`kill ${code}`)
    error.code = code
    throw error
  }
}

test('进程存在 → 存活', () => {
  assert.equal(isProcessAlive(123, () => true), true)
})

test('ESRCH（进程不存在）→ 判定为已退出', () => {
  assert.equal(isProcessAlive(123, killThrowing('ESRCH')), false)
})

test('EPERM 不能当成死了（只是没权限发信号）', () => {
  assert.equal(isProcessAlive(1, killThrowing('EPERM')), true)
})

test('非法 pid 视为存活，避免误杀', () => {
  assert.equal(isProcessAlive(0, killThrowing('ESRCH')), true)
  assert.equal(isProcessAlive(-1, killThrowing('ESRCH')), true)
  assert.equal(isProcessAlive(Number.NaN, killThrowing('ESRCH')), true)
})

test('没有 parent pid 时不做监视', () => {
  let called = false
  const stop = startParentWatch(Number.NaN, { onGone: () => { called = true } })
  stop()
  assert.equal(called, false)
})

test('父进程消失 → 触发一次 onGone 并自动停止', () => {
  const ticks = []
  let callback
  const scheduler = {
    setInterval: (fn, ms) => {
      ticks.push(ms)
      callback = fn
      return { id: 'timer' }
    },
    clearInterval: () => { callback = null },
  }

  let gone = 0
  let alive = true
  startParentWatch(999, {
    onGone: () => { gone += 1 },
    isAlive: () => alive,
    scheduler,
    intervalMs: 50,
  })

  assert.deepEqual(ticks, [50], '应该按指定间隔轮询')

  callback?.()
  assert.equal(gone, 0, '父进程还活着时不该退出')

  alive = false
  callback?.()
  assert.equal(gone, 1)

  // 已经触发过，再 tick 也不该重复
  callback?.()
  assert.equal(gone, 1, 'onGone 只能触发一次')
})

test('stop() 之后不再触发', () => {
  let callback
  const scheduler = {
    setInterval: (fn) => { callback = fn; return {} },
    clearInterval: () => { callback = null },
  }
  let gone = 0
  const stop = startParentWatch(1, { onGone: () => { gone += 1 }, isAlive: () => false, scheduler })
  stop()
  callback?.()
  assert.equal(gone, 0)
})
