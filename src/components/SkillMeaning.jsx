import { useState } from 'react'
import { useLanguage } from '../context/LanguageContext'
import { isCompleteLevelGuide } from '../lib/levelGuide'
import { MAX_MEANING_LENGTH, cleanMeaningInput, rewriteLevelGuides, saveSkillMeaning, suggestSkillMeaning } from '../lib/skillMeaning'

const INPUT_CLASS =
  'w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink text-sm focus:outline-none focus:ring-2 focus:ring-moss'

// What the skill means, under its name: the line every AI feature reads, so
// the level descriptions, knowledge checks, interviews and suggestions all
// take it in the same sense. A library skill shows the library's shared
// description; a custom skill's own can be written, suggested by AI (with a
// choice when the name could mean different things) or changed -- and then
// its level descriptions can be rewritten to match.
export default function SkillMeaning({ skill, onChange }) {
  const { t, language } = useLanguage()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [options, setOptions] = useState([])
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [offerRewrite, setOfferRewrite] = useState(false)
  const shared = skill.meaning_is_shared
  const meaning = skill.meaning

  function startEditing() {
    setDraft(meaning ?? '')
    setOptions([])
    setError(null)
    setOfferRewrite(false)
    setEditing(true)
  }

  async function handleSuggest() {
    setBusy('suggesting')
    setError(null)
    try {
      const result = await suggestSkillMeaning(skill.name, language)
      setDraft(result.meaning)
      setOptions(result.ambiguous ? result.options : [])
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  async function handleSave(e) {
    e.preventDefault()
    const next = cleanMeaningInput(draft)
    setBusy('saving')
    setError(null)
    try {
      await saveSkillMeaning(skill.id, next)
      onChange({ meaning: next, description: next })
      setEditing(false)
      const hasGuides = isCompleteLevelGuide(skill.knowledge_level_guide) || isCompleteLevelGuide(skill.practical_level_guide)
      setOfferRewrite(Boolean(next) && next !== meaning && hasGuides)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  async function handleRewrite() {
    setBusy('rewriting')
    setError(null)
    try {
      onChange(await rewriteLevelGuides(skill))
      setOfferRewrite(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  if (shared) {
    return meaning ? (
      <p data-skill-meaning="" className="mt-2 text-sm text-secondary max-w-prose" title={t('skillDetail.meaning.sharedHint')}>
        {meaning}
      </p>
    ) : null
  }

  if (editing) {
    return (
      <form onSubmit={handleSave} className="mt-3 max-w-prose space-y-2">
        <label htmlFor="skill-meaning-input" className="block text-xs text-secondary">
          {t('skillDetail.meaning.label', { name: skill.name })}
        </label>
        <textarea
          id="skill-meaning-input"
          rows={2}
          maxLength={MAX_MEANING_LENGTH}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t('skillDetail.meaning.placeholder')}
          aria-describedby="skill-meaning-hint"
          className={INPUT_CLASS}
        />
        <p id="skill-meaning-hint" className="text-xs text-secondary">{t('skillDetail.meaning.hint')}</p>
        {options.length > 1 && (
          <fieldset>
            <legend className="text-xs text-ink">{t('skillDetail.meaning.whichOne')}</legend>
            <div className="mt-1 flex flex-col items-start gap-1">
              {options.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={draft === option}
                  onClick={() => setDraft(option)}
                  className={`text-left text-sm rounded-md border px-3 py-1.5 ${draft === option ? 'border-moss text-ink' : 'border-hairline text-secondary hover:border-moss/60'}`}
                >
                  {option}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={Boolean(busy)} className="rounded-md bg-moss text-paper text-xs font-medium px-3 py-1.5 hover:opacity-90 disabled:opacity-60">
            {busy === 'saving' ? t('skillDetail.meaning.saving') : t('skillDetail.meaning.save')}
          </button>
          <button type="button" onClick={handleSuggest} disabled={Boolean(busy)} className="rounded-md border border-hairline text-ink text-xs font-medium px-3 py-1.5 hover:border-moss disabled:opacity-60">
            {busy === 'suggesting' ? t('skillDetail.meaning.suggesting') : t('skillDetail.meaning.suggest')}
          </button>
          <button type="button" onClick={() => setEditing(false)} disabled={Boolean(busy)} className="text-xs text-secondary hover:text-ink">
            {t('skillDetail.meaning.cancel')}
          </button>
        </div>
      </form>
    )
  }

  // Descriptions written before the skill had its meaning can still read it
  // another way, so they can be rewritten from it at any time.
  const hasGuides = isCompleteLevelGuide(skill.knowledge_level_guide) || isCompleteLevelGuide(skill.practical_level_guide)
  return (
    <div className="mt-2 max-w-prose">
      {meaning ? (
        <p data-skill-meaning="" className="text-sm text-secondary">
          {meaning}{' '}
          <button type="button" onClick={startEditing} className="text-xs font-medium text-moss hover:underline">
            {t('skillDetail.meaning.edit')}
          </button>
          {hasGuides && !offerRewrite && (
            <>
              {' · '}
              <button type="button" onClick={() => setOfferRewrite(true)} className="text-xs font-medium text-moss hover:underline">
                {t('skillDetail.meaning.rewriteLink')}
              </button>
            </>
          )}
        </p>
      ) : (
        <button type="button" onClick={startEditing} className="text-xs font-medium text-moss hover:underline">
          {t('skillDetail.meaning.add')}
        </button>
      )}
      {offerRewrite && (
        <div role="status" className="mt-2 rounded-md border border-hairline bg-paper p-3 text-sm text-ink">
          <p>{t('skillDetail.meaning.rewriteQuestion')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={handleRewrite} disabled={Boolean(busy)} className="rounded-md bg-moss text-paper text-xs font-medium px-3 py-1.5 hover:opacity-90 disabled:opacity-60">
              {busy === 'rewriting' ? t('skillDetail.meaning.rewriting') : t('skillDetail.meaning.rewrite')}
            </button>
            <button type="button" onClick={() => setOfferRewrite(false)} disabled={Boolean(busy)} className="text-xs text-secondary hover:text-ink">
              {t('skillDetail.meaning.keep')}
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  )
}
