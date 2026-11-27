/**
 * 交互契约测试：这些用例就是需求的字面翻译，改坏了必须红。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { reduce } from '../src/core/machine.ts'
import { INITIAL_SNAPSHOT } from '../src/core/state.ts'
import type { PetEvent, PetSnapshot, Quote } from '../src/core/state.ts'

const QUOTE_A: Quote = { id: 'a', jp: 'テストA', cn: '测试A' }
const QUOTE_B: Quote = { id: 'b', jp: 'テストB', cn: '测试B' }

/** 按顺序吐出固定台词，便于断言。 */
function contextOf(...quotes: Quote[]) {
  let index = 0
  return {
    pickQuote: () => {
      const q = quotes[index % quotes.length]!
      index += 1
      return q
    },
  }
}

/** 连续推进一串事件。 */
function run(events: readonly PetEvent[], start: PetSnapshot = INITIAL_SNAPSHOT, ctx = contextOf(QUOTE_A)): PetSnapshot {
  let state = start
  for (const event of events) state = reduce(state, event, ctx).snapshot
  return state
}

test('初始状态：什么都不显示', () => {
  assert.equal(INITIAL_SNAPSHOT.phase, 'hidden')
  assert.equal(INITIAL_SNAPSHOT.quote, null)
  assert.equal(INITIAL_SNAPSHOT.info, null)
})

test('第一步：鼠标放在人物上 → 气泡显示随机台词', () => {
  const step = reduce(INITIAL_SNAPSHOT, { kind: 'character/enter' }, contextOf(QUOTE_A))
  assert.equal(step.snapshot.phase, 'quote')
  assert.deepEqual(step.snapshot.quote, QUOTE_A)
  assert.equal(step.snapshot.quoteCount, 1)
})

test('第二步：点气泡 → 切到余额页并触发取数', () => {
  const afterHover = run([{ kind: 'character/enter' }])
  const step = reduce(afterHover, { kind: 'bubble/click' }, contextOf(QUOTE_A))

  assert.equal(step.snapshot.phase, 'info')
  assert.equal(step.snapshot.status, 'loading')
  assert.deepEqual(step.effects, [{ kind: 'load-info' }])
})

test('第三步：再点气泡 → 气泡消失', () => {
  const state = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  assert.equal(state.phase, 'info')

  const step = reduce(state, { kind: 'bubble/click' }, contextOf(QUOTE_A))
  assert.equal(step.snapshot.phase, 'hidden')
  assert.equal(step.snapshot.quote, null)
  assert.equal(step.snapshot.info, null)
})

test('点人物不推进相位：台词页点人物仍是台词页，且快照对象不变', () => {
  const state = run([{ kind: 'character/enter' }])
  const step = reduce(state, { kind: 'character/click' }, contextOf(QUOTE_B))

  assert.equal(step.snapshot.phase, 'quote')
  // 引用相同 = 调用侧可以据此判定"没变化"，不会白重渲染
  assert.equal(step.snapshot, state)
  assert.deepEqual(step.effects, [])
})

test('点人物不推进相位：余额页点人物不收起、也不回到台词', () => {
  const state = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  const step = reduce(state, { kind: 'character/click' }, contextOf(QUOTE_B))

  assert.equal(step.snapshot.phase, 'info')
  assert.equal(step.snapshot, state)
})

test('连点人物多次也永远不会出现余额页（模拟手指乱戳人物）', () => {
  const state = run([
    { kind: 'character/enter' },
    { kind: 'character/click' },
    { kind: 'character/click' },
    { kind: 'character/click' },
  ])
  assert.equal(state.phase, 'quote')
})

test('指针从人物挪到气泡：移出只排程，不立刻隐藏（否则点不到气泡）', () => {
  const state = run([{ kind: 'character/enter' }])
  const leave = reduce(state, { kind: 'character/leave' }, contextOf(QUOTE_A))

  assert.equal(leave.snapshot.phase, 'quote', '移出人物后气泡必须还在')
  assert.deepEqual(leave.effects, [{ kind: 'schedule-hide' }])

  // 指针落到气泡上 → 取消隐藏
  const enterBubble = reduce(leave.snapshot, { kind: 'bubble/enter' }, contextOf(QUOTE_A))
  assert.deepEqual(enterBubble.effects, [{ kind: 'cancel-hide' }])
  assert.equal(enterBubble.snapshot.phase, 'quote')
})

test('宽限到点：台词页隐藏；余额页不隐藏（余额要用户自己点掉）', () => {
  const quotePage = run([{ kind: 'character/enter' }])
  const hidden = reduce(quotePage, { kind: 'hide-timeout' }, contextOf(QUOTE_A))
  assert.equal(hidden.snapshot.phase, 'hidden')

  const infoPage = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  const stillInfo = reduce(infoPage, { kind: 'hide-timeout' }, contextOf(QUOTE_A))
  assert.equal(stillInfo.snapshot.phase, 'info')
})

test('数据回来：两路都成功 → ready', () => {
  const state = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  const step = reduce(
    state,
    {
      kind: 'data/loaded',
      info: {
        balance: { wallets: [{ currency: 'CNY', total: '12.34' }], source: 'official-api' },
        tokens: {
          contextWindow: 128_000,
          used: 30_000,
          remaining: 98_000,
          remainingPercent: 76.5625,
          sessionTotalTokens: 41_000,
          accuracy: 'provider',
        },
        warnings: null,
      },
    },
    contextOf(QUOTE_A),
  )

  assert.equal(step.snapshot.phase, 'info')
  assert.equal(step.snapshot.status, 'ready')
  assert.equal(step.snapshot.message, null)
})

test('数据部分失败：仍显示拿到的那一路，状态为 partial 并带原因', () => {
  const state = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  const step = reduce(
    state,
    {
      kind: 'data/loaded',
      info: {
        balance: null,
        tokens: {
          contextWindow: 128_000,
          used: 1_000,
          remaining: 127_000,
          remainingPercent: 99.2,
          sessionTotalTokens: 1_000,
          accuracy: 'provider',
        },
        warnings: ['DeepSeek 官方余额: 未配置 DEEPSEEK_API_KEY'],
      },
    },
    contextOf(QUOTE_A),
  )

  assert.equal(step.snapshot.status, 'partial')
  assert.equal(step.snapshot.info?.tokens?.remaining, 127_000)
  assert.match(step.snapshot.message ?? '', /DEEPSEEK_API_KEY/)
})

test('数据全挂：状态 failed 并给出原因，绝不伪造数字', () => {
  const state = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  const step = reduce(
    state,
    { kind: 'data/loaded', info: { balance: null, tokens: null, warnings: ['两路都挂了'] } },
    contextOf(QUOTE_A),
  )

  assert.equal(step.snapshot.status, 'failed')
  assert.equal(step.snapshot.message, '两路都挂了')
})

test('迟到响应保护：加载中已经收起，数据回来不准把气泡弹出来', () => {
  const loading = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  const dismissed = reduce(loading, { kind: 'bubble/click' }, contextOf(QUOTE_A)).snapshot
  assert.equal(dismissed.phase, 'hidden')

  const late = reduce(
    dismissed,
    {
      kind: 'data/loaded',
      info: {
        balance: { wallets: [{ currency: 'CNY', total: '1.00' }], source: 'account' },
        tokens: null,
        warnings: ['剩余 token: 未配置'],
      },
    },
    contextOf(QUOTE_A),
  )

  assert.equal(late.snapshot.phase, 'hidden')
  assert.equal(late.snapshot, dismissed)
})

test('dismiss 可以从任何相位收起', () => {
  const infoPage = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  const step = reduce(infoPage, { kind: 'dismiss' }, contextOf(QUOTE_A))
  assert.equal(step.snapshot.phase, 'hidden')
  assert.deepEqual(step.effects, [{ kind: 'cancel-hide' }])
})

test('取数失败事件只作用在余额页', () => {
  const quotePage = run([{ kind: 'character/enter' }])
  const noop = reduce(quotePage, { kind: 'data/failed', message: 'x' }, contextOf(QUOTE_A))
  assert.equal(noop.snapshot.phase, 'quote')
  assert.equal(noop.snapshot.status, 'idle')

  const infoPage = run([{ kind: 'character/enter' }, { kind: 'bubble/click' }])
  const failed = reduce(infoPage, { kind: 'data/failed', message: '网络炸了' }, contextOf(QUOTE_A))
  assert.equal(failed.snapshot.status, 'failed')
  assert.equal(failed.snapshot.message, '网络炸了')
})

test('完整一轮：hover → 点气泡 → 点气泡 → 再 hover 能重新开始', () => {
  const ctx = contextOf(QUOTE_A, QUOTE_B)
  let state = INITIAL_SNAPSHOT

  state = reduce(state, { kind: 'character/enter' }, ctx).snapshot
  assert.deepEqual(state.quote, QUOTE_A)

  state = reduce(state, { kind: 'bubble/click' }, ctx).snapshot
  assert.equal(state.phase, 'info')

  state = reduce(state, { kind: 'bubble/click' }, ctx).snapshot
  assert.equal(state.phase, 'hidden')

  state = reduce(state, { kind: 'character/enter' }, ctx).snapshot
  assert.equal(state.phase, 'quote')
  assert.deepEqual(state.quote, QUOTE_B, '第二轮应该换一句台词')
  assert.equal(state.quoteCount, 2)
})

test('reducer 不修改传入的快照', () => {
  const frozen = Object.freeze({ ...INITIAL_SNAPSHOT })
  const step = reduce(frozen, { kind: 'character/enter' }, contextOf(QUOTE_A))
  assert.notEqual(step.snapshot, frozen)
  assert.equal(frozen.phase, 'hidden')
})
