import { staging, betaId } from '../config.mjs'
import { tick } from './policy.mjs'

const base = 'https://' + staging + '.supabase.co'
const apple = 'https://api.push.apple.com'
const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0))
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const bytes = value => new TextEncoder().encode(value)
const part = value => encode(bytes(JSON.stringify(value)))

async function provider(env) {
  const kid = env('APNS_KEY_ID')
  const iss = env('APNS_TEAM_ID')
  if (!/^[A-Z0-9]{10}$/.test(kid) || iss !== 'MY22X7Q4MK') throw Error('identifiers')
  const pem = atob(env('APNS_PRIVATE_KEY_BASE64')).trim()
  const key = await crypto.subtle.importKey('pkcs8', decode(pem.replace(/-----(BEGIN|END) PRIVATE KEY-----|\s/g, '')),
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const unsigned = part({ alg: 'ES256', kid }) + '.' + part({ iss, iat: Math.floor(Date.now() / 1000) })
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(unsigned))
  return unsigned + '.' + encode(new Uint8Array(signature))
}

export async function handle(request, env, http = fetch) {
  const ticket = request.headers.get('x-beta-ticket')
  if (request.method !== 'POST' || !/^[a-f0-9-]{36}$/.test(ticket)) return new Response(null, { status: 403 })
  let step = 'database'
  try {
    if (env('SUPABASE_URL') !== base) throw Error()
    const key = env('SUPABASE_SERVICE_ROLE_KEY')
    async function rpc(name, args = {}) {
      const response = await http(base + '/rest/v1/rpc/beta_goal_' + name, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      })
      if (!response.ok) throw Error()
      return response.status === 204 ? null : response.json()
    }
    const probe = await rpc('ticket', { ticket })
    if (typeof probe !== 'boolean') return new Response(null, { status: 403 })
    step = 'signing'
    const jwt = await provider(env)
    if (probe) {
      step = 'connectivity'
      const result = await http(apple + '/', { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10000) })
      await result.body?.cancel()
      return Response.json({ signed: true, endpointStatus: result.status })
    }
    step = 'delivery'
    const result = await tick(rpc, async (token, message) => {
      const response = await http(apple + '/3/device/' + token, {
        method: 'POST', signal: AbortSignal.timeout(10000), redirect: 'error',
        headers: { authorization: 'bearer ' + jwt, 'apns-topic': betaId, 'apns-push-type': 'alert',
          'apns-priority': '10', 'apns-expiration': '0', 'apns-collapse-id': 'goal-check-in' },
        body: JSON.stringify(message),
      })
      const reason = response.ok ? null : (await response.json().catch(() => ({}))).reason
      return { status: response.status, reason }
    })
    return Response.json(result)
  } catch {
    return Response.json({ failedAt: step }, { status: 503 })
  }
}
