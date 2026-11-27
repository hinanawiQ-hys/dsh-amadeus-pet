/**
 * 控制器测试：副作用真的被执行了才算功能通。
 *
 * 这里用真实计时器（延迟设很小），覆盖"移出→落到气泡→点开→收起"的完整链路。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PetController } from '../src/pet-controller.ts'
import type { BalanceQuery, TokenQuery } from '../src/data/ports.ts'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function makePorts(overrides: { balance?: BalanceQuery | null; tokens?: TokenQuery | null } = {}) {
  const calls = { balance: 0, tokens: 0 }
  const balance: BalanceQuery = overrides.balance ?? {
    label: '余额',
    query: async () => {
      calls.balance += 1
      return { wallets: [{ currency: 'CNY', total: '7.77' }], source: 'account' }
    },
  }
  const tokens: TokenQuery = overrides.tokens ?? {
    label: '剩余 token',
    query: async () => {
      calls.tokens += 1
      return {
        contextWindow: 64_000,
        used: 4_000,
        remaining: 60_000,
        remainingPercent: 93.75,
        sessionTotalTokens: 4_000,
        accuracy: 'provider',
      }
    },
  }
  return { ports: { balance, tokens }, calls }
}

test('完整三步：hover → 点气泡看余额 → 再点气泡收起', async () => {
  const { ports } = makePorts()
  const pet = new PetController({ ports })

  pet.dispatch({ kind: 'character/enter' })
  assert.equal(pet.snapshot.phase, 'quote')
  assert.ok(pet.snapshot.quote !== null)

  pet.dispatch({ kind: 'bubble/click' })
  assert.equal(pet.snapshot.phase, 'info')
  assert.equal(pet.snapshot.status, 'loading')

  await sleep(20)
  assert.equal(pet.snapshot.status, 'ready')
  assert.equal(pet.snapshot.info?.balance?.wallets[0]!.total, '7.77')
  assert.equal(pet.snapshot.info?.tokens?.remaining, 60_000)

  pet.dispatch({ kind: 'bubble/click' })
  assert.equal(pet.snapshot.phase, 'hidden')
  pet.dispose()
})

test('点人物不会触发任何取数', async () => {
  const { ports, calls } = makePorts()
  const pet = new PetController({ ports })

  pet.dispatch({ kind: 'character/enter' })
  pet.dispatch({ kind: 'character/click' })
  pet.dispatch({ kind: 'character/click' })
  await sleep(20)

  assert.equal(pet.snapshot.phase, 'quote')
  assert.equal(calls.balance, 0, '点人物不应该去查余额')
  assert.equal(calls.tokens, 0)
  pet.dispose()
})

test('指针从人物挪到气泡：宽限计时被取消，气泡不会消失', async () => {
  const { ports } = makePorts()
  const pet = new PetController({ ports, hideDelayMs: 30 })

  pet.dispatch({ kind: 'character/enter' })
  pet.dispatch({ kind: 'character/leave' }) // 指针离开人物
  pet.dispatch({ kind: 'bubble/enter' }) // 落到气泡上
  await sleep(80)

  assert.equal(pet.snapshot.phase, 'quote', '气泡必须还在，否则点不到')
  pet.dispose()
})

test('指针离开且没落到气泡：宽限到点后气泡消失', async () => {
  const { ports } = makePorts()
  const pet = new PetController({ ports, hideDelayMs: 20 })

  pet.dispatch({ kind: 'character/enter' })
  pet.dispatch({ kind: 'character/leave' })
  await sleep(60)

  assert.equal(pet.snapshot.phase, 'hidden')
  pet.dispose()
})

test('余额页不会被宽限计时收掉', async () => {
  const { ports } = makePorts()
  const pet = new PetController({ ports, hideDelayMs: 10 })

  pet.dispatch({ kind: 'character/enter' })
  pet.dispatch({ kind: 'bubble/click' })
  await sleep(30)
  pet.dispatch({ kind: 'character/leave' })
  await sleep(40)

  assert.equal(pet.snapshot.phase, 'info', '余额要用户自己点掉')
  pet.dispose()
})

test('订阅者能收到变化，订阅可以取消', async () => {
  const { ports } = makePorts()
  const pet = new PetController({ ports })
  const seen: string[] = []
  const off = pet.subscribe((s) => seen.push(s.phase))

  pet.dispatch({ kind: 'character/enter' })
  off()
  pet.dispatch({ kind: 'bubble/click' })

  assert.deepEqual(seen, ['quote'])
  pet.dispose()
})

test('单路失败时气泡仍能显示另一路（partial）', async () => {
  const { ports } = makePorts({
    balance: { label: '余额', query: async () => { throw new Error('没登录') } },
  })
  const pet = new PetController({ ports })

  pet.dispatch({ kind: 'character/enter' })
  pet.dispatch({ kind: 'bubble/click' })
  await sleep(20)

  assert.equal(pet.snapshot.status, 'partial')
  assert.equal(pet.snapshot.info?.balance, null)
  assert.equal(pet.snapshot.info?.tokens?.remaining, 60_000)
  assert.match(pet.snapshot.message ?? '', /没登录/)
  pet.dispose()
})

test('dispose 之后不再响应事件', async () => {
  const { ports } = makePorts()
  const pet = new PetController({ ports })
  pet.dispose()

  pet.dispatch({ kind: 'character/enter' })
  assert.equal(pet.snapshot.phase, 'hidden')
})
