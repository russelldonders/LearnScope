// Render the bundled app without a server, credentials or network access.
// Stub only the empty device and plugin bridge. Hardware QA is still required.
import { chromium } from '@playwright/test'
import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  for (const [width, colorScheme] of [[320, 'light'], [390, 'dark'], [430, 'light']]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, colorScheme })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== 'https://localhost') return route.abort()
      const file = 'mobile-dist' + url.pathname
      return route.fulfill({ path: url.pathname !== '/' && existsSync(file) ? file : 'mobile-dist/index.html' })
    })
    await page.addInitScript(() => {
      window.CapacitorCustomPlatform = { name: 'ios' }
      window.Capacitor = {
        PluginHeaders: ['SecureStorage', 'App', 'Network'].map(name => ({
          name, methods: ['internalGetItem', 'internalRemoveItem', 'getLaunchUrl', 'getStatus'].map(name => ({ name, rtype: 'promise' })),
        })),
        nativeCallback: () => '1',
        nativePromise: async (_, method) => method === 'getStatus' ? { connected: true } : { data: null },
      }
    })
    await page.goto('https://localhost/')
    try {
      await page.locator('input[type=password]').waitFor({ timeout: 10000 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), colorScheme === 'dark')
      assert.deepEqual(errors, [])
      console.log(width, colorScheme, 'passed')
    } catch (error) {
      console.error(errors, await page.locator('body').innerText())
      throw error
    }
    await page.close()
  }
} finally {
  await browser.close()
}
