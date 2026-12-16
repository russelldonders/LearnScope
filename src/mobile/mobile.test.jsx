import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { settings, staging } from '../../mobile/config.mjs'
import { callback, nativeAuth } from './auth'
import { mobileFetch } from './transport'
import Device from './Device'
import EvidenceFields from '../components/EvidenceFields'
import { uploadEvidenceFiles } from '../lib/skillEvidence'

const mocks = vi.hoisted(() => ({
  listeners: {}, upload: vi.fn(), exchange: vi.fn(), remove: vi.fn(), set: vi.fn(), get: vi.fn(),
}))
vi.mock('../lib/supabaseClient', () => ({ supabase: {
  auth: { exchangeCodeForSession: mocks.exchange },
  storage: { from: (bucket) => bucket === 'skill-evidence' && { upload: mocks.upload } },
} }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
vi.mock('@aparajita/capacitor-secure-storage', () => ({
  SecureStorage: mocks, KeychainAccess: { whenUnlockedThisDeviceOnly: 1 },
}))
vi.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ t: key => key }) }))
vi.mock('@capacitor/network', () => ({ Network: {
  addListener: async (key, fn) => { mocks.listeners[key] = fn; return { remove: vi.fn() } },
  getStatus: async () => ({ connected: false }),
} }))
vi.mock('@capacitor/browser', () => ({ Browser: { close: async () => {} } }))
vi.mock('@capacitor/app', () => ({ App: {
  addListener: async (key, fn) => { mocks.listeners[key] = fn; return { remove: vi.fn() } },
  getLaunchUrl: async () => null,
} }))
afterEach(() => { cleanup(); vi.unstubAllEnvs() })

it('locks staging to its project and rejects privileged or unrelated keys', () => {
  const env = { MOBILE_WEB_ORIGIN: 'https://staging.example.org' }
  const key = (role, ref) => 'a.' + Buffer.from(JSON.stringify({ role, ref })).toString('base64url') + '.b'
  for (const value of ['sb_secret_123', key('service_role', staging), key('anon', 'other')]) {
    expect(() => settings({ ...env, MOBILE_PUBLIC_KEY: value }, 'staging')).toThrow()
  }
  env.MOBILE_PUBLIC_KEY = key('anon', staging)
  expect(settings(env, 'staging').url).toBe('https://' + staging + '.supabase.co')
  expect(() => settings(env, 'production')).toThrow()
  expect(() => settings({ ...env, MOBILE_WEB_ORIGIN: 'https://learnscope.example' }, 'staging')).toThrow()
})

it('accepts a single PKCE code only for known scheme, host and routes', () => {
  const scheme = 'app.learnscope.staging'
  const prefix = scheme + '://auth/callback/'
  expect(callback(prefix + 'welcome?invite=a&code=abc&next=bad', scheme)).toEqual({ path: '/welcome?invite=a', code: 'abc' })
  for (const url of ['https://auth/callback/profile?code=x', scheme + '://evil/callback/profile?code=x',
    prefix + 'admin?code=x', prefix + 'dashboard?code=x&code=y', prefix + 'profile#access_token=x']) {
    expect(callback(url, scheme)).toBeNull()
  }
})

it('stores and removes sessions without synchronizing the keychain', async () => {
  await nativeAuth.storage.setItem('session', 'data')
  expect(mocks.set).toHaveBeenCalledWith('session', 'data', false, false, 1)
  mocks.get.mockResolvedValue('data')
  expect(await nativeAuth.storage.getItem('session')).toBe('data')
  await nativeAuth.storage.removeItem('session')
  expect(mocks.remove).toHaveBeenCalledWith('session', false)
})

it('warns while offline and clears on reconnect', async () => {
  render(<MemoryRouter><Device /></MemoryRouter>)
  expect(await screen.findByRole('status')).toHaveTextContent('not queued')
  const { act } = await import('react')
  await act(() => mocks.listeners.networkStatusChange({ connected: true }))
  expect(screen.queryByRole('status')).toBeNull()
})

it('routes JSON only to the configured origin and never retries interrupted writes', async () => {
  const original = vi.fn()
  const request = vi.fn().mockRejectedValue(Error('offline'))
  const send = mobileFetch(original, request, 'https://stage.example')
  await send('https://example.org/api/test')
  expect(original).toHaveBeenCalledOnce()
  await expect(send('/api/../other')).rejects.toThrow()
  await expect(send('/api/send-email', { method: 'POST' })).rejects.toThrow('offline')
  expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ disableRedirects: true, url: 'https://stage.example/api/send-email' }))
})

it('passes a captured photo to private evidence storage with its original type', async () => {
  vi.stubEnv('MODE', 'mobile')
  const change = vi.fn()
  render(<EvidenceFields evidenceUrl="" files={[]} onFilesChange={change} />)
  const photo = screen.getByLabelText('Take photo')
  expect(photo).toHaveAttribute('capture', 'environment')
  expect(screen.getByLabelText('Record video')).toHaveAttribute('accept', 'video/*')
  fireEvent.change(photo, { target: { files: [{ size: 11 * 1024 ** 2 }] } })
  expect(screen.getByRole('alert')).toHaveTextContent('Nothing added')
  expect(change).not.toHaveBeenCalled()
  const file = new File(['photo'], 'work.jpg', { type: 'image/jpeg' })
  fireEvent.change(photo, { target: { files: [file] } })
  mocks.upload.mockResolvedValue({ error: null })
  await uploadEvidenceFiles('user', 'skill', 'review', change.mock.calls[0][0])
  expect(mocks.upload).toHaveBeenCalledWith('user/skill/review-0.jpg', file, { upsert: true, contentType: 'image/jpeg' })
  await expect(uploadEvidenceFiles('user', 'skill', 'review', [{ size: 11 * 1024 ** 2 }])).rejects.toThrow('10MB')
})
