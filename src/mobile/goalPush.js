import { supabase } from '../lib/supabaseClient'

import { nativeAuth } from './auth'

const live = import.meta.env.VITE_MOBILE_SCHEME === 'app.learnscope.mobile'

let installation
async function phoneId() {
  const key = live ? 'learnscope-live-push-installation' : 'learnscope-beta-push-installation'
  const saved = await nativeAuth.storage.getItem(key)
  if (saved) return saved
  const id = crypto.randomUUID()
  await nativeAuth.storage.setItem(key, id)
  return id
}

export async function preference(op, owner, prefs = {}) {
  installation ??= phoneId().catch(error => { installation = null; throw error })
  const { data, error } = await supabase.rpc(live ? 'live_goal_settings' : 'beta_goal_settings', { op, prefs: { ...prefs, owner, installation: await installation } })
  if (error) throw error
  return data
}

export async function register(push, prompt) {
  const permission = await (prompt ? push.requestPermissions() : push.checkPermissions())
  if (permission.receive !== 'granted') throw Error('permission')
  const listeners = []
  let timer
  try {
    let accept, fail
    const registered = new Promise((resolve, reject) => { accept = resolve; fail = reject })
    listeners.push(await push.addListener('registration', ({ value }) => accept(value)))
    listeners.push(await push.addListener('registrationError', () => fail(Error('registration'))))
    timer = setTimeout(() => fail(Error('timeout')), 20000)
    push.register().catch(fail)
    return await registered
  } finally {
    clearTimeout(timer)
    for (const listener of listeners) void listener.remove()
  }
}

export async function disconnectPush(owner) {
  // Do not trap a user in the app if the network is unavailable. The server
  // also drops the registration when Supabase revokes the session.
  const { PushNotifications } = await import('@capacitor/push-notifications')
  await Promise.race([
    Promise.allSettled([PushNotifications.unregister(), preference('disable', owner)]),
    new Promise(resolve => setTimeout(resolve, 3000)),
  ])
}
