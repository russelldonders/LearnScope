// Standalone Beta worker. Only local calendar dates cross the RPC boundary.
import { connect } from 'node:http2'
import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { staging, betaId } from '../config.mjs'
import { tick } from './policy.mjs'
export function sender({ APNS_TEAM_ID, APNS_KEY_ID }, key, open = connect) {
  if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' ||
      ![APNS_TEAM_ID, APNS_KEY_ID].every(id => /^[A-Z0-9]{10}$/.test(id))) throw Error('Check APNs credentials')
  let issued = 0
  let jwt
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  return (token, payload) => new Promise((resolve, reject) => {
    const now = Math.floor(Date.now() / 1000)
    if (now - issued > 2400) {
      const data = encode({ alg: 'ES256', kid: APNS_KEY_ID }) + '.' + encode({ iss: APNS_TEAM_ID, iat: now })
      jwt = data + '.' + sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')
      issued = now
    }
    const client = open('https://api.push.apple.com')
    const fail = () => { client.destroy(); reject(Error('APNs unavailable')) }
    client.on('error', fail)
    client.setTimeout(10000, fail)
    const request = client.request({
      ':method': 'POST', ':path': '/3/device/' + token, authorization: 'bearer ' + jwt,
      'apns-topic': betaId, 'apns-push-type': 'alert', 'apns-priority': '10',
      'apns-expiration': '0', 'apns-collapse-id': 'goal-check-in',
    })
    let body = ''
    let status
    request.on('error', fail)
    request.on('aborted', fail)
    request.on('close', () => { if (!request.readableEnded) fail() })
    request.on('response', headers => { status = headers[':status'] })
    request.on('data', chunk => { body += chunk })
    request.on('end', () => {
      client.close()
      try { resolve({ status, reason: body && JSON.parse(body).reason }) } catch { fail() }
    })
    request.end(JSON.stringify(payload))
  })
}

async function rpc(name, args = {}) {
  const key = process.env.BETA_SUPABASE_SERVICE_ROLE_KEY
  const response = await fetch('https://' + staging + '.supabase.co/rest/v1/rpc/beta_goal_' + name, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  if (!response.ok) throw Error('Beta RPC unavailable')
  return response.status === 204 ? null : response.json()
}

if (import.meta.main) {
  const claims = JSON.parse(Buffer.from(process.env.BETA_SUPABASE_SERVICE_ROLE_KEY.split('.')[1], 'base64url'))
  if (claims.ref !== staging || claims.role !== 'service_role') throw Error('Expected a staging service key')
  const send = sender(process.env, createPrivateKey(readFileSync(process.env.APNS_KEY_FILE)))
  for (;;) {
    try { console.info('Beta reminders', await tick(rpc, send)) }
    catch { console.error('Beta reminder check failed') }
    await delay(5 * 60 * 1000)
  }
}
