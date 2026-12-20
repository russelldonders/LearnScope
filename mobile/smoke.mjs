// Render the bundled app without a server, credentials or network access.
// Stub only the empty device and plugin bridge. Hardware QA is still required.
import { checkDrawer } from './drawer-smoke.mjs'
import AxeBuilder from '@axe-core/playwright'
import { chromium } from '@playwright/test'
import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  await checkDrawer(browser)
  for (const [width, colorScheme] of [[320, 'light'], [390, 'dark'], [430, 'light']]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, colorScheme })
    const page = await context.newPage()
    const errors = []
    async function checkScreen() {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      assert.deepEqual(violations.map(v => [v.id, v.nodes.map(node => node.target)]), [])
    }
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== 'https://staging.localhost') return route.abort()
      const file = 'mobile-dist' + url.pathname
      return route.fulfill({ path: url.pathname !== '/' && existsSync(file) ? file : 'mobile-dist/index.html' })
    })
    await page.addInitScript(() => {
      window.CapacitorCustomPlatform = { name: 'ios' }
      window.Capacitor = {
        PluginHeaders: ['SecureStorage', 'App', 'Network', 'PushNotifications'].map(name => ({
          name, methods: [{ name: 'addListener', rtype: 'callback' }, ...['internalGetItem', 'internalRemoveItem', 'getLaunchUrl', 'getStatus'].map(name => ({ name, rtype: 'promise' }))],
        })),
        nativeCallback: () => '1',
        nativePromise: async (_, method) => method === 'getStatus' ? { connected: true } : { data: null },
      }
    })
    await page.goto('https://staging.localhost/')
    try {
      await page.locator('input[type=password]').waitFor({ timeout: 10000 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), colorScheme === 'dark')
      await page.getByText('Staging · Test accounts only').waitFor()
      await checkScreen()
      await page.locator('#email').focus()
      await page.keyboard.press('Tab')
      assert.equal(await page.locator('a[href="/forgot-password"]').evaluate(link => document.activeElement === link), true)
      await page.keyboard.press('Enter')
      await page.waitForURL('**/forgot-password')
      await page.locator('a[href="/login"]').waitFor()
      await checkScreen()
      await page.locator('a[href="/login"]').tap()
      await page.locator('input[type=password]').waitFor()
      assert.deepEqual(errors, [])
      console.log(width, colorScheme, 'passed')
    } catch (error) {
      console.error(errors, await page.locator('body').innerText())
      throw error
    }
    await context.close()
  }
} finally {
  await browser.close()
}
