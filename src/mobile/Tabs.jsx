import { showOffline } from './offline/events'
import { useOffline } from './connectivity'
import { useState } from 'react'
import AccessibleDialog from '../components/AccessibleDialog'
import { Link, useLocation } from 'react-router-dom'
import { useLanguage } from '../context/LanguageContext'

const icons = {
  '/dashboard': 'M3 10l9-7 9 7v11h-7v-7h-4v7H3Z',
  '/skills': 'M4 20v-5h3v5zM11 20V9h3v11zM18 20V4h3v16z',
  '/learning': 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
}

export default function Tabs({ links }) {
  const { t } = useLanguage()
  const { pathname } = useLocation()
  const offline = useOffline()
  const [open, setOpen] = useState(false)
  const more = links.filter(link => !icons[link.to])
  function current(link) {
    return [link.to, ...(link.activePrefixes ?? [])].some(path => pathname === path || pathname.startsWith(path + '/'))
  }
  const secondary = {
    '/experience': 'M3 7h18v14H3zM8 7V3h8v4M3 12h18M12 10v4',
    '/plans': 'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M8 15l3 3 5-5',
    '/connections': 'M16 21v-2a6 6 0 0 0-12 0v2M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M18 5q6 3 0 6M18 14q4 1 4 7',
  }
  function tab(link) {
    return <Link key={link.to} to={link.to} aria-current={(!open || !icons[link.to]) && current(link) ? 'page' : undefined} onClick={() => setOpen(false)}>
      {(icons[link.to] || secondary[link.to]) && <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <path d={icons[link.to] || secondary[link.to]} />
      </svg>}
      {t(link.label)}
    </Link>
  }
  return <>
    <nav className="device-tabs">
      {links.filter(link => icons[link.to] && link.to !== '/learning').map(tab)}
      <Link to="/dashboard" onClick={event => { if (offline && import.meta.env.VITE_MOBILE_OFFLINE !== 'disabled') { event.preventDefault(); showOffline() } }} state={{ capture: true }} className="device-capture">
        <span aria-hidden="true">+</span>Capture
      </Link>
      {links.filter(link => link.to === '/learning').map(tab)}
      <button type="button" aria-expanded={open} aria-haspopup="dialog"
        data-active={more.some(current)} onClick={event => { event.currentTarget.focus(); setOpen(true) }}>
        <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="currentColor">
          {[5, 12, 19].map(x => <circle key={x} cx={x} cy="12" r="2" />)}
        </svg>
        {t('nav.more')}
      </button>
    </nav>
    {open && <AccessibleDialog label={t('nav.more')} onClose={() => setOpen(false)}
      overlayClassName="!items-end" panelClassName="w-full max-w-md rounded-3xl bg-card p-4 text-ink">
      <div className="flex items-center justify-between border-b border-hairline">
        <h2 className="font-display text-xl">{t('nav.more')}</h2>
        <button type="button" aria-label="Close" className="w-11 text-2xl" onClick={() => setOpen(false)}>×</button>
      </div>
      <div id="device-more">{more.map(tab)}</div>
      {import.meta.env.VITE_MOBILE_OFFLINE !== 'disabled' && <button className="w-full border-t border-hairline py-3 text-left" onClick={() => { setOpen(false); showOffline() }}>Offline workspace</button>}
    </AccessibleDialog>}
  </>
}
