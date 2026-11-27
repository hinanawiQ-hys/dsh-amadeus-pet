/**
 * 动作映射测试：状态变了图必须跟着变，而且不能出现缺图或尺寸不一。
 */

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import { ALL_POSES, poseForSnapshot, poseUrl } from '../src/core/poses.ts'
import { INITIAL_SNAPSHOT } from '../src/core/state.ts'
import type { PetSnapshot } from '../src/core/state.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const POSES_DIR = join(HERE, '..', 'assets', 'poses')

test('每个动作名都有对应的实体文件', () => {
  for (const pose of ALL_POSES) {
    const file = join(POSES_DIR, `${pose}.png`)
    assert.ok(existsSync(file), `缺图：${pose}.png`)
    assert.ok(readFileSync(file).byteLength > 1000, `${pose}.png 太小，可能是空图`)
  }
})

test('没有气泡时显示待机', () => {
  assert.equal(poseForSnapshot(INITIAL_SNAPSHOT), 'pose-01-idle')
})

test('台词页显示说话动作', () => {
  const snapshot: PetSnapshot = {
    ...INITIAL_SNAPSHOT,
    phase: 'quote',
    quote: { id: 'x', jp: 'テスト', cn: '测试' },
  }
  assert.equal(poseForSnapshot(snapshot), 'pose-02-talk')
})

test('余额页显示拿账本的动作（loading/ready/partial 都一样）', () => {
  for (const status of ['loading', 'ready', 'partial'] as const) {
    const snapshot: PetSnapshot = { ...INITIAL_SNAPSHOT, phase: 'info', status }
    assert.equal(poseForSnapshot(snapshot), 'pose-05-info', `status=${status} 应该用账本动作`)
  }
})

test('数据全挂时换成抱臂嫌弃脸', () => {
  const snapshot: PetSnapshot = {
    ...INITIAL_SNAPSHOT,
    phase: 'info',
    status: 'failed',
    message: '挂了',
  }
  assert.equal(poseForSnapshot(snapshot), 'pose-03-tsundere')
})

test('poseUrl 拼接正确，末尾斜杠不会拼出双斜杠', () => {
  assert.equal(poseUrl('pose-01-idle'), 'assets/poses/pose-01-idle.png')
  assert.equal(poseUrl('pose-01-idle', 'assets/poses/'), 'assets/poses/pose-01-idle.png')
})

test('六张图尺寸统一（换图时不能跳位）', () => {
  for (const pose of ALL_POSES) {
    const buf = readFileSync(join(POSES_DIR, `${pose}.png`))
    // PNG 头：IHDR 宽高各 4 字节，偏移 16 / 20
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    assert.equal(width, 720, `${pose} 宽度应统一为 720`)
    assert.equal(height, 1000, `${pose} 高度应统一为 1000`)
  }
})

test('六张图都是带透明通道的 RGBA（color type 6）', () => {
  for (const pose of ALL_POSES) {
    const buf = readFileSync(join(POSES_DIR, `${pose}.png`))
    const colorType = buf.readUInt8(25)
    assert.equal(colorType, 6, `${pose} 不是 RGBA，贴桌面会有底色`)
  }
})
