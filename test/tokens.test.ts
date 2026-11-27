/**
 * 剩余 token 数据源测试：算得对、缺数据就说缺、measure 挂了不影响上下文。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createTokenMeterQuery, tokenViewFromPressure } from '../src/data/tokens.ts'

test('优先用 projectedTokens 算剩余', () => {
  const view = tokenViewFromPressure(
    { contextWindow: 128_000, pressureTokens: 20_000, projectedTokens: 30_000 },
    { sessionTotalTokens: 41_000 },
  )
  assert.equal(view.used, 30_000)
  assert.equal(view.remaining, 98_000)
  assert.ok(Math.abs(view.remainingPercent! - 76.5625) < 1e-9)
  assert.equal(view.sessionTotalTokens, 41_000)
})

test('没有 projectedTokens 时退回 pressureTokens', () => {
  const view = tokenViewFromPressure({ contextWindow: 64_000, pressureTokens: 8_000 })
  assert.equal(view.used, 8_000)
  assert.equal(view.remaining, 56_000)
  assert.equal(view.accuracy, 'provider')
})

test('用了 projectedTokens 时标注为估算', () => {
  const view = tokenViewFromPressure({ contextWindow: 64_000, pressureTokens: 8_000, projectedTokens: 9_000 })
  assert.equal(view.accuracy, 'estimate')
})

test('容量缺失时剩余为 null，不冒充 0 或 100%', () => {
  const view = tokenViewFromPressure({ pressureTokens: 1_000 })
  assert.equal(view.contextWindow, null)
  assert.equal(view.remaining, null)
  assert.equal(view.remainingPercent, null)
  assert.equal(view.used, 1_000)
})

test('用量超出容量时剩余夹到 0', () => {
  const view = tokenViewFromPressure({ contextWindow: 1_000, projectedTokens: 5_000 })
  assert.equal(view.remaining, 0)
  assert.equal(view.remainingPercent, 0)
})

test('容量可以来自兜底参数', () => {
  const view = tokenViewFromPressure({ projectedTokens: 1_000 }, { fallbackContextWindow: 8_000 })
  assert.equal(view.contextWindow, 8_000)
  assert.equal(view.remaining, 7_000)
})

test('压力快照为 null 时整体不可用而不是报错', () => {
  const view = tokenViewFromPressure(null)
  assert.equal(view.remaining, null)
  assert.equal(view.accuracy, 'unknown')
})

test('token-meter 查询：压力 + 累计用量都能取到', async () => {
  const query = createTokenMeterQuery({
    session: { id: 's1' },
    tokenMeter: {
      contextPressure: () => ({ contextWindow: 128_000, projectedTokens: 40_000 }),
      measure: () => ({ totalTokens: 55_000 }),
    },
  })
  const view = await query.query()
  assert.equal(view.remaining, 88_000)
  assert.equal(view.sessionTotalTokens, 55_000)
})

test('measure() 抛错不影响上下文剩余', async () => {
  const query = createTokenMeterQuery({
    session: { id: 's1' },
    tokenMeter: {
      contextPressure: () => ({ contextWindow: 128_000, projectedTokens: 40_000 }),
      measure: () => {
        throw new Error('计量历史有误')
      },
    },
  })
  const view = await query.query()
  assert.equal(view.remaining, 88_000)
  assert.equal(view.sessionTotalTokens, null)
})

test('measure() 返回 null 也不炸', async () => {
  const query = createTokenMeterQuery({
    session: {},
    tokenMeter: {
      contextPressure: () => ({ contextWindow: 8_000, pressureTokens: 1_000 }),
      measure: () => null,
    },
  })
  const view = await query.query()
  assert.equal(view.remaining, 7_000)
  assert.equal(view.sessionTotalTokens, null)
})
