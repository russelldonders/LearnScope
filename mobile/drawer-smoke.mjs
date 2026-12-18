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
    await page.close()
    console.log(width, 'drawer safe area and dismissal passed')
  }
}
