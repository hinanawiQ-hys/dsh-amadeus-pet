/**
 * 桌宠交互状态机（纯函数，零依赖、零 IO）。
 *
 * 需求原文的三步交互，精确建模为：
 *   1. 鼠标放在人物上            → 气泡出现，里面是随机一条牧濑红莉栖台词
 *   2. 点一下**气泡**            → 气泡内容换成余额 + 剩余 token
 *   3. 再点一下**气泡**          → 气泡消失
 *   并且点**人物**不推进任何相位（`character/click` 是显式空操作）。
 *
 * 之所以把人物和气泡拆成两个事件，是因为"点在哪个元素上"是交互契约的一部分，
 * 不能靠坐标或层级去猜——猜错就会出现"点人物也翻开余额"的 bug。
 *
 * @module dsh-amadeus-pet/src/core/machine
 */

import { INITIAL_SNAPSHOT } from './state.ts'
import type {
  PetEffect,
  PetEvent,
  PetSnapshot,
  PetStep,
  Quote,
} from './state.ts'

/** reducer 需要的外部依赖。 */
export interface MachineContext {
  /** 抽取下一条台词。 */
  readonly pickQuote: () => Quote
}

/**
 * 推进一步。必须是纯函数：同样的 (snapshot, event, ctx) 必须得到同样的结果，
 * 且不得修改传入的 snapshot。
 */
export function reduce(
  snapshot: PetSnapshot,
  event: PetEvent,
  ctx: MachineContext,
): PetStep {
  switch (event.kind) {
    // ---- 指针在人物上 ----
    case 'character/enter': {
      if (snapshot.phase !== 'hidden') {
        // 气泡已经开着（台词或余额），重新进入人物不该把内容换掉。
        return { snapshot, effects: [] }
      }
      const quote = ctx.pickQuote()
      return {
        snapshot: {
          ...snapshot,
          phase: 'quote',
          quote,
          info: null,
          status: 'idle',
          message: null,
          quoteCount: snapshot.quoteCount + 1,
        },
        effects: [],
      }
    }

    case 'character/leave': {
      // 余额页是"钉住"的：指针移开也保留，用点击气泡来收。
      if (snapshot.phase !== 'quote') return { snapshot, effects: [] }
      // 关键细节：从人物挪到气泡上也算 leave，这里是宽限计时而不是立刻隐藏，
      // 否则指针还没摸到气泡，气泡就没了，第二步永远点不到。
      return { snapshot, effects: [{ kind: 'schedule-hide' }] }
    }

    // ---- 指针在气泡上 ----
    case 'bubble/enter': {
      if (snapshot.phase !== 'quote') return { snapshot, effects: [] }
      return { snapshot, effects: [{ kind: 'cancel-hide' }] }
    }

    case 'bubble/leave': {
      if (snapshot.phase !== 'quote') return { snapshot, effects: [] }
      return { snapshot, effects: [{ kind: 'schedule-hide' }] }
    }

    // ---- 点击 ----
    case 'character/click': {
      // 显式空操作：点人物不推进相位。返回同一个 snapshot 引用，
      // 让"没有变化"在调用侧可被 `next === prev` 直接识别。
      return { snapshot, effects: [] }
    }

    case 'bubble/click': {
      if (snapshot.phase === 'quote') {
        // 第二步：台词 → 余额 + 剩余 token。
        return {
          snapshot: {
            ...snapshot,
            phase: 'info',
            info: null,
            status: 'loading',
            message: null,
          },
          effects: [{ kind: 'load-info' }],
        }
      }
      if (snapshot.phase === 'info') {
        // 第三步：余额 → 消失。
        return {
          snapshot: {
            ...snapshot,
            phase: 'hidden',
            quote: null,
            info: null,
            status: 'idle',
            message: null,
          },
          effects: [{ kind: 'cancel-hide' }],
        }
      }
      // 气泡没显示时，点到气泡位置没有任何东西可点。
      return { snapshot, effects: [] }
    }

    // ---- 异步数据 ----
    case 'data/loaded': {
      // 迟到响应保护：用户在加载中已经点了收起，就别再把气泡弹回来。
      if (snapshot.phase !== 'info') return { snapshot, effects: [] }
      const warnings = event.info.warnings
      const partial = warnings !== null && warnings.length > 0
      const bothFailed = event.info.balance === null && event.info.tokens === null
      return {
        snapshot: {
          ...snapshot,
          info: event.info,
          status: bothFailed ? 'failed' : partial ? 'partial' : 'ready',
          message: bothFailed
            ? (warnings?.join('；') ?? '数据获取失败')
            : partial
              ? (warnings?.join('；') ?? null)
              : null,
        },
        effects: [],
      }
    }

    case 'data/failed': {
      if (snapshot.phase !== 'info') return { snapshot, effects: [] }
      return {
        snapshot: {
          ...snapshot,
          info: null,
          status: 'failed',
          message: event.message,
        },
        effects: [],
      }
    }

    // ---- 超时与外部收起 ----
    case 'hide-timeout': {
      // 只收台词页；余额页必须靠点击气泡来收，避免"看着看着自己没了"。
      if (snapshot.phase !== 'quote') return { snapshot, effects: [] }
      return {
        snapshot: {
          ...snapshot,
          phase: 'hidden',
          quote: null,
          info: null,
          status: 'idle',
          message: null,
        },
        effects: [],
      }
    }

    case 'dismiss': {
      if (snapshot.phase === 'hidden') return { snapshot, effects: [] }
      return {
        snapshot: {
          ...snapshot,
          phase: 'hidden',
          quote: null,
          info: null,
          status: 'idle',
          message: null,
        },
        effects: [{ kind: 'cancel-hide' }],
      }
    }

    default: {
      // 穷尽性检查：新增事件忘记处理时这里会编译报错。
      const never: never = event
      throw new Error(`dsh-amadeus-pet: 未处理的事件 ${JSON.stringify(never)}`)
    }
  }
}
