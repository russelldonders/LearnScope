import { useLanguage } from '../context/LanguageContext'

// A new learner's first steps, as one list in place of separate prompts
// (an empty-profile box, a current-role banner, an empty goals section and
// a row of zero counts). Each step: { key, title, done, actionLabel,
// onAction, blockedReason }.
export default function GettingStarted({ steps, onHide }) {
  const { t } = useLanguage()
  const doneCount = steps.filter((step) => step.done).length
  return (
    <section aria-labelledby="getting-started-heading" className="rounded-lg border border-hairline bg-card p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="getting-started-heading" className="font-display text-xl text-ink">{t('dashboard.gettingStarted.title')}</h2>
        <p className="font-mono text-xs text-secondary shrink-0">
          {t('dashboard.gettingStarted.progress', { done: doneCount, total: steps.length })}
        </p>
      </div>
      <div
        className="mt-3 h-1.5 rounded-full bg-paper overflow-hidden"
        role="progressbar"
        aria-labelledby="getting-started-heading"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={doneCount}
      >
        <div className="h-full bg-moss" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-4 divide-y divide-hairline">
        {steps.map((step) => (
          <li key={step.key} className="flex items-center gap-3 py-3">
            <span
              aria-hidden="true"
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] ${
                step.done ? 'border-moss bg-moss text-paper' : 'border-hairline'
              }`}
            >
              {step.done ? '✓' : ''}
            </span>
            <span className={`min-w-0 flex-1 text-sm ${step.done ? 'text-secondary line-through' : 'text-ink'}`}>
              {step.title}
              {step.done && <span className="sr-only"> ({t('dashboard.gettingStarted.done')})</span>}
              {!step.done && step.blockedReason && (
                <span className="block text-xs text-secondary no-underline">{step.blockedReason}</span>
              )}
            </span>
            {!step.done && (
              <button
                type="button"
                onClick={step.onAction}
                disabled={Boolean(step.blockedReason)}
                className="shrink-0 rounded-md border border-hairline bg-paper px-3 py-1.5 text-xs font-medium text-ink hover:bg-card disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {step.actionLabel}
              </button>
            )}
          </li>
        ))}
      </ol>
      <button type="button" onClick={onHide} className="mt-3 text-xs text-secondary hover:text-ink">
        {t('dashboard.gettingStarted.hide')}
      </button>
    </section>
  )
}
