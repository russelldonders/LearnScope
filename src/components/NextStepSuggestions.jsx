import { useLanguage } from '../context/LanguageContext'

// What AI suggested as the next step on a skill: a line on where the learner
// is, then goals to set and things to try, each with why. Choosing one only
// starts the usual flow -- a goal opens the goal form with it written in, an
// activity opens the quick log once it's been done -- so nothing is saved
// until the learner confirms it there.
export default function NextStepSuggestions({ suggestions, loading, error, onUseGoal, onLogActivity, onRetry, onClose }) {
  const { t } = useLanguage()

  return (
    <section
      aria-labelledby="next-step-heading"
      aria-busy={loading}
      className="mt-3 rounded-md border border-moss/40 bg-card p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 id="next-step-heading" className="font-display text-base text-ink">{t('skillGoals.nextStep.heading')}</h3>
        <button type="button" onClick={onClose} className="text-xs text-secondary hover:text-ink">
          {t('skillGoals.nextStep.close')}
        </button>
      </div>

      {loading && <p role="status" className="mt-2 text-sm text-secondary">{t('skillGoals.nextStep.loading')}</p>}
      {error && !loading && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}

      {suggestions && !loading && (
        <>
          {suggestions.summary && <p className="mt-1 text-sm text-ink">{suggestions.summary}</p>}

          {suggestions.goals.length > 0 && (
            <SuggestionList
              heading={t('skillGoals.nextStep.goalsHeading')}
              items={suggestions.goals.map((goal) => ({ key: goal.text, text: goal.text, reason: goal.reason }))}
              actionLabel={t('skillGoals.nextStep.useGoal')}
              onAction={(item) => onUseGoal(item.text)}
            />
          )}

          {suggestions.activities.length > 0 && (
            <SuggestionList
              heading={t('skillGoals.nextStep.activitiesHeading')}
              items={suggestions.activities.map((activity) => ({ key: activity.title, text: activity.title, reason: activity.reason }))}
              actionLabel={t('skillGoals.nextStep.logActivity')}
              onAction={(item) => onLogActivity(item.text)}
            />
          )}
        </>
      )}

      {!loading && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2">
          <p className="text-xs text-secondary">{t('skillGoals.nextStep.aiNote')}</p>
          <button type="button" onClick={onRetry} className="text-xs font-medium text-moss hover:underline">
            {t('skillGoals.nextStep.again')}
          </button>
        </div>
      )}
    </section>
  )
}

function SuggestionList({ heading, items, actionLabel, onAction }) {
  return (
    <div className="mt-3">
      <h4 className="font-mono text-[11px] uppercase tracking-wide text-secondary">{heading}</h4>
      <ul className="mt-1 divide-y divide-hairline">
        {items.map((item) => (
          <li key={item.key} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink break-words">{item.text}</p>
              <p className="text-xs text-secondary break-words">{item.reason}</p>
            </div>
            <button
              type="button"
              onClick={() => onAction(item)}
              aria-label={`${actionLabel}: ${item.text}`}
              className="shrink-0 self-start rounded-md border border-hairline px-3 py-1.5 text-xs font-medium text-ink hover:border-moss"
            >
              {actionLabel}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
