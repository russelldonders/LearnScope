import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { build } from 'vite'

// Run the real drawer against the staging CSS, replacing iOS-only inset values
// in memory because headless Chromium reports zero for every safe area.
export async function checkDrawer(browser) {
  const [{ output }] = await build({
    mode: 'mobile', envDir: false, logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, lib: { entry: 'mobile/drawer-fixture.jsx', formats: ['iife'], name: 'DrawerTest' } },
  })
  const css = readdirSync('mobile-dist/assets').filter(name => /^(index|Device)-.*\.css$/.test(name))
    .map(name => readFileSync('mobile-dist/assets/' + name, 'utf8')).join('\n')
  for (const [width, height, top, side, bottom] of [[390, 844, 59, 0, 34], [844, 390, 0, 59, 21]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true })
    page.setDefaultTimeout(5000)
    await page.setContent('<!doctype html><div id="root"></div>')
    const inset = { top, left: side, right: side, bottom }
    await page.addStyleTag({ content: css.replace(/env\(safe-area-inset-(\w+)\)/g, (_, edge) => inset[edge] + 'px') })
    for (const exit of ['Close notifications', 'Done']) {
      await page.addScriptTag({ content: output.find(file => file.type === 'chunk').code })
      await page.getByText('View all 12 actions').tap()
      const list = page.locator('[aria-live="polite"]')
      assert.ok(await list.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop > 0 }))
      const button = page.getByRole('button', { name: exit, exact: true })
      const box = await button.boundingBox()
      assert.ok(box.height >= 44 && box.y >= top && box.y + box.height <= height - bottom)
      assert.ok(box.x >= side && box.x + box.width <= width - side)
      await button.tap()
      await page.getByRole('dialog').waitFor({ state: 'detached' })
    }
    await page.evaluate(() => {
      document.body.dataset.capture = ''
      document.body.style.height = '3000px'
      window.scrollTo(0, 450)
    })
    await page.addScriptTag({ content: output.find(file => file.type === 'chunk').code })
    const content = page.getByText('Activity evidence').locator('..')
    const close = page.getByRole('button', { name: 'Close', exact: true })
    const before = await close.boundingBox()
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'hidden')
    const session = await page.context().newCDPSession(page)
    const box = await content.boundingBox()
    const swipe = async () => {
      for (let i = 0; i <= 8; i++) {
        await session.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [{ x: width / 2, y: box.y + box.height * (0.8 - i * 0.07) }],
        })
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await swipe()
    await page.waitForFunction(() => document.querySelector('[role="dialog"] .overflow-y-auto').scrollTop > 0)
    assert.deepEqual(await close.boundingBox(), before)
    await content.evaluate(el => { el.scrollTop = el.scrollHeight })
    await swipe()
    await close.tap()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => window.scrollY), 450)
    await page.close()
    console.log(width, 'drawer and capture scrolling passed')
  }
}
