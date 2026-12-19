import { readFileSync } from "node:fs"
import { copyFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { build } from 'vite'
import { settings } from './config.mjs'

const { appName, appId, icon, scheme, hostname, storageKey, url, key, origin } = settings(process.env, process.argv[2])
const webDir = 'mobile-dist'
await build({
  mode: 'mobile',
  envDir: false,
  envPrefix: 'LEARNSCOPE_MOBILE_UNUSED_',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(key),
    'import.meta.env.VITE_MOBILE_ORIGIN': JSON.stringify(origin),
    'import.meta.env.VITE_MOBILE_OFFLINE': JSON.stringify(process.argv[2] === 'staging' ? 'enabled' : 'disabled'),
    'import.meta.env.VITE_MOBILE_SCHEME': JSON.stringify(scheme),
    'import.meta.env.VITE_MOBILE_STORAGE_KEY': JSON.stringify(storageKey),
  },
  plugins: [{
    name: 'safe-area',
    transformIndexHtml: html => html.replace('initial-scale=1.0', 'initial-scale=1.0, viewport-fit=cover'),
  }],
  build: { outDir: webDir },
})
copyFileSync('mobile/mark.svg', webDir + '/favicon.svg')
writeFileSync('ios/App/Mobile.xcconfig', [
  'PRODUCT_BUNDLE_IDENTIFIER = ' + appId,
  process.argv[2] === 'staging' ? 'CODE_SIGN_ENTITLEMENTS = App/Push.entitlements' : '',
  'MOBILE_ICON = ' + icon,
  'MOBILE_NAME = ' + appName,
  'MOBILE_SCHEME = ' + scheme,
  '',
].join('\n'))

// Keep the package, Apple bundle and OAuth scheme aligned for each app.
function sync(platform, id) {
  writeFileSync('capacitor.config.json', JSON.stringify({
    appId: id, appName, webDir, loggingBehavior: 'none',
    android: { includePlugins: Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies)
      .filter(name => name !== '@capacitor/push-notifications') },
    server: { hostname }, ios: { contentInset: 'never' },
  }))
  execFileSync('node_modules/.bin/cap', ['sync', platform], { stdio: 'inherit' })
}
sync('android', scheme)
sync('ios', appId)
