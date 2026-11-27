/**
 * 台词池与抽取器测试。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { KURISU_QUOTES, createQuotePicker, formatQuote } from '../src/core/quotes.ts'
import type { Quote } from '../src/core/state.ts'

test('台词池非空且每条都有中/日文与唯一 id', () => {
  assert.ok(KURISU_QUOTES.length >= 5)
  const ids = new Set<string>()
  for (const q of KURISU_QUOTES) {
    assert.ok(q.id.length > 0)
    assert.ok(q.jp.length > 0, `${q.id} 缺原文`)
    assert.ok(q.cn.length > 0, `${q.id} 缺译文`)
    assert.equal(ids.has(q.id), false, `id 重复：${q.id}`)
    ids.add(q.id)
  }
})

test('抽取器覆盖全池（随机源扫过整个区间时每句都能被抽到）', () => {
  // 固定 random 只会反复命中同一格，这里让随机源在 [0,1) 上扫。
  let i = 0
  const picker = createQuotePicker(KURISU_QUOTES, () => (i++ * 0.37) % 1)
  const seen = new Set<string>()
  for (let n = 0; n < 200; n += 1) seen.add(picker().id)
  assert.equal(seen.size, KURISU_QUOTES.length)
})

test('连续两次不会抽到同一句', () => {
  // 随机源永远取池子最后一格：如果没有"排除上一条"的逻辑，就会连着拿到同一句。
  const picker = createQuotePicker(KURISU_QUOTES, () => 0.999999)
  let previous = picker().id
  for (let i = 0; i < 50; i += 1) {
    const current = picker().id
    assert.notEqual(current, previous, `第 ${i} 次连抽到同一句 ${current}`)
    previous = current
  }
})

test('只有一条台词时恒定返回它，不死循环', () => {
  const only: Quote = { id: 'only', jp: 'ひとつ', cn: '唯一' }
  const picker = createQuotePicker([only], () => 0.5)
  assert.equal(picker().id, 'only')
  assert.equal(picker().id, 'only')
})

test('空池直接报错，而不是返回 undefined', () => {
  assert.throws(() => createQuotePicker([]), /台词池为空/)
})

test('formatQuote 三种模式', () => {
  const q: Quote = { id: 'x', jp: 'ジョー', cn: '中文' }
  assert.equal(formatQuote(q, 'cn'), '中文')
  assert.equal(formatQuote(q, 'jp'), 'ジョー')
  assert.equal(formatQuote(q, 'both'), '中文\nジョー')
})
