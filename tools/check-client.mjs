/**
 * 页面内桌宠的验收：模拟 DSH 的客户端模块加载器，把 client.js 装进真实页面跑一遍。
 *
 * 验的还是那三条契约 + 一条「点人物不算」：
 *   悬停出气泡 → 点气泡看数据 → 再点收起 → 点人物无反应
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

import { createTokenServer } from '../plugin/token-server.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

const TOKEN = {
  contextWindow: 1_048_576,
  used: 421_461,
  remaining: 627_115,
  remainingPercent: 59.8,
  sessionTotalTokens: null,
  accuracy: 'provider',
}
const BALANCE = { wallets: [{ currency: 'CNY', total: '1234.5678901234' }], source: 'account' }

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

/* ① 宿主半：真实的数据服务 */
const host = createTokenServer({
  readView: () => TOKEN,
  readBalance: async () => BALANCE,
  port: 38572,   // 必须在客户端探测范围（38571..38580）内；38571 常被真插件占着
})
const hostPort = await host.listen()

/* ② 静态页：模拟 DSH 的 __ModuleLoader__ */
const page = `
<!doctype html><meta charset="utf-8"><title>client test</title>
<body style="margin:0;height:100vh;background:#f4f4f8">
<script>
  window.__ModuleLoader__ = {
    load(def) { window.__clientDef = def },
  }
  window.__requireCalls = []
  window.__stubRequire = (name) => { window.__requireCalls.push(name); return {} }
  window.__applyClient = (ctx) => {
    const mod = window.__clientDef.factory(window.__stubRequire)
    window.__clientModule = mod
    return mod.apply(ctx)
  }
</script>
<script src="/plugin/client.js"></script>
</body>`

const web = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page)
    return
  }
  if (url.pathname === '/plugin/client.js') {
    const code = await readFile(join(ROOT, 'plugin', 'client.js'))
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(code)
    return
  }
  res.writeHead(404).end()
})
const webPort = await new Promise((resolve) => {
  web.listen(0, '127.0.0.1', () => resolve(web.address().port))
})

const browser = await chromium.launch()
const tab = await browser.newPage({ viewport: { width: 900, height: 700 } })

try {
  // 固定指向测试用的假宿主，避免连到 38571 上真正在跑的插件
  await tab.addInitScript((base) => { window.__AMADEUS_PET_BASE__ = base }, `http://127.0.0.1:${hostPort}`)
  await tab.goto(`http://127.0.0.1:${webPort}/`, { waitUntil: 'load' })
  await tab.waitForFunction(() => window.__clientDef !== undefined)

  const bubbleHidden = () => tab.evaluate(() => document.querySelector('.ap-bubble').hidden)
  const bubbleText = () => tab.evaluate(() => document.querySelector('.ap-body').innerText)
  const imgSrc = () => tab.evaluate(() => document.querySelector('.ap-char img').src)

  await check('模块 id 必须是包名（否则加载器按 id 找不到）', async () => {
    const pkg = JSON.parse(await readFile(join(ROOT, 'plugin', 'package.json'), 'utf8'))
    const id = await tab.evaluate(() => window.__clientDef.id)
    assert.equal(id, pkg.name, `id 应为包名 ${pkg.name}，实际 ${id}`)
  })

  await check('加载器拿到了模块定义，apply 是函数', async () => {
    const info = await tab.evaluate(() => {
      window.__applyClient({ effect: () => {} })
      return { hasApply: typeof window.__clientModule.apply, requires: window.__requireCalls }
    })
    assert.equal(info.hasApply, 'function')
    assert.deepEqual(info.requires, [], '客户端不应该 require 任何外部依赖')
  })

  await check('桌宠渲染进页面，立绘能加载', async () => {
    await tab.waitForSelector('.ap-pet')
    await tab.waitForFunction(() => {
      const img = document.querySelector('.ap-char img')
      return img && img.complete && img.naturalWidth > 0
    }, null, { timeout: 8000 })
    assert.match(await imgSrc(), /\/pet\/pose\/pose-01-idle\.png$/)
  })

  await check('悬停人物 → 气泡出现并显示台词', async () => {
    await tab.hover('.ap-char')
    await tab.waitForFunction(() => !document.querySelector('.ap-bubble').hidden, null, { timeout: 3000 })
    const text = await bubbleText()
    assert.ok(text.trim().length > 0, '气泡是空的')
    assert.match(await imgSrc(), /pose-02-talk\.png$/)
  })

  await check('点人物 → 相位不变（显式空操作）', async () => {
    const before = await bubbleText()
    const box = await tab.locator('.ap-char img').boundingBox()
    await tab.mouse.click(box.x + box.width / 2, box.y + box.height * 0.7)
    await tab.waitForTimeout(150)
    assert.equal(await bubbleText(), before)
    assert.equal(await bubbleHidden(), false)
  })

  await check('点气泡 → 显示余额与 token（两位小数 / 只显示剩余量）', async () => {
    await tab.click('.ap-bubble')
    await tab.waitForFunction(
      () => !document.querySelector('.ap-body').innerText.includes('正在查询'),
      null,
      { timeout: 6000 },
    )
    const text = await bubbleText()
    assert.match(text, /余额/, '没有余额行')
    assert.match(text, /¥1,234\.57/, `余额应保留两位小数，实际：${text}`)
    assert.match(text, /token\s+62\.7万/, `token 应只显示剩余量，实际：${text}`)
    assert.equal(text.includes('%'), false, '不该出现百分比')
    assert.match(await imgSrc(), /pose-05-info\.png$/)
  })

  await check('再点气泡 → 收起', async () => {
    await tab.click('.ap-bubble')
    await tab.waitForFunction(() => document.querySelector('.ap-bubble').hidden, null, { timeout: 3000 })
    assert.match(await imgSrc(), /pose-01-idle\.png$/)
  })

  await check('重复 apply 不会挂出两个桌宠', async () => {
    await tab.evaluate(() => window.__applyClient({ effect: () => {} }))
    const count = await tab.evaluate(() => document.querySelectorAll('.ap-pet').length)
    assert.equal(count, 1, '重复挂载应该幂等')
  })
  await check('卸载时清干净 DOM（不留残影）', async () => {
    const fresh = await browser.newPage({ viewport: { width: 900, height: 700 } })
    try {
      await fresh.goto(`http://127.0.0.1:${webPort}/`, { waitUntil: 'load' })
      await fresh.waitForFunction(() => window.__clientDef !== undefined)
      await fresh.evaluate(() => {
        window.__applyClient({ effect: (fn) => { window.__cleanup = fn() } })
      })
      await fresh.waitForSelector('.ap-pet')
      await fresh.evaluate(() => window.__cleanup())
      await fresh.waitForTimeout(120)
      const left = await fresh.evaluate(() => document.querySelectorAll('.ap-pet').length)
      const styleLeft = await fresh.evaluate(() => [...document.querySelectorAll('style')].filter((s) => s.textContent.includes('.ap-pet')).length)
      assert.equal(left, 0, '卸载后还留着桌宠节点')
      assert.equal(styleLeft, 0, '卸载后还留着注入的样式')
    } finally {
      await fresh.close()
    }
  })
} finally {
  await browser.close()
  await new Promise((r) => web.close(r))
  await host.close()
}

console.log(results.join('\n'))
const failed = results.filter((r) => r.startsWith('  ✘')).length
console.log(`\n${failed === 0 ? '页面内桌宠全部通过' : `${failed} 项失败`}`)
process.exit(failed === 0 ? 0 : 1)
