import { Link } from 'react-router-dom'
import { useLanguage } from '../context/LanguageContext'

export default function HomeActions({ hasSkills, manager, firstName, counts, onLog }) {
  const { t } = useLanguage()
  return (
    <div className="flex flex-wrap gap-2 text-sm font-medium">
      {firstName && <h2 className="w-full break-words font-display text-2xl text-ink">Hello, {firstName}</h2>}
      {counts && (
        <div className="grid w-full grid-cols-3 divide-x divide-hairline rounded-2xl border border-hairline bg-card py-3">
          {['skills', 'learning', 'experience'].map(page => (
            <Link key={page} to={'/' + page} className="flex flex-col items-center gap-1 text-center text-secondary text-xs">
              <span className="font-display text-2xl text-ink">{counts[page === 'learning' ? 'courses' : page]}</span>
              {t('nav.' + page)}
            </Link>
          ))}
        </div>
      )}
      {hasSkills && (
        <button type="button" onClick={onLog} className="flex-1 rounded-lg bg-moss text-paper px-3 py-3">
          {t('modals.recordActivity.logActivity')}
        </button>
      )}
      {manager && (
        <Link to="/team" className="flex flex-1 items-center justify-center rounded-lg bg-card text-ink border border-hairline px-3 py-3">
          {t('connections.tabs.myTeam')}
        </Link>
      )}
    </div>
  )
}
