/**
 * 截图：把三个相位各拍一张，用来肉眼验收与交付预览。
 * 背景是透明的，截图时铺一层浅灰格纹，方便看清立绘边缘。
 */
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mkdir } from 'node:fs/promises'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '..', 'assets', 'preview')
await mkdir(OUT, { recursive: true })

const child = spawn(process.execPath, [join(HERE, 'server.mjs')], {
  env: { ...process.env, PET_DEMO: '1', PORT: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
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
})

const browser = await chromium.launch()
const page = await browser.newPage({
  viewport: { width: 420, height: 640 },
  deviceScaleFactor: 2,
})

await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' })

// 铺一层浅灰棋盘格，模拟桌面背景，方便看清透明边缘
await page.addStyleTag({
  content: `body{background:
    repeating-conic-gradient(#e9e9ee 0% 25%, #f7f7fa 0% 50%) 50% / 24px 24px;}`,
})

const shot = async (name) => {
  await page.screenshot({ path: join(OUT, name), omitBackground: false })
  console.log('已保存', name)
}

await shot('01-idle.png')

await page.hover('#character')
await page.waitForFunction(() => !document.getElementById('bubble').hidden)
await shot('02-quote.png')

await page.click('#bubble')
await page.waitForFunction(
  () => document.getElementById('pet-root').dataset.phase === 'info',
)
await page.waitForFunction(
  () => !document.getElementById('bubble-content').innerText.includes('正在查询'),
)
await shot('03-info.png')

await browser.close()
child.kill('SIGTERM')
console.log('完成 →', OUT)
