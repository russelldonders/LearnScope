import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { PushNotifications as push } from '@capacitor/push-notifications'
import { useAuth } from '../context/AuthContext'
import { preference, register } from './goalPush'

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const defaults = { at: '18:00', start: '21:00', end: '08:00', weekends: false }
const fields = { at: 'Reminder time', start: 'Quiet hours start', end: 'Quiet hours end' }

function quiet({ at, start, end }) {
  return start < end ? at >= start && at < end : start > end && (at >= start || at < end)
}

function Settings({ owner }) {
  const [form, setForm] = useState(defaults)
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    preference('read', owner).then(data => {
      if (!active) return
      setEnabled(!!data)
      if (data) setForm(data)
    }).catch(() => {
      if (active) setFailed(true)
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [owner])

  async function save(enable) {
    setBusy(true)
    setMessage('')
    try {
      if (enable) {
        const token = await register(push, true)
        const saved = await preference('enable', owner, { ...form, token, zone: zone() })
        setForm(saved)
      } else {
        await preference('disable', owner)
        await push.unregister().catch(() => {})
      }
      setEnabled(enable)
      setMessage(enable ? 'Reminders saved.' : 'Reminders off.')
    } catch (error) {
      setMessage(error.message === 'permission'
        ? 'Allow notifications for LearnScope Beta in iPhone Settings, then try again.'
        : 'Could not confirm this change. Reopen your profile to check before retrying.')
    } finally { setBusy(false) }
  }

  const invalid = Object.keys(fields).some(key => !form[key]) || quiet(form)
  return <section className="bg-card border border-hairline rounded-lg p-6 space-y-3">
    <h3 className="font-display text-lg text-ink">Goal reminders</h3>
    {failed ? <p role="status">Reminders unavailable. Reopen your profile when connected.</p> : <>
      <p className="text-sm text-secondary">Up to one private check-in a day when a goal needs attention.
        Enabling links this iPhone to your account and replaces any other reminder device. Signing out turns reminders off.</p>
      <p className="text-sm">{enabled ? 'On · ' + form.zone : busy ? 'Checking…' : 'Off'} · Save using {zone()}</p>
      {Object.entries(fields).map(([key, label]) => <label key={key} className="block">{label}
        <input className="block w-full bg-paper text-ink" disabled={busy} type="time" value={form[key]}
          onChange={event => setForm({ ...form, [key]: event.target.value })} />
      </label>)}
      <p className="text-sm">Set equal start and end times to skip quiet hours.</p>
      <label className="flex items-center gap-2 min-h-11"><input type="checkbox" checked={form.weekends} disabled={busy}
        onChange={event => setForm({ ...form, weekends: event.target.checked })} />Include weekends</label>
      {invalid && <p role="alert">Choose a reminder time outside quiet hours.</p>}
      <button type="button" className="w-full rounded-md bg-moss text-paper disabled:opacity-50"
        disabled={busy || invalid} onClick={() => save(true)}>{enabled ? 'Save reminders' : 'Enable reminders'}</button>
      {enabled && <button type="button" className="w-full underline" disabled={busy} onClick={() => save(false)}>Turn off reminders</button>}
      <p role="status">{message}</p>
    </>}
  </section>
}

export function GoalSettings() {
  const { user, impersonation } = useAuth()
  return user && !impersonation && Capacitor.getPlatform() === 'ios' ? <Settings key={user.id} owner={user.id} /> : null
}

export function GoalPushListener() {
  const { user, impersonation, loading } = useAuth()
  const owner = !impersonation && user?.id
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'ios') return
    const handle = push.addListener('pushNotificationActionPerformed', event => {
      if (event.actionId === 'tap' && event.notification.data?.kind === 'goal-check-in') setPending(true)
    })
    return () => { void handle.then(listener => listener.remove()).catch(() => {}) }
  }, [])
  useEffect(() => {
    if (loading || !pending) return
    setPending(false)
    if (owner) navigate('/dashboard', { state: { capture: true } })
  }, [loading, pending, owner, navigate])
  useEffect(() => {
    if (!owner || Capacitor.getPlatform() !== 'ios') return
    let active = true
    async function refresh() {
      if (!await preference('attach', owner) || !active) return
      if ((await push.checkPermissions()).receive === 'denied') {
        if (active) await preference('disable', owner)
        return
      }
      const token = await register(push, false)
      if (active) await preference('refresh', owner, { token })
    }
    void refresh().catch(() => {}) // Retry on the next launch, including after an offline start.
    return () => { active = false }
  }, [owner])
  return null
}
