import { Capacitor, registerPlugin } from '@capacitor/core'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { App } from '@capacitor/app'
import { useAuth } from '../../context/AuthContext'
import { useOffline } from '../connectivity'
import { authenticate, exclusive, openVault, pendingCount, valid } from './vault'
import AccessibleDialog from '../../components/AccessibleDialog'

const grace = Capacitor.getPlatform() === 'ios' ? registerPlugin('SyncWindow') : null
const Workspace = lazy(() => import('./Workspace'))

export default function Offline() {
  const { user, localOwner, impersonation, needsOnboarding, needsName } = useAuth()
  const disconnected = useOffline()
  if (!user && localOwner && !impersonation) {
    if (disconnected) return <Controller key={'local-' + localOwner} uid={localOwner} />
    return <button className="w-full bg-moss text-paper" onClick={() => window.location.reload()}>Reconnect to LearnScope</button>
  }
  if (!user || impersonation || needsOnboarding || needsName) return null
  return <Controller key={user.id} uid={user.id} />
}

function Controller({ uid }) {
  const offline = useOffline()
  const [shown, setShown] = useState(false)
  const [pin, setPin] = useState(null)
  const [state, setState] = useState(null)
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const unlocked = useRef(false)
  const syncing = useRef(false)
  const active = useRef(true)
  const generation = useRef(0)

  function lock() {
    generation.current++
    unlocked.current = false
    setState(null)
    setMessage('')
  }
  function close() {
    lock()
    setShown(false)
    setPin(null)
  }
  function publish(vault) {
    setCount(vault.state.tasks.length)
    if (unlocked.current && valid(vault.state.snapshot)) setState(structuredClone(vault.state))
    else if (unlocked.current) {
      lock()
      setMessage('Connect and refresh to renew access. Pending work is kept.')
    }
  }

  async function sync(force = false) {
    if (offline || syncing.current || !active.current) return
    syncing.current = true
    try {
      await exclusive(async () => {
        const pending = await pendingCount(uid)
        setCount(pending)
        if (!pending || !active.current) return
        const vault = await openVault(uid)
        if (!vault || !active.current) return
        if (!valid(vault.state.snapshot)) {
          setMessage('Refresh offline access online to send your pending work.')
          return publish(vault)
        }
        setBusy(true)
        const { flush } = await import('./queue')
        await grace?.beginSync().catch(() => {})
        try { await flush(uid, vault, force) }
        finally { await grace?.endSync().catch(() => {}) }
        publish(vault)
        if (unlocked.current) setMessage(vault.state.tasks.length ? 'Check Pending for delivery details.' : 'Sync complete.')
      })
    } catch { setMessage('Could not sync. Reopen Offline and retry.') }
    finally { setBusy(false); syncing.current = false }
  }

  useEffect(() => {
    active.current = true
    let background = 0
    const show = event => {
      setPin(event.detail)
      setShown(true)
    }
    window.addEventListener('learnscope-offline', show)
    const handle = App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) background = Date.now()
      else {
        if (background && Date.now() - background > 60000) lock()
        sync()
      }
    })
    if (offline) exclusive(async () => {
      setCount(await pendingCount(uid))
    }).catch(() => {})
    else sync()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') sync()
    }, 60000)
    return () => {
      active.current = false
      clearInterval(timer)
      window.removeEventListener('learnscope-offline', show)
      handle.then(listener => listener.remove())
    }
    // The controller remounts on account changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, uid])

  useEffect(() => {
    if (!state) return
    const timer = setInterval(() => {
      if (!valid(state.snapshot)) lock()
    }, 1000)
    return () => clearInterval(timer)
  }, [state])

  async function run(change, notice = '', unlock = false) {
    const request = generation.current
    setBusy(true)
    setMessage('')
    try {
      if (unlock) {
        await authenticate()
        if (generation.current !== request) return false
        unlocked.current = true
      }
      return await exclusive(async () => {
        if (!active.current || generation.current !== request || !unlocked.current) return false
        const vault = await openVault(uid, unlock && !offline)
        if (!vault || (!unlock && !valid(vault.state.snapshot))) throw Error()
        if (unlock && !offline) {
          const { refresh } = await import('./data')
          await refresh(uid, vault.state)
        }
        if (change) await change(vault)
        if (!active.current || (unlock && generation.current !== request)) return false
        if (change || (unlock && !offline)) await vault.commit()
        setMessage(notice)
        publish(vault)
        if (unlock && !offline && vault.state.tasks.length) void sync()
        return true
      })
    } catch {
      if (unlock) lock()
      setMessage(unlock ? 'Unlock failed. Check your device lock and connect to prepare or refresh this account.' :
        'Could not save changes. Check available storage, access and connection. Try again.')
      return false
    } finally { setBusy(false) }
  }

  return <>
    {(offline || count > 0) && !shown && (
      <button className="w-full bg-moss text-paper px-3 py-2" onClick={() => setShown(true)}>
        {busy ? 'Syncing…' : 'Offline workspace'} · {count} pending
      </button>
    )}
    {shown && <AccessibleDialog overlayClassName="!z-[90]" label="Offline workspace" closeOnBackdrop={false} onClose={close}
      panelClassName="offline-panel flex flex-col bg-card text-ink w-full max-w-lg max-h-full rounded-2xl">
      <header className="flex items-center justify-between px-4 py-2 border-b border-hairline">
        <h2 className="font-display text-xl">Offline workspace</h2>
        <button onClick={close}>Done</button>
      </header>
      <div className="min-h-0 overflow-y-auto p-4 space-y-3">
        <p role="status" className="text-sm">{busy ? 'Working…' : message || (offline ? 'Offline' : 'Connected')}</p>
        {!state ? <>
          <p>Save a private copy of your profile, skills, goals, timeline and course list for 24 hours. Use a personal phone with a screen lock. Anyone able to unlock this device may access this copy.</p>
          <p>Only save content you have permission to take offline. Keep this phone until all pending work has synced.</p>
          <button disabled={busy} onClick={() => run(null, '', true)}>
            {offline ? 'Unlock saved copy' : 'Unlock and refresh'}
          </button>
        </> : <Suspense fallback={<p>Opening…</p>}>
          <Workspace {...{ uid, state, pin, busy, offline, run, sync }} onPinned={() => setPin(null)} onClose={close}
            onErase={async () => {
              if (!window.confirm('Remove all offline records and downloads on this phone?')) return
              try {
                await exclusive(async () => {
                  const vault = await openVault(uid)
                  if (!vault || vault.state.tasks.length) throw Error()
                  await vault.erase()
                })
                close()
              } catch { setMessage('Sync pending work before removing downloads.') }
            }} />
        </Suspense>}
      </div>
    </AccessibleDialog>}
  </>
}
