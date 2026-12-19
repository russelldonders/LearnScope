export const staging = 'ussqcmfxbbtncjvepuyn'

export const appleId = 'app.learnscope.mobile'
export const betaId = appleId + '.staging'
export const mockRef = 'abcdefghijklmnopqrst'

export function identity(target) {
  if (target === 'staging') return { appId: betaId, appName: 'LearnScope Beta', hostname: 'staging.localhost', icon: 'BetaIcon' }
  if (target === 'production') return { appId: appleId, appName: 'LearnScope', hostname: 'localhost', icon: 'AppIcon' }
  throw Error('Specify staging or production')
}

export function settings(env, target) {
  const app = identity(target)
  const stage = target === 'staging'
  const ref = stage ? staging : env.PRODUCTION_PROJECT_REF
  if (!ref || !/^[a-z]{20}$/.test(ref) || (!stage && ref === staging)) throw Error('Invalid project')
  const key = env.MOBILE_PUBLIC_KEY
  if (!stage && ref === mockRef && key !== 'sb_publishable_placeholder_not_a_real_key') throw Error('Reserved test project')
  if (env.MOBILE_TARGET && target !== env.MOBILE_TARGET) throw Error('Build environment mismatch')
  if (!/^sb_publishable_[\w-]{20,}$/.test(key)) {
    const parts = key?.split('.') ?? []
    if (parts.length !== 3) throw Error('Expected publishable or legacy anon key')
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url'))
    if (payload.role !== 'anon' || payload.ref !== ref) throw Error('Wrong project or role')
  }
  const origin = new URL(env.MOBILE_WEB_ORIGIN)
  if (origin.protocol !== 'https:' || origin.origin !== env.MOBILE_WEB_ORIGIN) throw Error('Expected HTTPS origin')
  if (stage !== /(^|[.-])staging([.-]|$)/i.test(origin.hostname)) throw Error('Web host must match the build environment')
  if (!stage && /(^|[.-])(preview|beta|test|localhost)([.-]|$)/i.test(origin.hostname)) throw Error('Unexpected production host')
  return {
    ...app,
    scheme: app.appId,
    storageKey: 'learnscope-' + target + '-' + ref + '-auth',
    url: 'https://' + ref + '.supabase.co', key, origin: origin.origin,
  }
}
