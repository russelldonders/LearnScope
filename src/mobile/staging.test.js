import { expect, it, vi } from 'vitest'
import { configureAuth, configureGithub, redirect, verifyEnvironment } from '../../mobile/staging.mjs'

it('adds only the staging callback, verifies it and is idempotent', async () => {
  let stored = 'https://staging.example.org,https://other.example.org'
  const original = stored
  const request = vi.fn(async body => {
    if (body) stored = body.uri_allow_list
    return stored
  })
  await expect(configureAuth(false, request)).rejects.toThrow('missing')
  await configureAuth(true, request)
  await configureAuth(true, request)
  expect(request.mock.calls.filter(args => args.length)).toEqual([[{ uri_allow_list: original + ',' + redirect }]])
})

it('stops when the redirect list changes while reading', async () => {
  const request = vi.fn().mockResolvedValueOnce('').mockResolvedValueOnce('https://other.example.org')
  await expect(configureAuth(true, request)).rejects.toThrow('changed')
  expect(request).toHaveBeenCalledTimes(2)
})

it('creates a restricted environment and refuses extra policies or missing review', () => {
  let env
  const rules = { total_count: 0, branch_policies: [] }
  function request(path, method, body) {
    if (path.includes('?per_page=')) return { total_count: 0, environments: [] }
    if (path.startsWith('users/')) return { id: 123 }
    if (method === 'PUT') {
      expect(body.reviewers).toEqual([{ type: 'User', id: 123 }])
      env = { ...body, name: 'ios-staging', protection_rules: [
        { type: 'required_reviewers', reviewers: [{ reviewer: { login: 'russelldonders' } }] },
      ] }
    }
    if (method === 'POST') {
      rules.total_count++
      rules.branch_policies.push(body)
    }
    return path.endsWith('policies') ? rules : env
  }
  configureGithub(true, request)
  expect(rules.total_count).toBe(2)
  expect(() => verifyEnvironment({ ...env, protection_rules: [] }, rules)).toThrow()
  expect(() => verifyEnvironment({ ...env, can_admins_bypass: true }, rules)).toThrow()
  expect(() => verifyEnvironment(env, { ...rules, total_count: 3 })).toThrow()
})
