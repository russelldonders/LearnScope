import { useEffect, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { App } from '@capacitor/app'
import { Network } from '@capacitor/network'
import { Browser } from '@capacitor/browser'
import { supabase } from '../lib/supabaseClient'
import { callback } from './auth'
import './device.css'

export default function Device() {
  const navigate = useNavigate()
  const router = useRef(navigate)
  useEffect(() => { router.current = navigate }, [navigate])
  const [offline, setOffline] = useState(false)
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
    const status = ({ connected }) => active && setOffline(!connected)
    const handles = [
      Network.addListener('networkStatusChange', status),
      App.addListener('appUrlOpen', open),
      App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) supabase.auth.startAutoRefresh()
        else supabase.auth.stopAutoRefresh()
      }),
    ]
    Network.getStatus().then(status)
    App.getLaunchUrl().then(open)
    return () => {
      active = false
      handles.forEach(handle => handle.then(listener => listener.remove()))
    }
  }, [])
  return <>
    {offline && <div className="device-message" role="status">Offline. Reconnect before submitting. Changes are not queued.</div>}
    {failed && <div className="device-message" role="alert">Link expired or invalid. Try again on this phone. <button onClick={() => setFailed(false)}>Dismiss</button></div>}
  </>
}
