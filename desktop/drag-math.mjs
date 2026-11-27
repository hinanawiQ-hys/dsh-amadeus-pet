/**
 * 拖拽坐标计算（纯函数，方便测试）。
 *
 * 之前踩过的坑：用窗口内坐标（clientX/clientY）算位移。
 * 窗口本身跟着光标移动，窗口内坐标几乎不变，算出来的增量接近 0，
 * 手感就是"拖动不灵敏 / 拖不动"。
 *
 * 正确做法：用屏幕坐标 + 按下瞬间的抓取偏移，
 * 每次用「光标位置 − 偏移」直接定位窗口，不做增量累积，也就没有漂移。
 */

/** 按下瞬间：光标相对窗口左上角的偏移。 */
export function offsetForCursor(cursor, windowPosition) {
  return {
    x: Math.round(cursor.x) - Math.round(windowPosition.x),
    y: Math.round(cursor.y) - Math.round(windowPosition.y),
  }
}

/** 拖动中：根据当前光标与偏移算出窗口应该在哪。 */
export function positionForCursor(cursor, offset) {
  return {
    x: Math.round(cursor.x) - offset.x,
    y: Math.round(cursor.y) - offset.y,
  }
}
