import { useLayoutEffect, useEffect, useState, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { App } from '@capacitor/app'
import { Network } from '@capacitor/network'
import { Browser } from '@capacitor/browser'
import { supabase } from '../lib/supabaseClient'
import { callback } from './auth'
import { updateConnection, useOffline } from './connectivity'
import './device.css'

export default function Device() {
  const { pathname, hash } = useLocation()
  const previousPath = useRef(pathname)
  useLayoutEffect(() => {
    if (previousPath.current !== pathname && !hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
    previousPath.current = pathname
  }, [pathname, hash])

  const navigate = useNavigate()
  const router = useRef(navigate)
  useEffect(() => { router.current = navigate }, [navigate])
  const offline = useOffline()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    let last
    async function open(event) {
      if (!active || !event?.url || last === event.url) return
      const result = callback(event.url)
      if (!result) return setFailed(true)
      last = event.url
      await Browser.close().catch(() => {})
      try {
        const { error } = await supabase.auth.exchangeCodeForSession(result.code)
        if (error) throw error
        setFailed(false)
        router.current(result.path, { replace: true })
      } catch {
        setFailed(true)
      }
    }
    let changed = false
    const status = value => {
      changed = true
      if (active) updateConnection(value)
    }
    const handles = [
      Network.addListener('networkStatusChange', status),
      App.addListener('appUrlOpen', open),
      App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) supabase.auth.startAutoRefresh()
        else supabase.auth.stopAutoRefresh()
      }),
    ]
    Network.getStatus().then(value => {
      if (!changed) status(value)
    }).catch(() => { if (!changed) status({ connected: navigator.onLine }) })
    App.getLaunchUrl().then(open)
    return () => {
      active = false
      handles.forEach(handle => handle.then(listener => listener.remove()))
    }
  }, [])
  return <>
    {offline && <div className="device-message" role="status">Offline. Standard forms are not queued. {import.meta.env.VITE_MOBILE_OFFLINE !== 'disabled' && 'Use the offline workspace to save work.'}</div>}
    {failed && <div className="device-message" role="alert">Link expired or invalid. Try again on this phone. <button onClick={() => setFailed(false)}>Dismiss</button></div>}
  </>
}
