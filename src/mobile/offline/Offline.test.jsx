import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { showOffline } from './events'
import Offline from './Offline'

const env = vi.hoisted(() => ({
  offline: true, user: { id: 'one' }, auth: vi.fn(), open: vi.fn(), count: vi.fn(),
  flush: vi.fn(), appState: null,
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' } }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async (_, fn) => {
  env.appState = fn
  return { remove() {} }
} } }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: env.user }) }))
vi.mock('../connectivity', () => ({ useOffline: () => env.offline }))
vi.mock('./vault', () => ({
  pendingCount: env.count, openVault: env.open, exclusive: async fn => fn(), authenticate: env.auth,
  valid: snapshot => snapshot?.verified === true,
}))
vi.mock('./queue', () => ({ flush: env.flush }))
vi.mock('./Workspace', () => ({ default: ({ state }) => <p>{state.snapshot.name}</p> }))

beforeEach(() => {
  vi.clearAllMocks()
  env.offline = true
  env.user = { id: 'one' }
  env.count.mockResolvedValue(1)
  env.open.mockResolvedValue({ state: { snapshot: { verified: true, name: 'Private learner' }, tasks: [{}] } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('does not read a saved copy before unlock and relocks after one minute away', async () => {
  render(<Offline />)
  await screen.findByText(/1 pending/)
  expect(env.open).not.toHaveBeenCalled()
  act(() => showOffline())
  env.auth.mockRejectedValueOnce(Error('cancelled'))
  fireEvent.click(screen.getByText('Unlock saved copy'))
  await screen.findByText(/Unlock failed/)
  expect(env.open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Unlock saved copy'))
  await screen.findByText('Private learner')
  const clock = vi.spyOn(Date, 'now').mockReturnValue(100)
  act(() => env.appState({ isActive: false }))
  clock.mockReturnValue(60200)
  act(() => env.appState({ isActive: true }))
  expect(screen.queryByText('Private learner')).toBeNull()
})

it('reconnects and drains pending work only for a signed-in account', async () => {
  const { rerender } = render(<Offline />)
  await screen.findByText(/1 pending/)
  expect(env.flush).not.toHaveBeenCalled()
  env.offline = false
  rerender(<Offline />)
  await waitFor(() => expect(env.flush).toHaveBeenCalledWith('one', expect.anything(), false))
  env.user = null
  rerender(<Offline />)
  expect(screen.queryByText(/pending/)).toBeNull()
})

it('will not display a delayed authentication result after closing', async () => {
  let resolve
  env.auth.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  render(<Offline />)
  await screen.findByText(/1 pending/)
  act(() => showOffline())
  fireEvent.click(screen.getByText('Unlock saved copy'))
  fireEvent.click(screen.getByText('Done'))
  await act(async () => resolve())
  expect(env.open).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})
