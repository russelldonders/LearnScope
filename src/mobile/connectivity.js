import { useSyncExternalStore } from 'react'

let offline = false
const listeners = new Set()
function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function updateConnection({ connected }) {
  offline = !connected
  for (const listener of listeners) listener()
}

export function useOffline() {
  return useSyncExternalStore(subscribe, () => import.meta.env.MODE === 'mobile' && offline)
}

export const offlineMessage = 'Offline. Keep this form open and reconnect to save. Changes are not queued.'
export const savedMessage = 'Rating saved. Some updates may be missing. Close this form and check the assessment history before adding anything else.'
