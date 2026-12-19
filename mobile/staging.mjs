// Administrative setup only. Never import this module from the client.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { staging } from './config.mjs'

export const redirect = 'app.learnscope.mobile.staging://auth/callback/**'
const repo = 'repos/russelldonders/LearnScope'
const betaRules = [{ type: 'branch', name: 'feature/mobile-app' }, { type: 'tag', name: 'mobile-testflight-*' }]
const liveRules = [{ type: 'tag', name: 'ios-live-internal-*' }]
const matches = (a, b) => a.type === b.type && a.name === b.name

export function verifyEnvironment(env, rules, live = false) {
  const allowed = live ? liveRules : betaRules
  const expected = live ? 'ios-production' : 'ios-staging'
  const review = env.protection_rules?.find(rule => rule.type === 'required_reviewers')
  if (env.name !== expected || !env.deployment_branch_policy?.custom_branch_policies ||
      env.can_admins_bypass !== false || review?.reviewers?.length !== 1 ||
      review.reviewers[0].reviewer.login !== 'russelldonders') {
    throw Error('Check ' + expected + ' reviewer, administrator bypass and deployment restrictions.')
  }
  if (rules.total_count !== allowed.length || !allowed.every(ref => rules.branch_policies.some(rule => matches(rule, ref)))) {
    throw Error('Unexpected refs allowed in ' + expected)
  }
}

function github(path, method = 'GET', body) {
  const args = ['api', '--hostname', 'github.com', '--method', method, path]
  if (body) args.push('--input', '-')
  return JSON.parse(execFileSync('gh', args, { input: JSON.stringify(body), encoding: 'utf8' }))
}

export function configureGithub(apply, request = github, live = false) {
  const name = live ? 'ios-production' : 'ios-staging'
  const environment = repo + '/environments/' + name
  const policies = environment + '/deployment-branch-policies'
  const allowed = live ? liveRules : betaRules
  if (apply) {
    const list = request(repo + '/environments?per_page=100')
    if (list.total_count !== list.environments.length) throw Error('Incomplete environment list')
    if (!list.environments.some(e => e.name === name)) {
      const user = request('users/russelldonders')
      request(environment, 'PUT', {
        reviewers: [{ type: 'User', id: user.id }],
        can_admins_bypass: false,
        deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
      })
      for (const policy of allowed) request(policies, 'POST', policy)
    }
  }
  verifyEnvironment(request(environment), request(policies), live)
}

async function authConfig(body) {
  const token = process.env.SUPABASE_ACCESS_TOKEN
  if (!token) throw Error('Supply a Supabase management access token in the local shell only.')
  const result = await fetch('https://api.supabase.com/v1/projects/' + staging + '/config/auth', {
    method: body ? 'PATCH' : 'GET', redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!result.ok) throw Error('Staging auth settings request failed with HTTP ' + result.status)
  if (!body) return (await result.json()).uri_allow_list
}

export async function configureAuth(apply, request = authConfig) {
  const before = await request()
  if (typeof before !== 'string') throw Error('Unknown redirect format. No changes made.')
  if (before.split(',').map(entry => entry.trim()).includes(redirect)) return
  if (!apply) throw Error('Staging callback is missing')
  const next = [before, redirect].filter(Boolean).join(',')
  if (await request() !== before) throw Error('Redirects changed during setup. Please retry.')
  await request({ uri_allow_list: next })
  if (await request() !== next) throw Error('Check staging redirect list manually')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , service, mode = '--check'] = process.argv
  if (!['--check', '--apply'].includes(mode)) throw Error('Choose --check or --apply')
  if (service === 'github') configureGithub(mode === '--apply')
  else if (service === 'github-live') configureGithub(mode === '--apply', github, true)
  else if (service === 'supabase') await configureAuth(mode === '--apply')
  else throw Error('Choose github or supabase')
  console.log(service + ' checks passed')
}
