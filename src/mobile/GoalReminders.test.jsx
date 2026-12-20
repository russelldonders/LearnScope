import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { GoalPushListener, GoalSettings } from './GoalReminders'

const mocks = vi.hoisted(() => ({
  events: {}, rpc: vi.fn(), permission: vi.fn(), unregister: vi.fn(), user: { id: 'one' },
}))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user }) }))
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('./auth', () => ({ nativeAuth: { storage: { getItem: async () => 'phone' } } }))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'ios' } }))
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: {
  addListener: async (name, handler) => {
    mocks.events[name] = handler
    return { remove: () => delete mocks.events[name] }
  },
  register: async () => mocks.events.registration({ value: 'device' }),
  requestPermissions: mocks.permission, unregister: mocks.unregister,
} }))
beforeEach(() => {
  mocks.rpc.mockImplementation(async (_, { op, prefs }) => ({ data: op === 'enable' ? prefs : null }))
  mocks.permission.mockResolvedValue({ receive: 'granted' })
  mocks.unregister.mockResolvedValue()
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('asks only on opt-in, prevents quiet-hour reminders and revokes on disable', async () => {
  render(<GoalSettings />)
  const button = screen.getByText('Enable reminders')
  await waitFor(() => expect(button.disabled).toBe(false))
  expect(mocks.permission).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Reminder time'), { target: { value: '22:00' } })
  expect(button.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Reminder time'), { target: { value: '08:00' } })
  fireEvent.click(screen.getByLabelText('Include weekends'))
  fireEvent.click(button)
  await screen.findByText('Reminders saved.')
  expect(mocks.rpc).toHaveBeenLastCalledWith('beta_goal_settings', {
    op: 'enable', prefs: expect.objectContaining({ owner: 'one', installation: 'phone', token: 'device', at: '08:00', weekends: true }),
  })
  fireEvent.click(screen.getByText('Turn off reminders'))
  await screen.findByText('Reminders off.')
  expect(mocks.unregister).toHaveBeenCalled()
  expect(mocks.rpc.mock.calls.at(-1)[1].op).toBe('disable')
})

it('keeps reminders off if iOS denies permission', async () => {
  mocks.permission.mockResolvedValue({ receive: 'denied' })
  render(<GoalSettings />)
  const button = screen.getByText('Enable reminders')
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
  await screen.findByText(/Allow notifications/)
  expect(mocks.rpc).toHaveBeenCalledTimes(1)
})

it('opens only Capture for a reminder tap and ignores arbitrary links', async () => {
  function Path() {
    const loc = useLocation()
    return <span>{loc.pathname}{loc.state?.capture && ' capture'}</span>
  }
  render(<MemoryRouter><GoalPushListener /><Path /></MemoryRouter>)
  const tap = mocks.events.pushNotificationActionPerformed
  const notification = { data: { kind: 'goal-check-in', url: '/admin' } }
  await act(async () => tap({ actionId: 'dismiss', notification }))
  expect(screen.getByText('/')).toBeTruthy()
  await act(async () => tap({ actionId: 'tap', notification }))
  expect(screen.getByText('/dashboard capture')).toBeTruthy()
})
