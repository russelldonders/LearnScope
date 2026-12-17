export const staging = 'ussqcmfxbbtncjvepuyn'

export const appleId = 'app.learnscope.mobile'

export function settings(env, target) {
  if (!['staging', 'production'].includes(target)) throw Error('Specify staging or production')
  const stage = target === 'staging'
  const ref = stage ? staging : env.PRODUCTION_PROJECT_REF
  if (!ref || !/^[a-z]{20}$/.test(ref) || (!stage && ref === staging)) throw Error('Invalid project')
  const key = env.MOBILE_PUBLIC_KEY
  if (!/^sb_publishable_[\w-]{20,}$/.test(key)) {
    const parts = key?.split('.') ?? []
    if (parts.length !== 3) throw Error('Expected publishable or legacy anon key')
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url'))
    if (payload.role !== 'anon' || payload.ref !== ref) throw Error('Wrong project or role')
  }
  const origin = new URL(env.MOBILE_WEB_ORIGIN)
  if (origin.protocol !== 'https:' || origin.origin !== env.MOBILE_WEB_ORIGIN) throw Error('Expected HTTPS origin')
  if (stage !== /(^|[.-])staging([.-]|$)/i.test(origin.hostname)) throw Error('Web host must match the build environment')
  return {
    appId: appleId,
    appName: 'LearnScope',
    scheme: stage ? 'app.learnscope.staging' : appleId,
    hostname: stage ? 'staging.localhost' : 'localhost',
    storageKey: 'learnscope-' + target + '-' + ref + '-auth',
    url: 'https://' + ref + '.supabase.co', key, origin: origin.origin,
  }
}
