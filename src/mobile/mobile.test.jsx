import CaptureFiles from './CaptureFiles'
import RecordActivityModal from '../components/RecordActivityModal'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter, useLocation } from 'react-router-dom'
import { settings, staging } from '../../mobile/config.mjs'
import { callback, nativeAuth } from './auth'
import { mobileFetch } from './transport'
import Device from './Device'
import EvidenceFields from '../components/EvidenceFields'
import { uploadEvidenceFiles } from '../lib/skillEvidence'

const mocks = vi.hoisted(() => ({
  listeners: {}, start: vi.fn(), stop: vi.fn(), upload: vi.fn(), exchange: vi.fn(), remove: vi.fn(), set: vi.fn(), get: vi.fn(),
}))
vi.mock('../lib/supabaseClient', () => ({ supabase: {
  auth: { exchangeCodeForSession: mocks.exchange, startAutoRefresh: mocks.start, stopAutoRefresh: mocks.stop },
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
  const scheme = 'app.learnscope.mobile.staging'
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
  vi.stubEnv('MODE', 'mobile')
  render(<MemoryRouter><Device /></MemoryRouter>)
  expect(await screen.findByRole('status')).toHaveTextContent('not queued')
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

function CurrentPath() {
  return <output>{useLocation().pathname}</output>
}

it('exchanges a recovery code once, rejects foreign links and follows app lifecycle', async () => {
  vi.stubEnv('VITE_MOBILE_SCHEME', 'app.learnscope.mobile.staging')
  mocks.exchange.mockResolvedValue({ error: null })
  render(<MemoryRouter><Device /><CurrentPath /></MemoryRouter>)
  const { appUrlOpen, appStateChange } = mocks.listeners
  await act(() => appUrlOpen({ url: 'app.learnscope.mobile://auth/callback/dashboard?code=bad' }))
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(mocks.exchange).not.toHaveBeenCalled()
  const event = { url: 'app.learnscope.mobile.staging://auth/callback/reset-password?code=good' }
  await act(() => appUrlOpen(event))
  await act(() => appUrlOpen(event))
  expect(mocks.exchange).toHaveBeenCalledExactlyOnceWith('good')
  expect(screen.getByText('/reset-password')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
  appStateChange({ isActive: false })
  appStateChange({ isActive: true })
  expect(mocks.stop).toHaveBeenCalledOnce()
  expect(mocks.start).toHaveBeenCalledOnce()
})

it('shows local photo size and releases the preview on removal', () => {
  vi.stubEnv('MODE', 'mobile')
  const create = vi.fn(() => 'blob:preview')
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = create
    static revokeObjectURL = revoke
  })
  try {
    const file = new File(['test'], 'evidence.jpg', { type: 'image/jpeg' })
    const change = vi.fn()
    const form = files => <EvidenceFields evidenceUrl="" files={files} onFilesChange={change} />
    const { rerender } = render(form([file]))
    expect(screen.getByText('1 KB')).toBeInTheDocument()
    expect(create).toHaveBeenCalledWith(file)
    fireEvent.click(screen.getByRole('button', { name: /remove evidence.jpg/ }))
    expect(change).toHaveBeenCalledWith([])
    rerender(form([]))
    expect(revoke).toHaveBeenCalledWith('blob:preview')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('does not fall back to browser storage when device storage is locked', async () => {
  mocks.set.mockRejectedValueOnce(Error('Locked'))
  await expect(nativeAuth.storage.setItem('test-device-session', 'mock')).rejects.toThrow('Locked')
  expect(localStorage.getItem('test-device-session')).toBeNull()
  expect(sessionStorage.getItem('test-device-session')).toBeNull()
})

it('separates Apple identifiers and isolates credentials, local data and callbacks', () => {
  const env = { MOBILE_PUBLIC_KEY: 'sb_publishable_01234567890123456789' }
  const stage = settings({ ...env, MOBILE_WEB_ORIGIN: 'https://staging.example.org' }, 'staging')
  const release = settings({ ...env, MOBILE_WEB_ORIGIN: 'https://example.org', PRODUCTION_PROJECT_REF: 'bcdefghijklmnopqrstu' }, 'production')
  expect(release.appId).toBe('app.learnscope.mobile')
  expect(stage.appId).toBe('app.learnscope.mobile.staging')
  expect(stage.icon).not.toBe(release.icon)
  expect(stage.appName).toBe('LearnScope Beta')
  expect(stage.hostname).not.toBe(release.hostname)
  expect(stage.storageKey).not.toBe(release.storageKey)
  expect(stage.url).not.toBe(release.url)
  for (const [a, b] of [[stage, release], [release, stage]]) {
    const url = a.scheme + '://auth/callback/dashboard?code=test'
    expect(callback(url, a.scheme)).toEqual({ code: 'test', path: '/dashboard' })
    expect(callback(url, b.scheme)).toBeNull()
  }
})

it('hands off camera, video and document selections only within the evidence limit', () => {
  const onSelect = vi.fn()
  render(<CaptureFiles onSelect={onSelect} />)
  const camera = screen.getByLabelText('Photo')
  expect(camera).toHaveAttribute('capture', 'environment')
  expect(camera).toHaveAttribute('accept', 'image/*')
  expect(screen.getByLabelText('Video')).toHaveAttribute('accept', 'video/*')
  const files = screen.getByLabelText('Files')
  expect(files).not.toHaveAttribute('capture')
  const doc = new File(['example'], 'certificate.pdf')
  fireEvent.change(files, { target: { files: [doc, { size: 10485761 }] } })
  expect(screen.getByRole('alert')).toBeVisible()
  expect(onSelect).not.toHaveBeenCalled()
  fireEvent.change(files, { target: { files: [doc] } })
  expect(onSelect).toHaveBeenCalledWith([doc])
})

it('keeps a capture draft editable and allows removal before any save', () => {
  vi.stubEnv('MODE', 'mobile')
  const onSave = vi.fn()
  const draft = { text: 'Installed carpet', files: [new File(['test'], 'room.jpg')] }
  render(<RecordActivityModal initialDraft={draft} actor={{ name: 'Tester' }} skills={[]} onClose={vi.fn()} onSave={onSave} />)
  expect(screen.getByDisplayValue(draft.text)).toBeVisible()
  expect(screen.getByText(/Evidence attached/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'evidenceFields.remove room.jpg' }))
  expect(screen.queryByText(/Evidence attached/)).toBeNull()
  expect(onSave).not.toHaveBeenCalled()
})

it('rejects staged endpoints, mismatched builds and privileged production inputs', () => {
  const env = { MOBILE_TARGET: 'production', PRODUCTION_PROJECT_REF: 'bcdefghijklmnopqrstu',
    MOBILE_PUBLIC_KEY: 'sb_publishable_01234567890123456789', MOBILE_WEB_ORIGIN: 'https://live.example.org' }
  for (const patch of [{ PRODUCTION_PROJECT_REF: staging }, { MOBILE_WEB_ORIGIN: 'https://staging.example.org' },
    { MOBILE_TARGET: 'staging' }, { MOBILE_WEB_ORIGIN: 'https://preview.example.org' },
    { MOBILE_PUBLIC_KEY: 'sb_secret_xxxxxxxxxxxxxxxxxxxxxxxxxxx' }]) {
    expect(() => settings({ ...env, ...patch }, 'production')).toThrow()
  }
})

it('starts new mobile sections at the top while preserving filters and anchors', async () => {
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  try {
    await act(async () => {
      render(<MemoryRouter initialEntries={['/dashboard']}>
        <Device />
        <Link to="/skills">Skills</Link>
        <Link to="/skills?filter=all">Filter</Link>
        <Link to="/learning#course">Course</Link>
      </MemoryRouter>)
    })
    fireEvent.click(screen.getByText('Skills'))
    expect(scroll).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' })
    fireEvent.click(screen.getByText('Filter'))
    fireEvent.click(screen.getByText('Course'))
    expect(scroll).toHaveBeenCalledTimes(1)
  } finally {
    scroll.mockRestore()
  }
})
