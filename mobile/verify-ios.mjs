// Run both before signing and against the compiled simulator app or archive.
import { identity, staging, mockRef } from './config.mjs'
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const bundle = process.argv[2]
const root = bundle || 'ios/App/App'
const config = JSON.parse(readFileSync(join(root, 'capacitor.config.json'), 'utf8'))
const target = process.env.MOBILE_TARGET || 'staging'
const expected = identity(target)
const stage = target === 'staging'
const ref = stage ? staging : process.env.PRODUCTION_PROJECT_REF
assert.match(ref || '', /^[a-z]{20}$/)
assert.equal(ref === staging, stage)
assert.equal(config.appId, expected.appId)
assert.equal(config.appName, expected.appName)
assert.equal(config.server.hostname, expected.hostname)
assert.ok(!config.server.url)
for (const plugin of ['SecureStorage', 'FilesystemPlugin', 'BiometricAuthNative']) {
  assert.ok(config.packageClassList.includes(plugin), 'Missing offline plugin ' + plugin)
}
const manifest = join(root, 'PrivacyInfo.xcprivacy')
const privacy = bundle ? execFileSync('plutil', ['-convert', 'xml1', '-o', '-', manifest]) : readFileSync(manifest)
assert.ok(privacy.includes('C617.1'), 'Missing file timestamp disclosure')
const assets = join(root, 'public/assets')
const chunks = readdirSync(assets).filter(f => f.endsWith('.js')).map(f => readFileSync(join(assets, f), 'utf8'))
const markers = ['https://' + ref + '.supabase.co', 'learnscope-' + target + '-' + ref + '-auth', expected.appId]
if (process.env.MOBILE_WEB_ORIGIN) markers.push(process.env.MOBILE_WEB_ORIGIN)
for (const marker of markers) assert.ok(chunks.some(js => js.includes(marker)), 'Missing ' + target + ' build marker')
assert.ok(config.packageClassList.includes('PushNotificationsPlugin'))
assert.equal(chunks.some(js => js.includes('beta_goal_settings')), stage, 'Wrong Beta reminder configuration')
assert.equal(chunks.some(js => js.includes('live_goal_settings')), !stage, 'Wrong live reminder configuration')
const other = stage ? 'learnscope-production-' : 'learnscope-staging-'
assert.ok(!chunks.some(js => js.includes(other)), 'Mixed session namespaces')
if (!stage) {
  assert.ok(!chunks.some(js => js.includes(staging) || js.includes('Unlock saved copy')), 'Unexpected staging features')
}
if (process.env.LEARNSCOPE_SIGNING === 'true') {
  assert.ok(process.env.MOBILE_WEB_ORIGIN && !process.env.MOBILE_WEB_ORIGIN.endsWith('.invalid'))
  assert.notEqual(ref, mockRef)
  assert.ok(!chunks.some(js => js.includes('sb_publishable_placeholder_not_a_real_key')), 'Refusing simulator credentials')
}
if (bundle) {
  const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(root, 'Info.plist')]))
  assert.ok(plist.NSFaceIDUsageDescription)
  assert.equal(plist.CFBundleIdentifier, config.appId)
  assert.equal(plist.CFBundleDisplayName, config.appName)
  assert.deepEqual(plist.CFBundleURLTypes.flatMap(entry => entry.CFBundleURLSchemes), [expected.appId])
}
console.log('Verified LearnScope iOS ' + target + ' identity and backend markers')
