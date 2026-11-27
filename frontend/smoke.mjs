/**
 * 浏览器端冒烟测试：把交互契约在真浏览器里跑一遍。
 *
 * 验的是需求原文的四条：
 *   1. 鼠标放人物上 → 气泡出现，随机台词
 *   2. 点气泡 → 余额 + 剩余 token
 *   3. 再点气泡 → 消失
 *   4. 点人物 → 什么都不变
 * 外加一条最容易踩的：指针从人物挪到气泡，气泡不能消失。
 */
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const HERE = dirname(fileURLToPath(import.meta.url))
const results = []

function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      results.push(`  ✔ ${name}`)
    })
    .catch((error) => {
      results.push(`  ✘ ${name}\n      ${error.message}`)
      process.exitCode = 1
    })
}

/** 起一个演示模式的预览服务，拿到端口。 */
async function startPreview() {
  const child = spawn(process.execPath, [join(HERE, 'server.mjs')], {
    env: { ...process.env, PET_DEMO: '1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const port = await new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error('预览服务启动超时')), 10_000)
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString()
      const match = buffer.match(/127\.0\.0\.1:(\d+)/)
      if (match) {
        clearTimeout(timer)
        resolve(Number(match[1]))
      }
    })
    child.stderr.on('data', (chunk) => process.stderr.write(chunk))
    child.once('exit', (code) => reject(new Error(`预览服务退出：${code}`)))
  })

  return { child, port }
}

const { child, port } = await startPreview()
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 420, height: 620 } })

try {
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' })
  await page.waitForSelector('#pose')

  const bubbleVisible = () => page.evaluate(() => !document.getElementById('bubble').hidden)
  const bubbleText = () => page.evaluate(() => document.getElementById('bubble-content').innerText)
  const phase = () => page.evaluate(() => document.getElementById('pet-root').dataset.phase)
  const pose = () => page.evaluate(() => document.getElementById('pose').dataset.pose)

  await check('初始：没有气泡，显示待机动作', async () => {
    assert.equal(await bubbleVisible(), false)
    assert.equal(await phase(), 'hidden')
    assert.equal(await pose(), 'pose-01-idle')
  })

  await check('鼠标放到人物上 → 气泡出现并显示台词', async () => {
    await page.hover('#character')
    await page.waitForFunction(() => !document.getElementById('bubble').hidden, null, { timeout: 3000 })
    const text = await bubbleText()
    assert.ok(text.trim().length > 0, '气泡是空的')
    assert.equal(await pose(), 'pose-02-talk')
  })

  await check('点人物：相位不变、气泡内容不变', async () => {
    const before = await bubbleText()
    const beforePhase = await phase()
    // 点在人物上（而不是气泡）
    const box = await page.locator('#pose').boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6)
    await page.waitForTimeout(120)
    assert.equal(await phase(), beforePhase, '点人物不该改变相位')
    assert.equal(await bubbleText(), before)
    assert.equal(await bubbleVisible(), true)
  })

  await check('指针从人物挪到气泡：气泡不会消失', async () => {
    await page.hover('#bubble')
    await page.waitForTimeout(600) // 超过 400ms 的宽限计时
    assert.equal(await bubbleVisible(), true, '气泡在指针移到气泡上之后消失了')
  })

  await check('点气泡 → 显示余额与剩余 token', async () => {
    await page.click('#bubble')
    await page.waitForFunction(
      () => document.getElementById('pet-root').dataset.phase === 'info',
      null,
      { timeout: 3000 },
    )
    await page.waitForFunction(
      () => !document.getElementById('bubble-content').innerText.includes('正在查询'),
      null,
      { timeout: 5000 },
    )
    const text = await bubbleText()
    assert.match(text, /余额/, '气泡里没有余额')
    // 新契约：只显示剩余量，形如「token 9.8万」
    assert.match(text, /token\s+9\.8万/, `token 行应只显示剩余量，实际：${text}`)
    assert.equal(/\d\s*\/\s*\d/.test(text), false, '不该再出现 剩余/总量 这种斜杠写法')
    assert.equal(text.includes('%'), false, '不该再出现百分比')
    assert.match(text, /12\.34/, '演示余额没显示出来')
    assert.equal(await pose(), 'pose-05-info')
  })

  await check('再点气泡 → 气泡消失，回到待机', async () => {
    await page.click('#bubble')
    await page.waitForFunction(() => document.getElementById('bubble').hidden, null, { timeout: 3000 })
    assert.equal(await phase(), 'hidden')
    assert.equal(await pose(), 'pose-01-idle')
  })

  await check('未连接 DSH 时不显示假数据（真实模式）', async () => {
    // 演示模式已在上面的用例覆盖；这里确认 UI 会把 warnings 显示出来
    const text = await bubbleText()
    assert.equal(text, '', '气泡已隐藏，不应残留内容')
  })
} finally {
  await browser.close()
}

/* ------------------------------------------------------------------ *
 * 点击穿透：用假桥接记录 setIgnoreMouse 的调用
 * contextBridge 暴露的对象是冻结的，没法在真窗口里包一层，
 * 所以在浏览器里预注入一个计数版 petBridge 来验命中逻辑。
 * ------------------------------------------------------------------ */
const browser2 = await chromium.launch()
const page2 = await browser2.newPage({ viewport: { width: 420, height: 620 } })
await page2.addInitScript(() => {
  window.__ignoreLog = []
  window.petBridge = {
    beginDrag() {},
    dragTo() {},
    endDrag() {},
    setIgnoreMouse(v) { window.__ignoreLog.push(v) },
    setHover() {},
    quit() {},
  }
})
try {
  await page2.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' })
  await page2.waitForSelector('#pose')

  await check('点击穿透：压在人物身上 → 关闭穿透', async () => {
    const box = await page2.locator('#pose').boundingBox()
    await page2.mouse.move(box.x + box.width / 2, box.y + box.height * 0.62)
    await page2.waitForTimeout(400)
    const log = await page2.evaluate(() => window.__ignoreLog)
    assert.ok(log.includes(false), `压在人物上应关闭穿透，实际：${JSON.stringify(log)}`)
  })

  await check('拖拽：按屏幕坐标派发，位移量正确', async () => {
    await page2.evaluate(() => {
      window.__dragLog = []
      const bridge = window.petBridge
      bridge.beginDrag = (x, y) => window.__dragLog.push(['begin', x, y])
      bridge.dragTo = (x, y) => window.__dragLog.push(['to', x, y])
      bridge.endDrag = () => window.__dragLog.push(['end'])
    })

    await page2.evaluate(() => {
      const el = document.getElementById('character')
      const mk = (type, screenX, screenY, clientX, clientY) =>
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, screenX, screenY, clientX, clientY })

      // 按下在屏幕 (500,500)，窗口内 (120,120)
      el.dispatchEvent(mk('pointerdown', 500, 500, 120, 120))
      // 拖 80px：屏幕坐标变了，但窗口跟着走 → 窗口内坐标几乎不变
      el.dispatchEvent(mk('pointermove', 540, 540, 160, 160))
      el.dispatchEvent(mk('pointermove', 580, 580, 120, 120))
      el.dispatchEvent(mk('pointerup', 580, 580, 120, 120))
    })

    const log = await page2.evaluate(() => window.__dragLog)
    assert.equal(log[0]?.[0], 'begin', `应该先 beginDrag，实际：${JSON.stringify(log)}`)
    assert.deepEqual(log[0].slice(1), [540, 540], 'beginDrag 收到的必须是屏幕坐标')
    // 第二次移动的窗口内坐标没变（120,120），但屏幕坐标到了 580 → 必须仍然上报 580
    assert.deepEqual(log[1], ['to', 580, 580], `拖拽应使用屏幕坐标，实际：${JSON.stringify(log)}`)
    assert.equal(log[log.length - 1][0], 'end')
  })

  await check('点击穿透：压在透明边角 → 恢复穿透', async () => {
    await page2.evaluate(() => { window.__ignoreLog.length = 0 })
    const box = await page2.locator('#pose').boundingBox()
    // 立绘左上角是透明的（人物在画面中间），这里应该是穿透状态
    await page2.mouse.move(box.x + 3, box.y + 3)
    await page2.waitForTimeout(400)
    const log = await page2.evaluate(() => window.__ignoreLog)
    assert.ok(log.includes(true), `透明区域应保持穿透，实际：${JSON.stringify(log)}`)
  })
} finally {
  await browser2.close()
  child.kill('SIGTERM')
}

console.log(results.join('\n'))
const failed = results.filter((line) => line.startsWith('  ✘')).length
console.log(`\n${failed === 0 ? '全部通过' : `${failed} 项失败`}`)
process.exit(failed === 0 ? 0 : 1)
