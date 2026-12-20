import { useEffect, useRef, useState } from 'react'

export default function PushTest() {
  const [status, setStatus] = useState('')
  const [token, setToken] = useState('')
  const current = useRef(null)
  useEffect(() => () => current.current?.(), [])

  async function register() {
    if (current.current) return
    const listeners = []
    let active = true
    let timer
    function cleanup() {
      active = false
      clearTimeout(timer)
      current.current = null
      for (const listener of listeners) void listener.remove()
    }
    current.current = cleanup
    setStatus('Waiting for Apple…')
    function finish(message, value = '') {
      if (!active) return
      cleanup()
      setStatus(message)
      setToken(value)
    }
    function fail() {
      finish('Could not register. Check your connection and try again.')
    }
    try {
      const { PushNotifications: push } = await import('@capacitor/push-notifications')
      if (!active) return
      const permission = await push.requestPermissions()
      if (!active) return
      if (permission.receive !== 'granted') {
        return finish('Allow notifications in iPhone Settings → Notifications → LearnScope, then retry.')
      }
      for (const [event, callback] of [
        ['registrationError', fail],
        ['registration', ({ value }) => finish('Copy this device token only into Apple’s Push Notifications Console.', value)],
      ]) {
        const listener = await push.addListener(event, callback)
        if (!active) return void listener.remove()
        listeners.push(listener)
      }
      timer = setTimeout(fail, 30000)
      await push.register()
    } catch {
      fail()
    }
  }

  return (
    <section className="mb-4 rounded-xl border border-secondary p-4 text-sm text-ink">
      <h3 className="font-semibold">Test iPhone notifications</h3>
      <p>Allow a manual push test on this device. Manage goal reminders in Profile.</p>
      <p role="status">{status}</p>
      {token ? (
        <input readOnly aria-label="Apple device token" value={token} onFocus={event => event.target.select()}
          className="mt-2 min-h-11 w-full bg-paper px-2 text-base select-text" />
      ) : (
        <button type="button" className="min-h-11 font-semibold underline"
          disabled={status === 'Waiting for Apple…'} onClick={register}>Enable test notifications</button>
      )}
    </section>
  )
}
