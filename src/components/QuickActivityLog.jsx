import { useEffect, useMemo, useRef, useState } from 'react'
import CaptureFiles from '../mobile/CaptureFiles'
import SkillPickerModal from './SkillPickerModal'
import AccessibleDialog from './AccessibleDialog'
import ActivityReflection from './ActivityReflection'
import VoiceInputButton from './VoiceInputButton'
import GoalSetField from './GoalSetField'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabaseClient'
import { saveActivity } from '../lib/activitySkillLinks'
import { linkSkillToExperiences } from '../lib/currentRole'
import { experienceTrail, relatedSkillsFromStatement } from '../lib/xapiStatement'
import { findOrCreatePersonalSkill } from '../lib/skillLibrary'
import { XAPI_VERBS } from '../lib/xapiVerbs'
import { distanceUnitFromPace, goalLogFeedback, localDateString } from '../lib/skillGoalProgress'
import { pickExample, useExampleSeed } from '../lib/placeholderExamples'
import {
  buildCardStatement,
  cardFromRow,
  cardFromTemplate,
  cardsFromDraft,
  currentExperiences,
  derivedGoalsForCard,
  draftActivitiesFromText,
  goalTakesSets,
  REFLECTION_PROMPTS,
  repeatTemplates,
  withFocusSkill,
} from '../lib/quickActivityLog'

const INPUT_CLASS =
  'w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink text-sm focus:outline-none focus:ring-2 focus:ring-moss'
const RECENT_ROWS = 60

// "What did you do?" on the dashboard. A sentence becomes draft activities the
// learner checks and edits before anything is saved; things they log often can
// be repeated with one tap. Goal values ride along on the activity, so goals
// update the same way as logging from a goal's own tracker. repeatRequest
// ({ row, nonce }) adds a card copying an activity from elsewhere on the page,
// to check and save like any other. focusSkill ({ id, name }): logging from
// that skill's page, so every activity includes it and the repeat shortcuts
// are the ones done on it. The activities to check open in a pop-up, unless
// inDialog: this box is itself already in one (the skill page's quick log).
// initialText starts the box already written in, e.g. from a suggested activity.
export default function QuickActivityLog({ user, goalItems, onLogged, onCapture, onOpenFullForm, repeatRequest = null, focusSkill = null, inDialog = false, initialText = '' }) {
  const { t, language } = useLanguage()
  const exampleSeed = useExampleSeed()
  const sectionRef = useRef(null)
  const [skills, setSkills] = useState([])
  const [experiences, setExperiences] = useState([])
  const [recentRows, setRecentRows] = useState([])
  const [listening, setListening] = useState(false)
  const [actorName, setActorName] = useState('')
  const [text, setText] = useState(initialText)
  const [reading, setReading] = useState(false)
  const [question, setQuestion] = useState(null)
  const [cards, setCards] = useState([])
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState(null)

  const goals = useMemo(() => goalItems.map((item) => item.goal), [goalItems])
  const templates = useMemo(() => {
    const rows = focusSkill
      ? recentRows.filter((row) => relatedSkillsFromStatement(row.statement).some((s) => s.id === focusSkill.id))
      : recentRows
    return repeatTemplates(rows, skills, goals)
  }, [recentRows, skills, goals, focusSkill])

  async function loadSkills() {
    const { data } = await supabase.from('skills').select('id, name').eq('user_id', user.id).order('name')
    setSkills(data ?? [])
  }

  // Current roles and projects an activity can be part of; read from the whole
  // Experience list so a project's parent job is available for its trail.
  async function loadExperiences() {
    const { data } = await supabase
      .from('experience')
      .select('id, title, organization, type, start_date, end_date, parent_experience_id')
      .eq('user_id', user.id)
    setExperiences(currentExperiences(data ?? []))
  }

  async function loadRecent() {
    const { data } = await supabase
      .from('xapi_statements')
      .select('id, statement, resource_id')
      .eq('user_id', user.id)
      // A package's own statements are listed on its resource; each session
      // shows here as one activity instead (0316).
      .is('skill_resource_id', null)
      .order('created_at', { ascending: false })
      .limit(RECENT_ROWS)
    setRecentRows(data ?? [])
  }

  // "Log again" from the activity list. Waits for the learner's skills, since
  // the card only keeps skills they still have.
  const handledRepeat = useRef(null)
  useEffect(() => {
    if (!repeatRequest || handledRepeat.current === repeatRequest.nonce || skills.length === 0) return
    handledRepeat.current = repeatRequest.nonce
    const card = cardFromRow(repeatRequest.row, skills, goals)
    if (!card) return
    setResult(null)
    setCards((current) => [...current, card])
    sectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    sectionRef.current?.focus({ preventScroll: true })
  }, [repeatRequest, skills, goals])

  useEffect(() => {
    loadSkills()
    loadExperiences()
    loadRecent()
    supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .single()
      .then(({ data }) => setActorName(data?.full_name ?? ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads once per learner; the loaders are recreated every render
  }, [user.id])

  async function handleRead(e) {
    e.preventDefault()
    const sentence = text.trim()
    if (!sentence) return
    setFormError(null)
    setQuestion(null)
    setResult(null)
    setReading(true)
    try {
      const draft = await draftActivitiesFromText({ text: sentence, skills, goals, experiences, language })
      if (draft.outcome === 'clarify') {
        setQuestion(draft.message)
      } else {
        setCards((current) => [...current, ...withFocusSkill(cardsFromDraft(draft, skills, goals, experiences), focusSkill)])
        setText('')
      }
    } catch (err) {
      setFormError(err.message)
    } finally {
      setReading(false)
    }
  }

  function addTemplate(template) {
    setResult(null)
    setCards((current) => [...current, cardFromTemplate(template.card)])
  }

  function updateCard(key, changes) {
    setCards((current) => current.map((card) => (card.key === key ? { ...card, ...changes } : card)))
    setErrors((current) => ({ ...current, [key]: null }))
  }

  function removeCard(key) {
    setCards((current) => current.filter((card) => card.key !== key))
  }

  async function handleSave() {
    const actor = { name: actorName, email: user.email }
    const built = cards.map((card) => ({ card, ...buildCardStatement(card, goals, actor, experiences) }))
    const problems = Object.fromEntries(
      built
        .filter((b) => b.error)
        .map((b) => [b.card.key, b.goal ? `${b.goal.title}: ${t(b.error)}` : t(b.error)]),
    )
    if (Object.keys(problems).length > 0) {
      setErrors(problems)
      return
    }

    setSaving(true)
    setFormError(null)
    const touchedGoalIds = new Set(
      cards.flatMap((card) => [
        ...card.goalValues.map((entry) => entry.goalId),
        ...derivedGoalsForCard(card, goals).map((goal) => goal.id),
      ]),
    )
    const before = new Map(goalItems.map((item) => [item.goal.id, item.progress]))
    const savedRows = []
    try {
      for (const { card, statements, skillIds, experienceId } of built) {
        // Several sets of one thing are saved as one activity each.
        for (const statement of statements) {
          const row = await saveActivity({ userId: user.id, statement, evidence: null, skillIds, experienceId })
          savedRows.push({ id: row.id, statement: row.statement })
        }
        // Same as logging from the full form: an activity done as part of a
        // role or project also links its skills to that role or project.
        if (experienceId) {
          for (const skillId of skillIds) await linkSkillToExperiences(user.id, skillId, [experienceId])
        }
        removeCard(card.key)
      }
    } catch (err) {
      setFormError(err.message)
    }
    const saved = savedRows.length
    const refreshed = (await onLogged()) ?? []
    await loadRecent()
    const celebrations = refreshed
      .filter((item) => touchedGoalIds.has(item.goal.id) && before.has(item.goal.id))
      .map((item) => {
        const key = goalLogFeedback(item.goal, before.get(item.goal.id), item.progress)
        if (key === 'skillGoals.dashboard.reachedNow') return t('quickLog.reachedOn', { goal: item.goal.title })
        if (key === 'skillGoals.dashboard.newBest') return t('quickLog.newBestOn', { goal: item.goal.title })
        return null
      })
      .filter(Boolean)
    if (saved > 0) {
      const prompt = REFLECTION_PROMPTS[Math.floor(Math.random() * REFLECTION_PROMPTS.length)]
      setResult({ saved, celebrations, rows: savedRows, prompt })
    }
    setSaving(false)
  }

  const reviewInPopup = cards.length > 0 && !inDialog
  const review = (
    <ReviewCards
      cards={cards}
      skills={skills}
      goals={goals}
      experiences={experiences}
      errors={errors}
      saving={saving}
      onUpdate={updateCard}
      onRemove={removeCard}
      onSkillCreated={(skill) => setSkills((current) => [...current, skill].sort((a, b) => a.name.localeCompare(b.name)))}
      onSave={handleSave}
      onDiscard={() => setCards([])}
    />
  )

  return (
    <section ref={sectionRef} tabIndex={-1} aria-labelledby="quick-log-heading" className="focus:outline-none">
      <h2 id="quick-log-heading" className="font-display text-xl text-ink mb-1">{t('quickLog.title')}</h2>
      <p className="text-sm text-secondary mb-4">{t('quickLog.subtitle')}</p>

      <form onSubmit={handleRead} className="space-y-2">
        <label htmlFor="quick-log-text" className="sr-only">{t('quickLog.title')}</label>
        <textarea
          id="quick-log-text"
          rows={2}
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              e.currentTarget.form.requestSubmit()
            }
          }}
          placeholder={pickExample(t('quickLog.placeholder'), exampleSeed)}
          className={INPUT_CLASS}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={reading || !text.trim()}
            className="rounded-md bg-moss text-paper text-sm font-medium px-4 py-2 hover:opacity-90 disabled:opacity-60"
          >
            {reading ? t('quickLog.reading') : t('quickLog.readButton')}
          </button>
          <VoiceInputButton
            text={text}
            onText={setText}
            onError={(message) => {
              setFormError(message)
              if (!message) setResult(null)
            }}
            onListeningChange={setListening}
            disabled={reading}
          />
          {onOpenFullForm && (
            <button type="button" onClick={onOpenFullForm} className="text-sm text-secondary hover:text-ink underline">
              {t('quickLog.fullForm')}
            </button>
          )}
        </div>
        {listening && (
          <p role="status" className="text-xs text-secondary">{t('quickLog.voice.listening')}</p>
        )}
      </form>

      {onCapture && !cards.length && !reading && !listening && (
        <CaptureFiles onSelect={files => onCapture(text, files)} />
      )}

      {question && (
        <p role="status" className="mt-3 rounded-md border border-hairline bg-card px-3 py-2 text-sm text-ink">
          {question} <span className="text-secondary">{t('quickLog.answerHint')}</span>
        </p>
      )}
      {formError && !reviewInPopup && <p role="alert" className="text-sm text-red-700 mt-3">{formError}</p>}

      {templates.length > 0 && (
        <div className="mt-4">
          <p className="font-mono text-[11px] uppercase tracking-wide text-secondary mb-2">{t('quickLog.repeatHeading')}</p>
          <ul className="flex flex-wrap gap-2">
            {templates.map((template) => (
              <li key={template.label}>
                <button
                  type="button"
                  onClick={() => addTemplate(template)}
                  className="rounded-full border border-hairline bg-card px-3 py-1.5 text-xs text-ink hover:border-moss text-left"
                >
                  + {template.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {cards.length > 0 && inDialog && <div className="mt-4">{review}</div>}
      {reviewInPopup && (
        // The activities to check open in a pop-up; closing it is the same as
        // Discard, so it doesn't close on a stray click outside.
        <AccessibleDialog
          labelledBy="quick-log-review-title"
          onClose={() => { if (!saving) setCards([]) }}
          closeOnBackdrop={false}
          panelClassName="w-full max-w-lg bg-paper border border-hairline rounded-lg p-6 max-h-[90vh] overflow-y-auto overscroll-contain"
        >
          <h2 id="quick-log-review-title" className="font-display text-2xl text-ink mb-4">{t('quickLog.title')}</h2>
          {review}
          {formError && <p role="alert" className="text-sm text-red-700 mt-3">{formError}</p>}
        </AccessibleDialog>
      )}

      {result && (
        <div className="mt-3">
          <div role="status" className="text-sm text-moss">
            <p>{t('quickLog.saved', { count: result.saved })}</p>
            {result.celebrations.map((line) => <p key={line} className="font-medium">{line}</p>)}
          </div>
          <ActivityReflection key={result.rows.map((row) => row.id).join(',')} rows={result.rows} promptKey={result.prompt} />
        </div>
      )}
    </section>
  )
}

function ReviewCards({ cards, skills, goals, experiences, errors, saving, onUpdate, onRemove, onSkillCreated, onSave, onDiscard }) {
  const { t } = useLanguage()
  return (
        <div className="space-y-3">
          <p className="text-sm text-secondary">{t('quickLog.checkHint')}</p>
          {cards.map((card) => (
            <DraftCard
              key={card.key}
              card={card}
              skills={skills}
              goals={goals}
              experiences={experiences}
              error={errors[card.key]}
              onChange={(changes) => onUpdate(card.key, changes)}
              onRemove={() => onRemove(card.key)}
              onSkillCreated={onSkillCreated}
            />
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="rounded-md bg-moss text-paper text-sm font-medium px-4 py-2 hover:opacity-90 disabled:opacity-60"
            >
              {saving ? t('quickLog.saving') : t('quickLog.saveButton', { count: cards.length })}
            </button>
            <button type="button" onClick={onDiscard} disabled={saving} className="text-sm text-secondary hover:text-ink">
              {t('quickLog.discard')}
            </button>
          </div>
        </div>
  )
}

function DraftCard({ card, skills, goals, experiences, error, onChange, onRemove, onSkillCreated }) {
  const { t } = useLanguage()
  const { user } = useAuth()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [addingSkill, setAddingSkill] = useState(false)
  const [skillError, setSkillError] = useState(null)
  const id = (field) => `${card.key}-${field}`
  const derived = derivedGoalsForCard(card, goals)

  async function addSuggestedSkill() {
    setSkillError(null)
    setAddingSkill(true)
    try {
      const { skill, created } = await findOrCreatePersonalSkill(user.id, card.newSkill)
      if (created) onSkillCreated(skill)
      onChange({ skills: [...card.skills, skill], newSkill: null })
    } catch (err) {
      setSkillError(err.message)
    } finally {
      setAddingSkill(false)
    }
  }

  function setGoalField(goalId, field, value) {
    onChange({
      goalValues: card.goalValues.map((entry) => (entry.goalId === goalId ? { ...entry, [field]: value } : entry)),
    })
  }

  return (
    <article aria-labelledby={id('heading')} className="rounded-lg border border-hairline bg-card p-4">
      <div className="flex items-start justify-between gap-2 mb-3">
        <h3 id={id('heading')} className="text-sm font-medium text-ink break-words min-w-0">{card.title || t('quickLog.untitled')}</h3>
        <button type="button" onClick={onRemove} className="text-xs text-secondary hover:text-ink shrink-0">
          {t('quickLog.remove')}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="sm:col-span-2">
          <label htmlFor={id('title')} className="block text-xs text-secondary mb-1">{t('quickLog.titleLabel')}</label>
          <input id={id('title')} value={card.title} maxLength={200} onChange={(e) => onChange({ title: e.target.value })} className={INPUT_CLASS} />
        </div>
        <div>
          <label htmlFor={id('date')} className="block text-xs text-secondary mb-1">{t('quickLog.dateLabel')}</label>
          <input id={id('date')} type="date" max={localDateString()} value={card.date} onChange={(e) => onChange({ date: e.target.value })} className={INPUT_CLASS} />
        </div>
        <div>
          <label htmlFor={id('minutes')} className="block text-xs text-secondary mb-1">{t('quickLog.minutesLabel')}</label>
          <input
            id={id('minutes')}
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={card.durationMinutes}
            onChange={(e) => onChange({ durationMinutes: e.target.value })}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label htmlFor={id('verb')} className="block text-xs text-secondary mb-1">{t('quickLog.verbLabel')}</label>
          <select id={id('verb')} value={card.verb} onChange={(e) => onChange({ verb: e.target.value })} className={INPUT_CLASS}>
            {XAPI_VERBS.map((verb) => (
              <option key={verb.value} value={verb.value}>{verb.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-3">
        <p className="text-xs text-secondary mb-1">{t('quickLog.skillsLabel')}</p>
        <ul className="flex flex-wrap items-center gap-1.5">
          {card.skills.map((skill) => (
            <li key={skill.id} className="inline-flex items-center gap-1 rounded-full border border-hairline bg-paper pl-2.5 pr-1 py-1 text-xs text-ink">
              {skill.name}
              <button
                type="button"
                onClick={() => onChange({ skills: card.skills.filter((other) => other.id !== skill.id) })}
                aria-label={t('quickLog.removeSkill', { name: skill.name })}
                className="rounded-full p-0.5 text-secondary hover:text-ink"
              >
                ×
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => setPickerOpen(true)} className="text-xs text-moss font-medium hover:underline px-1">
              {card.skills.length ? t('quickLog.changeSkills') : t('quickLog.chooseSkill')}
            </button>
          </li>
        </ul>
        {card.newSkill && card.skills.length === 0 && (
          <p className="text-xs text-secondary mt-2">
            {t('quickLog.newSkillPrompt', { name: card.newSkill })}{' '}
            <button type="button" onClick={addSuggestedSkill} disabled={addingSkill} className="text-moss font-medium hover:underline disabled:opacity-60">
              {t('quickLog.addSkill', { name: card.newSkill })}
            </button>
          </p>
        )}
        {skillError && <p role="alert" className="text-xs text-red-700 mt-1">{skillError}</p>}
      </div>

      {card.goalValues.length > 0 && (
        <div className="mt-3 space-y-2">
          {card.goalValues.map((entry) => {
            const goal = goals.find((other) => other.id === entry.goalId)
            if (!goal) return null
            return (
              <fieldset key={entry.goalId} className="rounded-md border border-hairline bg-paper p-2">
                <legend className="px-1 text-xs text-secondary">{t('quickLog.countsTowards', { goal: goal.title })}</legend>
                {/* Sets go one per line; other values (a distance and a time,
                    say) sit side by side. */}
                <div className={goalTakesSets(goal) ? 'flex flex-col gap-2' : 'flex flex-wrap items-end gap-2'}>
                  <GoalValueFields
                    goal={goal}
                    entry={entry}
                    idPrefix={id(`goal-${goal.id}`)}
                    onField={(field, value) => setGoalField(goal.id, field, value)}
                    valueLabel={entry.extraSets?.length ? t('quickLog.setLabel', { number: 1 }) : undefined}
                  />
                  {/* Each further set is saved as its own activity. */}
                  {(entry.extraSets ?? []).map((set, index) => (
                    <GoalSetField
                      key={index}
                      id={id(`goal-${goal.id}-set-${index + 2}`)}
                      goal={goal}
                      number={index + 2}
                      value={set}
                      onChange={(value) => setGoalField(goal.id, 'extraSets', entry.extraSets.map((other, i) => (i === index ? value : other)))}
                      onRemove={() => setGoalField(goal.id, 'extraSets', entry.extraSets.filter((_, i) => i !== index))}
                    />
                  ))}
                  <div className="flex flex-wrap items-center gap-x-4">
                    {goalTakesSets(goal) && (
                      <button
                        type="button"
                        onClick={() => setGoalField(goal.id, 'extraSets', [...(entry.extraSets ?? []), ''])}
                        className="text-xs font-medium text-moss hover:underline py-2"
                      >
                        {t('quickLog.addSet')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onChange({ goalValues: card.goalValues.filter((other) => other.goalId !== goal.id) })}
                      className="text-xs text-secondary hover:text-ink py-2"
                    >
                      {t('quickLog.notForGoal')}
                    </button>
                  </div>
                </div>
              </fieldset>
            )
          })}
        </div>
      )}
      {derived.length > 0 && (
        <p className="mt-2 text-xs text-secondary">
          {t('quickLog.alsoCounts', { goals: derived.map((goal) => goal.title).join(', ') })}
        </p>
      )}

      {experiences.length > 0 && (
        <div className="mt-3">
          <label htmlFor={id('experience')} className="block text-xs text-secondary mb-1">{t('quickLog.partOfLabel')}</label>
          <select
            id={id('experience')}
            value={card.experienceId ?? ''}
            onChange={(e) => onChange({ experienceId: e.target.value || null })}
            className={INPUT_CLASS}
          >
            <option value="">{t('quickLog.partOfNone')}</option>
            {experiences.map((experience) => (
              <option key={experience.id} value={experience.id}>{experienceTrail(experience)}</option>
            ))}
          </select>
        </div>
      )}

      <div className="mt-3">
        <label htmlFor={id('note')} className="block text-xs text-secondary mb-1">{t('quickLog.noteLabel')}</label>
        <textarea id={id('note')} rows={1} maxLength={2000} value={card.note} onChange={(e) => onChange({ note: e.target.value })} className={INPUT_CLASS} />
      </div>

      {error && <p role="alert" className="text-sm text-red-700 mt-2">{error}</p>}

      {pickerOpen && (
        <SkillPickerModal
          activityTitle={card.title}
          activityDescription={card.note}
          skills={skills}
          onConfirm={(chosen) => {
            const merged = [...card.skills]
            for (const skill of chosen) {
              if (!merged.some((other) => other.id === skill.id)) merged.push({ id: skill.id, name: skill.name })
              if (!skills.some((other) => other.id === skill.id)) onSkillCreated({ id: skill.id, name: skill.name })
            }
            onChange({ skills: merged, newSkill: merged.length ? null : card.newSkill })
            setPickerOpen(false)
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </article>
  )
}

function GoalValueFields({ goal, entry, idPrefix, onField, valueLabel }) {
  const { t } = useLanguage()
  const kind = goal.measure_kind
  const field = (name, label, props = {}) => (
    <div className="min-w-[7rem] flex-1">
      <label htmlFor={`${idPrefix}-${name}`} className="block text-xs text-secondary mb-1">{label}</label>
      <input
        id={`${idPrefix}-${name}`}
        value={entry[name]}
        onChange={(e) => onField(name, e.target.value)}
        className={INPUT_CLASS}
        {...props}
      />
    </div>
  )
  if (kind === 'count' || kind === 'number') {
    return field('value', valueLabel ?? goal.unit, { type: 'number', inputMode: kind === 'count' ? 'numeric' : 'decimal', min: '0', step: kind === 'count' ? '1' : 'any' })
  }
  if (kind === 'duration') return field('time', t('skillGoals.timeLabel'), { inputMode: 'numeric', placeholder: '25:30' })
  if (kind === 'pace') {
    return (
      <>
        {field('distance', t('skillGoals.distanceLabel', { unit: distanceUnitFromPace(goal.unit) }), { type: 'number', inputMode: 'decimal', min: '0', step: 'any' })}
        {field('time', t('skillGoals.timeLabel'), { inputMode: 'numeric', placeholder: '25:30' })}
      </>
    )
  }
  return null
}
