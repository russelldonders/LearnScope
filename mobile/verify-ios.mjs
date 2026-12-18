// Run both before signing and against the compiled simulator app or archive.
// The shared Apple identifier alone no longer proves this is a staging build.
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const bundle = process.argv[2]
const root = bundle || 'ios/App/App'
const config = JSON.parse(readFileSync(join(root, 'capacitor.config.json'), 'utf8'))
assert.equal(config.appId, 'app.learnscope.mobile')
assert.equal(config.appName, 'LearnScope')
assert.equal(config.server.hostname, 'staging.localhost')
assert.ok(!config.server.url)
for (const plugin of ['SecureStorage', 'FilesystemPlugin', 'BiometricAuthNative']) {
  assert.ok(config.packageClassList.includes(plugin), 'Missing offline plugin ' + plugin)
}
const manifest = join(root, 'PrivacyInfo.xcprivacy')
const privacy = bundle ? execFileSync('plutil', ['-convert', 'xml1', '-o', '-', manifest]) : readFileSync(manifest)
assert.ok(privacy.includes('C617.1'), 'Missing file timestamp disclosure')
const assets = join(root, 'public/assets')
const chunks = readdirSync(assets).filter(f => f.endsWith('.js')).map(f => readFileSync(join(assets, f), 'utf8'))
for (const marker of ['https://ussqcmfxbbtncjvepuyn.supabase.co', 'learnscope-staging-ussqcmfxbbtncjvepuyn-auth', 'app.learnscope.staging']) {
  assert.ok(chunks.some(js => js.includes(marker)), 'Missing staging marker ' + marker)
}
assert.ok(!chunks.some(js => js.includes('learnscope-production-')), 'Production storage key in staging build')
if (process.env.LEARNSCOPE_SIGNING === 'true') {
  assert.ok(!chunks.some(js => js.includes('sb_publishable_placeholder_not_a_real_key') ||
    js.includes('https://staging.example.invalid')), 'Refusing to sign simulator placeholders')
}
if (bundle) {
  const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(root, 'Info.plist')]))
  assert.ok(plist.NSFaceIDUsageDescription)
  assert.equal(plist.CFBundleIdentifier, config.appId)
  assert.equal(plist.CFBundleDisplayName, config.appName)
  assert.deepEqual(plist.CFBundleURLTypes.flatMap(entry => entry.CFBundleURLSchemes), ['app.learnscope.staging'])
}
console.log('Verified LearnScope iOS staging identity and backend markers')
