import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PushNotifications as push } from '@capacitor/push-notifications'
import PushTest from './PushTest'
afterEach(cleanup)

const remove = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    requestPermissions: vi.fn(),
    addListener: vi.fn(async () => ({ remove })),
    register: vi.fn(),
  },
}))

it('only asks on tap and respects denial', async () => {
  push.requestPermissions.mockResolvedValue({ receive: 'denied' })
  render(<PushTest />)
  expect(push.requestPermissions).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button'))
  await screen.findByText(/iPhone Settings/)
  expect(push.register).not.toHaveBeenCalled()
})

it('shows the device token and releases registration listeners', async () => {
  push.requestPermissions.mockResolvedValue({ receive: 'granted' })
  push.register.mockImplementation(() => {
    push.addListener.mock.calls.find(([event]) => event === 'registration')[1]({ value: 'test-token' })
  })
  render(<PushTest />)
  fireEvent.click(screen.getByRole('button'))
  await screen.findByDisplayValue('test-token')
  expect(remove).toHaveBeenCalledTimes(2)
})
