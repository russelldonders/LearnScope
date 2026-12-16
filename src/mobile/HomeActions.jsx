import { Link } from 'react-router-dom'
import { useLanguage } from '../context/LanguageContext'

export default function HomeActions({ hasSkills, manager, onLog }) {
  const { t } = useLanguage()
  return (
    <div className="flex flex-wrap gap-2 text-sm font-medium">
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
