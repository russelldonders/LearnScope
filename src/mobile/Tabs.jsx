import { useEffect, useRef, useState } from 'react'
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
  const [open, setOpen] = useState(false)
  const nav = useRef(null)
  const toggle = useRef(null)
  const more = links.filter(link => !icons[link.to])
  function current(link) {
    return [link.to, ...(link.activePrefixes ?? [])].some(path => pathname === path || pathname.startsWith(path + '/'))
  }
  useEffect(() => {
    if (!open) return
    function outside(event) {
      if (!nav.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])
  function tab(link) {
    return <Link key={link.to} to={link.to} aria-current={current(link) ? 'page' : undefined} onClick={() => setOpen(false)}>
      {icons[link.to] && <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <path d={icons[link.to]} />
      </svg>}
      {t(link.label)}
    </Link>
  }
  return <nav className="device-tabs" ref={nav} onKeyDown={event => {
    if (open && event.key === 'Escape') {
      setOpen(false)
      toggle.current.focus()
    }
  }}>
    {links.filter(link => icons[link.to]).map(tab)}
    <button ref={toggle} type="button" aria-expanded={open} aria-controls="device-more"
      data-active={more.some(current)} onClick={() => setOpen(!open)}>
      <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="currentColor">
        {[5, 12, 19].map(x => <circle key={x} cx={x} cy="12" r="2" />)}
      </svg>
      {t('nav.more')}
    </button>
    <div id="device-more" hidden={!open}>{open && more.map(tab)}</div>
  </nav>
}
