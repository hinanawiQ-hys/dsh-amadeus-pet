/**
 * 插件启停测试：不真的开 Electron，用注入的 spawn 验证参数与清理行为。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { spawnPet, stopPet } from '../plugin/spawn-pet.mjs'

function fakeChild() {
  const calls = []
  return {
    pid: 4242,
    killed: false,
    unrefCalled: false,
    unref() {
      this.unrefCalled = true
    },
    kill(signal) {
      calls.push(signal)
      this.killed = true
      return true
    },
    on() {},
    calls,
  }
}

test('启动参数带上父进程 pid（桌宠据此跟随 DSH 生命周期）', () => {
  const child = fakeChild()
  let seen = null
  const spawnImpl = (command, args, options) => {
    seen = { command, args, options }
    return child
  }

  spawnPet({
    electron: '/path/to/Electron',
    main: '/pet/desktop/main.mjs',
    parentPid: 777,
    cwd: '/pet',
    env: { FOO: 'bar', ELECTRON_RUN_AS_NODE: '1' },
    spawnImpl,
  })

  assert.equal(seen.command, '/path/to/Electron')
  assert.deepEqual(seen.args, ['/pet/desktop/main.mjs', '--parent-pid=777'])
  assert.equal(seen.options.detached, true, '必须脱离，否则 DSH 退出会连带杀掉')
  assert.equal(seen.options.cwd, '/pet')
})

test('启动时必须剥掉 ELECTRON_RUN_AS_NODE（否则 Electron 退化成 Node 直接崩）', () => {
  const child = fakeChild()
  let seen = null
  spawnPet({
    electron: '/path/to/Electron',
    main: '/pet/desktop/main.mjs',
    parentPid: 1,
    cwd: '/pet',
    env: { ELECTRON_RUN_AS_NODE: '1', KEEP: 'me' },
    spawnImpl: (_c, _a, options) => {
      seen = options
      return child
    },
  })

  assert.equal('ELECTRON_RUN_AS_NODE' in seen.env, false, '这个变量必须被移除')
  assert.equal(seen.env.KEEP, 'me', '其他环境变量要保留')
})

test('没有父进程 pid 时也能启动（手动运行场景）', () => {
  const child = fakeChild()
  let args = null
  spawnPet({
    electron: '/path/to/Electron',
    main: '/pet/desktop/main.mjs',
    cwd: '/pet',
    env: {},
    spawnImpl: (_c, a) => {
      args = a
      return child
    },
  })
  assert.deepEqual(args, ['/pet/desktop/main.mjs'])
})

test('停止时发 SIGTERM（先礼后兵，避免残留窗口）', () => {
  const child = fakeChild()
  const stopped = stopPet(child)
  assert.equal(stopped, true)
  assert.deepEqual(child.calls, ['SIGTERM'])
})

test('已经死掉的进程不会被重复 kill', () => {
  const child = fakeChild()
  child.killed = true
  assert.equal(stopPet(child), false)
  assert.deepEqual(child.calls, [])
})

test('缺参数时明确报错，而不是静默启动失败', () => {
  assert.throws(() => spawnPet({ electron: '', main: '/x', cwd: '/pet' }), /缺少 Electron/)
  assert.throws(() => spawnPet({ electron: '/bin/e', main: '', cwd: '/pet' }), /缺少桌宠入口/)
})
