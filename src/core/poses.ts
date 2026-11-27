/**
 * 状态 → 精灵图 的映射：把 {@link PetSnapshot} 翻译成该显示哪张图。
 *
 * 生成的六张动作各自对应一个明确的产品语义，不做"随机换图"那种花活：
 *
 * | 文件 | 语义 | 什么时候显示 |
 * | --- | --- | --- |
 * | pose-01-idle | 站立待机 | 没气泡、也没在说话 |
 * | pose-02-talk | 说话 | 气泡里是台词 |
 * | pose-05-info | 拿账本讲道理 | 气泡里是余额 + 剩余 token |
 * | pose-03-tsundere | 抱臂别过头 | 数据全挂了（她懒得解释） |
 * | pose-04-pat | 被摸头炸毛 | 预留给"摸头"交互 |
 * | pose-06-sleepy | 打瞌睡 | 预留给"长时间无操作 / DSH 离线" |
 *
 * 后两张暂时没有对应的状态，留作扩展——它们已经在 assets/poses/ 里，
 * 接上新的交互只需要加一条映射，不用重新画图。
 *
 * @module dsh-amadeus-pet/src/core/poses
 */

import type { PetSnapshot } from './state.ts'

/** 精灵图文件名（相对于 assets/poses/）。 */
export type PoseName =
  | 'pose-01-idle'
  | 'pose-02-talk'
  | 'pose-03-tsundere'
  | 'pose-04-pat'
  | 'pose-05-info'
  | 'pose-06-sleepy'

/** 全部可用动作，顺序即展示顺序。 */
export const ALL_POSES: readonly PoseName[] = Object.freeze([
  'pose-01-idle',
  'pose-02-talk',
  'pose-03-tsundere',
  'pose-04-pat',
  'pose-05-info',
  'pose-06-sleepy',
])

/** 由快照决定当前该显示哪张图。 */
export function poseForSnapshot(snapshot: PetSnapshot): PoseName {
  switch (snapshot.phase) {
    case 'quote':
      return 'pose-02-talk'

    case 'info':
      // 数据两路都挂了：换成抱臂嫌弃脸，比空空如也更像她的反应。
      if (snapshot.status === 'failed') return 'pose-03-tsundere'
      return 'pose-05-info'

    case 'hidden':
    default:
      return 'pose-01-idle'
  }
}

/** 拼出可直接喂给 <img src> 的路径。 */
export function poseUrl(pose: PoseName, base = 'assets/poses'): string {
  return `${base.replace(/\/$/, '')}/${pose}.png`
}
