import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { File } from 'node:buffer'
import { cipher, openVault, lifetime, valid, beforeLogout } from './vault'
import { enqueue, flush } from './queue'
import { eligible, version } from './data'

const fake = vi.hoisted(() => ({
  disk: new Map(), keys: new Map(), user: vi.fn(), manager: vi.fn(), detail: vi.fn(), write: vi.fn(),
}))
vi.mock('../auth', () => ({ nativeAuth: {
  storageKey: 'stage', storage: {
    getItem: async k => fake.keys.get(k) ?? null,
    setItem: async (k, v) => { fake.write(); fake.keys.set(k, v) },
    removeItem: async k => fake.keys.delete(k),
  },
} }))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'ios' } }))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { LibraryNoCloud: 'private' },
  Filesystem: {
    writeFile: async ({ path, data }) => fake.disk.set(path, data),
    readFile: async ({ path }) => ({ data: fake.disk.get(path) }),
    readdir: async ({ path }) => ({ files: [...fake.disk.keys()].filter(k => k.startsWith(path + '/')).map(k => ({ name: k.split('/').pop() })) }),
    deleteFile: async ({ path }) => fake.disk.delete(path),
    rmdir: async () => fake.disk.clear(),
  },
}))
vi.mock('../../lib/supabaseClient', () => ({ supabase: { auth: { getUser: fake.user } } }))
vi.mock('../../lib/managerTeams', () => ({
  createManagerTeamSkillAssessment: fake.manager, getManagerTeamSkillDetail: fake.detail,
  setManagerTeamSkillAssessmentEvidence: vi.fn(),
}))

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('File', File)
  fake.disk.clear()
  fake.keys.clear()
  vi.clearAllMocks()
  fake.user.mockResolvedValue({ data: { user: { id: 'owner' } } })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function prepared() {
  const v = await openVault('owner', true)
  v.state.snapshot = { verified: Date.now() }
  await v.commit()
  return v
}

it('authenticates the owner, record id and ciphertext, and never reuses an IV', async () => {
  const secret = btoa('a'.repeat(32))
  const codec = await cipher(secret, 'owner')
  const body = new TextEncoder().encode('learner data')
  const data = await codec.seal('a', body)
  expect(await codec.seal('a', body)).not.toEqual(data)
  await expect(codec.open('b', data)).rejects.toThrow()
  await expect((await cipher(secret, 'other')).open('a', data)).rejects.toThrow()
  await expect(codec.open('a', data.slice(0,-8))).rejects.toThrow()
})

it('persists encrypted files and recovers the prior manifest on interrupted commit', async () => {
  const v = await prepared()
  await enqueue(v, { title: 'secret title' }, [new File(['private bytes'], 'private.pdf')])
  await v.commit()
  expect([...fake.disk.values()].join()).not.toMatch(/private|secret title/)
  expect(await openVault('other')).toBeNull()
  v.state.tasks = []
  fake.write.mockImplementationOnce(() => { throw Error('locked') })
  await expect(v.commit()).rejects.toThrow('locked')
  const reopened = await openVault('owner')
  expect(await (await reopened.file(reopened.state.tasks[0].files[0])).text()).toBe('private bytes')
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  expect(await beforeLogout('owner')).toBe(false)
  confirm.mockReturnValue(true)
  await beforeLogout('owner')
  expect(await openVault('owner')).toBeNull()
  expect(fake.disk.size).toBe(0)
})

it('blocks expired or future records and oversized evidence', async () => {
  const v = await prepared()
  expect(valid({ verified: 3 }, 2)).toBe(false)
  expect(valid({ verified: 3 }, lifetime + 3)).toBe(false)
  await expect(enqueue(v, {}, [{ size: 10485761 }])).rejects.toThrow('10 MB')
  v.state.snapshot.verified = 0
  await expect(enqueue(v, {})).rejects.toThrow()
})

it('retries interrupted entries with stable ids and removes confirmed work only', async () => {
  const v = await prepared()
  await enqueue(v, { title: 'first' })
  await enqueue(v, { title: 'second' })
  const id = v.state.tasks[0].id
  const send = vi.fn().mockRejectedValueOnce(Error('lost')).mockResolvedValue(undefined)
  await flush('owner', v, false, send)
  await flush('owner', v, false, send)
  expect(send).toHaveBeenCalledTimes(2)
  const resumed = await openVault('owner')
  expect(resumed.state.tasks.map(t => t.id)).toEqual([id])
  await flush('owner', resumed, true, send)
  expect(resumed.state.tasks).toEqual([])
})

it('checks account, access and changed assessment history, and never replays an uncertain rating', async () => {
  const v = await prepared()
  const detail = { assessments: [], level: 2 }
  await enqueue(v, { kind: 'observation', member: 'm', skill: 's', version: version(detail) })
  fake.user.mockResolvedValueOnce({ data: { user: { id: 'other' } } })
  await flush('owner', v, true)
  expect(fake.detail).not.toHaveBeenCalled()
  fake.detail.mockRejectedValueOnce(Error('revoked')).mockResolvedValueOnce({ ...detail, level: 3 }).mockResolvedValue(detail)
  await flush('owner', v, true)
  await flush('owner', v, true)
  expect(fake.manager).not.toHaveBeenCalled()
  fake.manager.mockRejectedValueOnce(Error('response lost'))
  await flush('owner', v, true)
  await flush('owner', await openVault('owner'), true)
  expect(fake.manager).toHaveBeenCalledTimes(1)
  expect(v.state.tasks[0].uncertain).toBe(true)
})

it('allows practice pages and excludes scored or external resources', () => {
  const page = type => ({ id: 'a', type: 'page', page_content: { blocks: [{ type, content: 'lesson' }] } })
  expect(eligible(page('knowledge_check'))).toBe(true)
  expect(eligible(page('test_question'))).toBe(false)
  expect(eligible({ id: 'a', type: 'lti' })).toBe(false)
  expect(eligible({ id: 'a', type: 'video', video_edit: {}, storage_path: 'edited.mp4' })).toBe(false)
})
