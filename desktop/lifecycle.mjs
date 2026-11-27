/**
 * 生命周期：判断某个进程还在不在，以及"父进程没了就执行回调"的看门狗。
 *
 * 桌宠用它跟随 DSH：DSH 退出（包括崩溃）后，桌宠自己发现父进程消失就退出，
 * 不依赖 DSH 是否来得及发 SIGTERM。
 */

/**
 * 进程是否存活。
 *
 * `process.kill(pid, 0)` 只探测不发信号：
 *   - 正常 → true
 *   - ESRCH（不存在）→ false
 *   - EPERM（存在但没权限）→ true，不能当成死了
 *
 * 非法 pid 视为"活的"，避免误杀。
 */
export function isProcessAlive(pid, killImpl = process.kill) {
  if (!Number.isInteger(pid) || pid <= 0) return true
  try {
    killImpl(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

/**
 * 启动父进程看门狗。
 *
 * @returns 停止函数
 */
export function startParentWatch(pid, options = {}) {
  const {
    onGone,
    intervalMs = 1500,
    isAlive = isProcessAlive,
    scheduler = { setInterval, clearInterval },
  } = options

  if (!Number.isInteger(pid) || pid <= 0) {
    // 没给 pid 就不监视（手动启动的场景）
    return () => {}
  }

  let stopped = false

  const timer = scheduler.setInterval(() => {
    if (stopped) return
    if (!isAlive(pid)) {
      stopped = true
      scheduler.clearInterval(timer)
      onGone()
    }
  }, intervalMs)

  timer?.unref?.()

  return () => {
    stopped = true
    scheduler.clearInterval(timer)
  }
}
