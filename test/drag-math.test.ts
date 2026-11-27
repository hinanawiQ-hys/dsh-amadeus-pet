/**
 * 拖拽坐标测试。
 *
 * 重点是钉死之前的 bug：用窗口内坐标算位移时，窗口跟着光标走，
 * 增量被抵消，表现为"拖动不灵敏"。这里用屏幕坐标验证位移是对的。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { offsetForCursor, positionForCursor } from '../desktop/drag-math.mjs'

test('按下瞬间：算出光标相对窗口左上角的偏移', () => {
  const offset = offsetForCursor({ x: 1000, y: 700 }, { x: 900, y: 650 })
  assert.deepEqual(offset, { x: 100, y: 50 })
})

test('拖动中：窗口跟着光标走，位移量与光标一致', () => {
  const windowStart = { x: 900, y: 650 }
  const offset = offsetForCursor({ x: 1000, y: 700 }, windowStart)

  // 光标向右下移动 120 / 80
  const next = positionForCursor({ x: 1120, y: 780 }, offset)
  assert.deepEqual(next, { x: 1020, y: 730 })

  assert.equal(next.x - windowStart.x, 120, '窗口横向位移必须等于光标位移')
  assert.equal(next.y - windowStart.y, 80, '窗口纵向位移必须等于光标位移')
})

test('回归：窗口内坐标会把位移抵消（这是旧实现的病根）', () => {
  // 旧实现：delta = clientX - lastClientX。
  // 窗口跟着光标移动时，光标在窗口内的坐标几乎不变 → delta ≈ 0。
  const clientBefore = 120
  const clientAfter = 120
  assert.equal(clientAfter - clientBefore, 0, '窗口内坐标算出的增量恒为 0，所以拖不动')

  // 新实现用屏幕坐标，位移正常
  const offset = offsetForCursor({ x: 0, y: 0 }, { x: 0, y: 0 })
  const moved = positionForCursor({ x: 200, y: 150 }, offset)
  assert.deepEqual(moved, { x: 200, y: 150 })
})

test('多次移动不累积漂移（每次都从光标直接算）', () => {
  const offset = offsetForCursor({ x: 500, y: 500 }, { x: 480, y: 470 })
  let last = null
  for (let i = 0; i < 50; i += 1) {
    last = positionForCursor({ x: 500 + i * 7, y: 500 + i * 3 }, offset)
  }
  assert.deepEqual(last, { x: 480 + 49 * 7, y: 470 + 49 * 3 })
})

test('返回整数坐标（setPosition 不接受小数）', () => {
  const offset = offsetForCursor({ x: 10.6, y: 20.2 }, { x: 0, y: 0 })
  const next = positionForCursor({ x: 100.4, y: 200.9 }, offset)
  assert.equal(Number.isInteger(next.x), true)
  assert.equal(Number.isInteger(next.y), true)
})
