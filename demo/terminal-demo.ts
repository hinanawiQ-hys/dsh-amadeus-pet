/**
 * 终端演示：不写前端也能把功能跑给你看。
 *
 *   node demo/terminal-demo.ts          # 交互模式，按提示输入事件
 *   node demo/terminal-demo.ts --auto   # 自动跑一遍三步交互然后退出（适合验证）
 *
 * 这里的数据源是假的（照 DSH 的真实返回形状造的），
 * 目的是验证「交互 + 取数 + 渲染文案」这条链路，不是验证 DSH 接口。
 */

import { createInterface } from 'node:readline'

import { formatInfoLines } from '../src/core/format.ts'
import { formatQuote } from '../src/core/quotes.ts'
import type { PetSnapshot } from '../src/core/state.ts'
import { PetController } from '../src/pet-controller.ts'
import type { PetDataPorts } from '../src/data/ports.ts'

/** 照 DSH 形状造的假数据源。 */
function demoPorts(options: { failBalance?: boolean } = {}): PetDataPorts {
  return {
    balance: {
      label: 'DSH 账号余额',
      query: async () => {
        await new Promise((r) => setTimeout(r, 120)) // 模拟一次网络往返
        if (options.failBalance) throw new Error('未登录 DSH 平台账号')
        return { wallets: [{ currency: 'CNY', total: '12.34', granted: '2.00' }], source: 'account' }
      },
    },
    tokens: {
      label: '剩余 token',
      query: async () => ({
        contextWindow: 128_000,
        used: 30_000,
        remaining: 98_000,
        remainingPercent: 76.5625,
        sessionTotalTokens: 41_000,
        accuracy: 'provider',
      }),
    },
  }
}

function render(snapshot: PetSnapshot): string {
  const lines: string[] = []

  if (snapshot.phase === 'hidden') {
    lines.push('  (气泡已收起)')
    return lines.join('\n')
  }

  if (snapshot.phase === 'quote' && snapshot.quote !== null) {
    const [cn = '', jp = ''] = formatQuote(snapshot.quote, 'both').split('\n')
    lines.push(`  ╭─────────────────────────────╮`)
    lines.push(`  │ ${cn}`)
    lines.push(`  │ ${jp}`)
    lines.push(`  ╰─────────────────────────────╯`)
    return lines.join('\n')
  }

  if (snapshot.phase === 'info') {
    lines.push(`  ╭─────────────────────────────╮`)
    if (snapshot.status === 'loading') {
      lines.push('  │ 查询中…')
    } else {
      const { balance, tokens } = formatInfoLines(
        snapshot.info?.balance ?? null,
        snapshot.info?.tokens ?? null,
      )
      lines.push(`  │ 余额：${balance}`)
      lines.push(`  │ ${tokens}`)
      if (snapshot.message !== null) lines.push(`  │ ⚠ ${snapshot.message}`)
    }
    lines.push(`  ╰─────────────────────────────╯`)
    return lines.join('\n')
  }

  return '  (未知状态)'
}

/** 跑一段脚本化的事件序列，打印每一步。 */
async function autoRun(): Promise<void> {
  const pet = new PetController({ ports: demoPorts(), hideDelayMs: 60 })
  pet.subscribe(() => {}) // 订阅只是为了让控制器热起来

  const steps: Array<{ label: string; run: () => void; waitMs?: number }> = [
    { label: '① 鼠标放在人物上', run: () => pet.dispatch({ kind: 'character/enter' }) },
    { label: '② 指针离开人物（宽限计时开始）', run: () => pet.dispatch({ kind: 'character/leave' }) },
    { label: '③ 指针落到气泡上（取消隐藏）', run: () => pet.dispatch({ kind: 'bubble/enter' }) },
    { label: '④ 点一下【气泡】→ 查余额', run: () => pet.dispatch({ kind: 'bubble/click' }), waitMs: 200 },
    { label: '⑤ 再点一下【气泡】→ 收起', run: () => pet.dispatch({ kind: 'bubble/click' }) },
    { label: '⑥ 重新 hover，看是否换了一句', run: () => pet.dispatch({ kind: 'character/enter' }) },
    { label: '⑦ 点【人物】本体（不该有任何变化）', run: () => pet.dispatch({ kind: 'character/click' }) },
  ]

  for (const step of steps) {
    step.run()
    if (step.waitMs !== undefined) await new Promise((r) => setTimeout(r, step.waitMs))
    console.log(`\n${step.label}  [phase=${pet.snapshot.phase} status=${pet.snapshot.status}]`)
    console.log(render(pet.snapshot))
  }

  pet.dispose()
}

/** 交互模式。 */
async function interactive(): Promise<void> {
  const pet = new PetController({ ports: demoPorts(), hideDelayMs: 1500 })
  pet.subscribe((snapshot) => {
    process.stdout.write(`\r\x1b[2K${render(snapshot)}\n`)
  })

  console.log('命令：')
  console.log('  h = 鼠标放到人物上      l = 鼠标离开人物')
  console.log('  p = 点气泡（气泡上点）  c = 点人物本体')
  console.log('  q = 退出\n')

  const rl = createInterface({ input: process.stdin, output: process.stdout })
  rl.on('line', (line) => {
    const cmd = line.trim()
    if (cmd === 'q') {
      rl.close()
      return
    }
    const event =
      cmd === 'h'
        ? ({ kind: 'character/enter' } as const)
        : cmd === 'l'
          ? ({ kind: 'character/leave' } as const)
          : cmd === 'p'
            ? ({ kind: 'bubble/click' } as const)
            : cmd === 'c'
              ? ({ kind: 'character/click' } as const)
              : null
    if (event === null) {
      console.log('  ? 不认识这个命令')
      return
    }
    pet.dispatch(event)
  })

  await new Promise<void>((resolve) => rl.on('close', resolve))
  pet.dispose()
}

if (process.argv.includes('--auto') || !process.stdin.isTTY) {
  await autoRun()
} else {
  await interactive()
}
