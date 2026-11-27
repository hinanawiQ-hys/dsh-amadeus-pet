/**
 * 桌面端验证：直接连到正在运行的 Electron 窗口（CDP），
 * 确认立绘真的加载了、交互契约在真实窗口里也成立。
 *
 * 用法：node tools/check-desktop.mjs [http://127.0.0.1:9444]
 */
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const endpoint = process.argv[2] ?? 'http://127.0.0.1:9444'
const results = []

async function check(name, fn) {
  try {
    await fn()
    results.push(`  ✔ ${name}`)
  } catch (error) {
    results.push(`  ✘ ${name}\n      ${error.message}`)
    process.exitCode = 1
  }
}

const browser = await chromium.connectOverCDP(endpoint)
const context = browser.contexts()[0]
const page = context.pages().find((p) => p.url().startsWith('http://127.0.0.1:'))
if (page === undefined) throw new Error('没找到桌宠页面')

const bubbleHidden = () => page.evaluate(() => document.getElementById('bubble').hidden)
const phase = () => page.evaluate(() => document.getElementById('pet-root').dataset.phase)
const poseSrc = () => page.evaluate(() => document.getElementById('pose').currentSrc)

await check('窗口里有桌宠页面', async () => {
  assert.match(await page.title(), /牧濑红莉栖/)
})

await check('立绘真的加载成功（不是破图）', async () => {
  const loaded = await page.evaluate(() => {
    const img = document.getElementById('pose')
    return { complete: img.complete, width: img.naturalWidth, height: img.naturalHeight }
  })
  assert.equal(loaded.complete, true, '图片没加载完')
  assert.ok(loaded.width > 0 && loaded.height > 0, `图片尺寸异常 ${loaded.width}x${loaded.height}`)
})

await check('初始状态无气泡', async () => {
  assert.equal(await bubbleHidden(), true)
  assert.equal(await phase(), 'hidden')
})

await check('悬停人物 → 气泡出现', async () => {
  await page.hover('#character')
  await page.waitForFunction(() => !document.getElementById('bubble').hidden, null, { timeout: 3000 })
  const text = await page.evaluate(() => document.getElementById('bubble-content').innerText)
  assert.ok(text.trim().length > 0, '气泡是空的')
})

await check('点人物 → 相位不变', async () => {
  const box = await page.locator('#pose').boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.65)
  await page.waitForTimeout(150)
  assert.equal(await phase(), 'quote', '点人物不该推进相位')
})

await check('点气泡 → 切到余额页，动作与数据状态一致', async () => {
  await page.click('#bubble')
  await page.waitForFunction(
    () => document.getElementById('pet-root').dataset.phase === 'info',
    null,
    { timeout: 3000 },
  )
  // 等查询落地：要么拿到数（ready/partial），要么明确失败
  await page.waitForFunction(
    () => !document.getElementById('bubble-content').innerText.includes('正在查询'),
    null,
    { timeout: 8000 },
  )

  const text = await page.evaluate(() => document.getElementById('bubble-content').innerText)
  const src = await poseSrc()
  assert.match(text, /余额/, '气泡里没有余额这一项')
  // 新契约：只显示剩余量，形如「token 62.7万」，不再带总量和百分比
  assert.match(text, /token\s+\S+/, `token 行应只显示剩余量，实际：${text}`)
  assert.equal(/\d\s*\/\s*\d/.test(text), false, '不该再出现 剩余/总量 这种斜杠写法')
  assert.equal(text.includes('%'), false, '不该再出现百分比')

  if (/不可用/.test(text)) {
    // 没有 DSH 会话时：必须明说不可用，且换成抱臂嫌弃脸——绝不能出现假数字
    assert.match(src, /pose-03-tsundere\.png$/, '数据不可用时应该用嫌弃脸')
    assert.doesNotMatch(text, /¥\d/, '不可用时不能显示任何金额')
  } else {
    assert.match(src, /pose-05-info\.png$/, '有数据时应该用拿账本的动作')
  }
})

await check('再点气泡 → 收起', async () => {
  await page.click('#bubble')
  await page.waitForFunction(() => document.getElementById('bubble').hidden, null, { timeout: 3000 })
  assert.equal(await phase(), 'hidden')
})

await browser.close()

console.log(results.join('\n'))
const failed = results.filter((line) => line.startsWith('  ✘')).length
console.log(`\n${failed === 0 ? '桌面端全部通过' : `${failed} 项失败`}`)
process.exit(failed === 0 ? 0 : 1)
