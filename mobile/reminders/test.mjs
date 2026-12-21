import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { generateKeyPairSync, verify } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { sender } from './worker.mjs'
import { needsLog, tick } from './policy.mjs'

const goal = { status: 'active', started_on: '2026-01-01', period: 'week', measure_kind: 'activities',
  aggregation: 'total', target_value: 7, direction: 'higher' }
const due = (today, rows = [], changes = {}) => needsLog({ today, items: [{ goal: { ...goal, ...changes }, rows }] })
const thursday = '2026-12-17'
assert.equal(due('2026-12-14'), false)
assert.equal(due(thursday), true)
assert.equal(due(thursday, [{ recorded_at: thursday, statement: {} }]), false)
const entry = { recorded_at: '2026-12-16', statement: {} }
assert.equal(due(thursday, [{ ...entry, recent: true }]), false)
assert.equal(due(thursday, Array(7).fill(entry)), false)
assert.equal(due(thursday, [], { status: 'replaced' }), false)
assert.equal(due(thursday, [], { period: 'month' }), true)
assert.equal(due(thursday, [], { period: 'day' }), true)
assert.equal(due(thursday, [], { period: 'week', per_set: 1, sets_per_session: 2, sessions_per_period: 3 }), true)

const db = new PGlite()
const id = i => '00000000-0000-4000-8000-00000000000' + i
const token = 'a'.repeat(64)
await db.exec(`
create role authenticated; create role anon; create role service_role;
create schema auth; grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key);
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id',current_setting('test.uid'))$$;
create table skills(id uuid,user_id uuid);
create table skill_goals(skill_id uuid,status text,started_on date,period text,measure_kind text,aggregation text,target_value int,direction text);
create table xapi_statements(id uuid,user_id uuid,skill_id uuid,recorded_at timestamptz,created_at timestamptz,statement jsonb);
create table xapi_statement_skills(skill_id uuid,statement_id uuid);
insert into auth.users values ('${id(1)}'), ('${id(2)}');
insert into auth.sessions select id,id,null from auth.users;
insert into skills values ('${id(3)}','${id(1)}');
insert into skill_goals values ('${id(3)}','active',current_date,'day','activities','total',1,'higher');
set test.uid='${id(1)}';
`)
await db.exec(await readFile(new URL('staging.sql', import.meta.url), 'utf8'))
const query = async (sql, params = []) => (await db.query(sql, params)).rows
const settings = async (op, prefs = {}) => (await query('select beta_goal_settings($1,$2) as s',[op, {installation:id(5),owner:(await query('select auth.uid() as id'))[0].id, ...prefs}]))[0].s
const candidates = () => query('select * from beta_goal_candidates()')
const prefs = { token, zone: 'UTC', at: new Date().toISOString().slice(11,16), start:'00:00', end:'00:00', weekends:true }
await db.exec('set role authenticated')
assert.equal(await settings('read'), null)
await assert.rejects(candidates)
await assert.rejects(query('select * from beta_push.devices'))
assert.equal((await settings('enable', { ...prefs,start:'00:00',end:'23:59:59' })).token, undefined)
await db.exec('reset role')
assert.equal((await candidates()).length,0)
await settings('enable',prefs)
const [first] = await candidates()
assert.ok(needsLog(first))
await db.exec(`set test.uid='${id(2)}'`)
assert.equal(await settings('read'),null)
await assert.rejects(settings('enable',{...prefs,owner:id(1)}))
await settings('disable')
assert.equal((await candidates()).length,1)
await db.exec(`set test.uid='${id(1)}';
insert into xapi_statements values ('${id(4)}','${id(1)}',null,now(),now(),'{}');
insert into xapi_statement_skills values ('${id(3)}','${id(4)}')`)
assert.equal(needsLog((await candidates())[0]),false)
await db.exec('delete from xapi_statements')
await settings('disable')
const rpc = async (name,args) => name==='candidates' ? candidates() :
  (await query('select beta_goal_'+name+'($1) as value',[args.registration]))[0].value
assert.equal(await rpc('claim',first),null)
await settings('enable',prefs)
const [active] = await candidates()
const expired = await tick(rpc, async (device, payload) => {
  assert.equal(device,token)
  assert.equal(payload.kind,'goal-check-in')
  assert.equal(await rpc('claim',active),null)
  return { status:410 }
})
assert.equal(expired.expired,1)
assert.equal(await settings('read'),null)
await settings('enable',prefs)
assert.equal((await candidates()).length,0)
await db.exec(`set test.uid='${id(2)}'`)
await settings('attach')
assert.equal((await query('select * from beta_push.devices')).length,0)
await settings('enable',prefs)
await db.exec('delete from auth.sessions')
assert.equal((await query('select * from beta_push.devices')).length,0)
await db.close()
console.log('Beta reminder schedule, isolation, claim and cleanup passed')

// Exercise the actual HTTP/2 request builder without contacting Apple.
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const send = sender({ APNS_TEAM_ID: 'TESTTEAM01', APNS_KEY_ID: 'TESTKEY001' }, privateKey, origin => {
  assert.equal(origin, 'https://api.push.apple.com')
  return Object.assign(new EventEmitter(), {
    close() {}, setTimeout() {},
    request(headers) {
      assert.equal(headers['apns-topic'], 'app.learnscope.mobile.staging')
      assert.equal(headers[':path'], '/3/device/' + token)
      assert.equal(headers['apns-expiration'], '0')
      const [header, payload, signature] = headers.authorization.slice(7).split('.')
      assert.ok(verify('sha256', Buffer.from(header + '.' + payload),
        { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')))
      return Object.assign(new EventEmitter(), {
        end(body) {
          assert.deepEqual(Object.keys(JSON.parse(body)).sort(), ['aps', 'kind'])
          this.emit('response', { ':status': 200 })
          this.emit('end')
        },
      })
    },
  })
})
const success = await tick(async name => name === 'candidates' ? [first] : token, send)
assert.equal(success.accepted, 1)
console.log('Mock APNs request and signed provider token passed')

// Exercise the deployed handler with synthetic secrets and an in-memory ticket.
const { handle } = await import('./edge.mjs')
const env = name => ({
  SUPABASE_URL: 'https://ussqcmfxbbtncjvepuyn.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'mock-service',
  APNS_TEAM_ID: 'MY22X7Q4MK', APNS_KEY_ID: 'TESTKEY001',
  APNS_PRIVATE_KEY_BASE64: btoa(privateKey.export({ type: 'pkcs8', format: 'pem' })),
})[name]
let sent = 0
let tickets = [true, false, null]
const http = async (url, options) => {
  if (url.endsWith('_ticket')) return Response.json(tickets.shift())
  if (url.endsWith('_candidates')) return Response.json([first])
  if (url.endsWith('_claim')) return Response.json(token)
  if (url === 'https://api.push.apple.com/') return new Response(null, { status: 405 })
  assert.equal(url, 'https://api.push.apple.com/3/device/' + token)
  assert.equal(options.headers['apns-topic'], 'app.learnscope.mobile.staging')
  assert.ok(!JSON.stringify(options).includes('mock-service'))
  const [h, p, sig] = options.headers.authorization.slice(7).split('.')
  assert.ok(verify('sha256', Buffer.from(h + '.' + p),
    { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')))
  sent++
  return new Response()
}
const run = () => handle(new Request('https://example.invalid', { method: 'POST', headers: { 'x-beta-ticket': id(7) } }), env, http)
assert.equal((await handle(new Request('https://example.invalid'), env, http)).status, 403)
assert.equal((await (await run()).json()).signed, true)
assert.equal(sent, 0)
assert.equal((await (await run()).json()).accepted, 1)
assert.equal((await run()).status, 403)
assert.equal(sent, 1)
console.log('Edge probe, delivery and replay rejection passed')

const liveRef = 'zzzzzzzzzzzzzzzzzzzz'
const liveURL = 'https://' + liveRef + '.supabase.co'
const liveEnv = name => name === 'SUPABASE_URL' ? liveURL : env(name)
const liveRequest = new Request('https://example.invalid', { method: 'POST', headers: { 'x-live-ticket': id(8) } })
const liveHttp = async (url, options) => {
  if (url.startsWith(liveURL + '/rest/v1/rpc/live_goal_')) return http(url, options)
  assert.equal(options.headers['apns-topic'], 'app.learnscope.mobile')
  assert.equal(JSON.parse(options.body).aps.alert.title, 'LearnScope')
  return new Response()
}
tickets = [false]
assert.equal((await handle(liveRequest, env, liveHttp, liveRef)).status, 503)
assert.equal((await handle(liveRequest, liveEnv, liveHttp)).status, 403)
assert.equal((await (await handle(liveRequest, liveEnv, liveHttp, liveRef)).json()).accepted, 1)
console.log('Production topic and wrong-project rejection passed')
