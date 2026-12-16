import { useOffline, offlineMessage, savedMessage } from '../mobile/connectivity'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { uploadEvidenceFiles } from '../lib/skillEvidence'
import { computeNextSelfAssessmentDate, todayDateString } from '../lib/checkin'
import GrowthRing from './GrowthRing'
import EvidenceFields from './EvidenceFields'
import { LEVELS, LEVEL_LABELS, LEVEL_DESCRIPTIONS, KNOWLEDGE_LEVEL_LABELS } from '../lib/levels'
import { ensureKnowledgeLevelGuide } from '../lib/knowledgeLevelGuide'
import { ensurePracticalLevelGuide } from '../lib/practicalLevelGuide'
import { useLanguage } from '../context/LanguageContext'

// currentLevel is the panel's already-displayed level (falls back through
// self-assessment history the same way the panel does -- see
// displayedKnowledgeLevel/displayedPracticalLevel in SkillDetail) so the
// picker's default selection and "current" badge match what the learner
// actually sees before opening this, not the raw skill.level/
// knowledge_level which stays null until a baseline is formally evaluated.
export default function SelfAssessSection({
  skill,
  user,
  axis = 'practical',
  currentLevel = null,
  onAssessed,
  onGuideGenerated,
  submitLabel = null,
  secondaryAction = null,
}) {
  const { t } = useLanguage()
  const resolvedSubmitLabel = submitLabel ?? t('modals.selfAssess.saveSelfAssessment')
  const isKnowledge = axis === 'knowledge'
  const labels = isKnowledge ? KNOWLEDGE_LEVEL_LABELS : LEVEL_LABELS
  // Once a knowledge level has been confirmed via the quiz, a later
  // self-assessment can only claim that level or higher -- selecting lower
  // would silently contradict a result the learner already demonstrated.
  // No such floor exists for practical (nothing plays an equivalent
  // "verified, can't walk back" role there).
  const confirmedFloor = isKnowledge ? skill.knowledge_level : null
  // Nothing is chosen until the learner picks a level: a pre-selected
  // lowest level was saved as a real self-assessment whenever someone
  // pressed Save without choosing. An existing self-assessment still opens
  // on its own level.
  const [level, setLevel] = useState(currentLevel == null ? null : Math.max(currentLevel, confirmedFloor ?? 1))
  const [comments, setComments] = useState('')
  const [showEvidence, setShowEvidence] = useState(false)
  const [evidenceUrl, setEvidenceUrl] = useState('')
  const [evidenceFiles, setEvidenceFiles] = useState([])
  const offline = useOffline()
  const [partial, setPartial] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [guideStatements, setGuideStatements] = useState([])
  const [guideLoading, setGuideLoading] = useState(true)
  // The check-in cadence is a practical-review schedule (see handleSubmit),
  // so these only ever apply/render for the practical axis. Defaults to the
  // already-recurring schedule advanced forward from today, same as the old
  // silent auto-advance did -- just visible and editable now instead of
  // happening invisibly.
  const [nextCheckinDate, setNextCheckinDate] = useState(() => {
    if (isKnowledge) return ''
    if (skill.checkin_frequency_value && skill.checkin_frequency_unit) {
      return computeNextSelfAssessmentDate(null, skill.checkin_frequency_value, skill.checkin_frequency_unit)
    }
    return skill.next_checkin_date ?? ''
  })
  const [recurring, setRecurring] = useState(!isKnowledge && Boolean(skill.checkin_frequency_unit))
  const [frequencyValue, setFrequencyValue] = useState(skill.checkin_frequency_value ?? 1)
  const [frequencyUnit, setFrequencyUnit] = useState(skill.checkin_frequency_unit ?? 'months')
  // Starts open only if a schedule already exists to show/edit -- otherwise
  // this is an opt-in, same as the evidence checkbox above, rather than
  // showing the date picker (which can misbehave on narrow mobile widths)
  // unasked-for on every fresh self-assessment.
  const [scheduleNextReview, setScheduleNextReview] = useState(
    !isKnowledge && Boolean(skill.next_checkin_date || skill.checkin_frequency_unit)
  )

  useEffect(() => {
    let cancelled = false
    setGuideLoading(true)
    const ensureGuide = isKnowledge ? ensureKnowledgeLevelGuide : ensurePracticalLevelGuide
    ensureGuide(skill)
      .then((statements) => {
        if (!cancelled) setGuideStatements(statements)
        // Cache the result on the in-memory skill too, so reopening this
        // modal in the same session doesn't hit the DB/AI call again.
        if (statements.length === 5) onGuideGenerated?.(statements)
      })
      .catch(() => {
        // Guidance is a nice-to-have, not required to self-assess -- fail
        // quietly and just fall back to the plain level picker (practical
        // still has LEVEL_DESCRIPTIONS as a static fallback, see render).
        if (!cancelled) setGuideStatements([])
      })
      .finally(() => {
        if (!cancelled) setGuideLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads its inputs once when opened, by design
  }, [isKnowledge, skill.id])

  async function handleSubmit(e) {
    e.preventDefault()
    if (offline || saving || partial) return
    setError(null)
    if (level == null) return
    if (!isKnowledge && scheduleNextReview && nextCheckinDate && nextCheckinDate < todayDateString()) {
      setError(t('modals.selfAssess.dateCantBeInPast'))
      return
    }
    let recorded = false
    setSaving(true)
    try {
      const { data: assessment, error: assessmentError } = await supabase
        .from('skill_assessments')
        .insert({
          skill_id: skill.id,
          user_id: user.id,
          level,
          axis,
          comments: comments.trim() || null,
          evidence_url: showEvidence ? evidenceUrl.trim() || null : null,
        })
        .select()
        .single()
      if (assessmentError) throw assessmentError
      recorded = true

      if (showEvidence && evidenceFiles.length > 0) {
        const paths = await uploadEvidenceFiles(user.id, skill.id, assessment.id, evidenceFiles)
        const { error: updateError } = await supabase
          .from('skill_assessments')
          .update({ evidence_paths: paths })
          .eq('id', assessment.id)
        if (updateError) throw updateError
      }

      // A self-assessment is recorded as history but doesn't move the
      // skill's official current level -- only an explicit "Assess
      // baseline" / "Evaluate Baseline" (practical) or the Confirming
      // Baseline quiz / "Confirm knowledge level" (knowledge) action does
      // that. The check-in cadence is a practical-review schedule, so only
      // a practical self-assessment touches it -- explicitly, from whatever
      // the learner set in the schedule fields below, rather than the old
      // silent auto-advance.
      if (!isKnowledge) {
        const { error: skillError } = await supabase
          .from('skills')
          .update({
            next_checkin_date: scheduleNextReview ? nextCheckinDate || null : null,
            checkin_frequency_value:
              scheduleNextReview && recurring ? Math.max(1, Math.floor(Number(frequencyValue)) || 1) : null,
            checkin_frequency_unit: scheduleNextReview && recurring ? frequencyUnit : null,
          })
          .eq('id', skill.id)
        if (skillError) throw skillError
      }

      // Establishing a baseline's knowledge axis is a self-contained round
      // trip: self-assessing it immediately sends the skill to Confirming
      // Baseline to check it against a calibrated quiz, entirely separate
      // from the practical axis and its own AI-synthesis flow.
      if (isKnowledge && skill.lifecycle_stage === 'identified') {
        const { error: stageError } = await supabase
          .from('skills')
          .update({ lifecycle_stage: 'confirming_baseline' })
          .eq('id', skill.id)
        if (stageError) throw stageError
      }

      onAssessed()
    } catch (err) {
      if (recorded && import.meta.env.MODE === 'mobile') {
        setPartial(true)
        setError(savedMessage)
      } else setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <span className="block text-sm text-secondary mb-2">
          {isKnowledge ? t('modals.selfAssess.whatYouAlreadyKnow') : t('modals.selfAssess.levelNow')}
        </span>
        <div className="space-y-2">
          {LEVELS.map((l) => {
            const locked = confirmedFloor != null && l < confirmedFloor
            // The badge belongs on the confirmed level's own row -- not on
            // the locked rows below it, which was easy to misread as "a
            // higher level is confirmed" attached to the wrong level.
            const isConfirmedRow = confirmedFloor != null && l === confirmedFloor
            const badges = [
              isConfirmedRow && t('modals.selfAssess.confirmed'),
              currentLevel === l && t('modals.selfAssess.currentSelfAssess'),
            ].filter(Boolean)
            return (
            <div
              key={l}
              className={`rounded-md border overflow-hidden ${
                level === l ? 'border-moss' : isConfirmedRow ? 'border-moss/50' : 'border-hairline'
              } ${locked ? 'opacity-40' : ''}`}
            >
              <button
                type="button"
                aria-pressed={level === l}
                onClick={() => !locked && setLevel(l)}
                disabled={locked}
                title={locked ? t('modals.selfAssess.lockedTooltip', { level: labels[confirmedFloor] }) : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2 text-left transition-colors ${
                  locked
                    ? 'cursor-not-allowed'
                    : level === l
                      ? 'bg-moss/10'
                      : isConfirmedRow
                        ? 'bg-moss/5 hover:bg-paper'
                        : 'hover:bg-paper'
                }`}
              >
                <GrowthRing level={l} size={28} labels={labels} color={isKnowledge ? 'var(--color-slate)' : undefined} />
                <span className="text-sm text-ink font-medium">{labels[l]}</span>
                {badges.length > 0 && (
                  <span className="font-mono text-[10px] uppercase tracking-wide text-secondary/70 ml-auto">
                    {badges.join(' · ')}
                  </span>
                )}
              </button>
              {level === l && (
                <div className="px-3 pt-2 pb-4">
                  {(() => {
                    // The practical axis has a static generic fallback
                    // (LEVEL_DESCRIPTIONS) while knowledge doesn't -- but
                    // showing it immediately meant practical never displayed
                    // a loading state at all, just silently swapped the
                    // generic text for the AI-generated one once it arrived.
                    // Loading now always wins first, on both axes, so the
                    // fallback only ever appears once the guide call has
                    // genuinely finished (and failed to produce anything).
                    if (guideLoading) {
                      return <p className="text-xs text-secondary leading-relaxed">{t('modals.selfAssess.loadingGuidance')}</p>
                    }
                    const levelDescription = guideStatements[l - 1] ?? (!isKnowledge ? LEVEL_DESCRIPTIONS[l] : undefined)
                    return (
                      levelDescription && (
                        <p className="text-xs text-secondary leading-relaxed">{levelDescription}</p>
                      )
                    )
                  })()}
                </div>
              )}
            </div>
            )
          })}
        </div>
      </div>

      <div>
        {isKnowledge && (
          <span className="block text-sm text-secondary mb-2">{t('modals.selfAssess.whatsShapedUnderstanding')}</span>
        )}
        <textarea
          rows={3}
          value={comments}
          onChange={(e) => setComments(e.target.value)}
          placeholder={
            isKnowledge
              ? t('modals.selfAssess.knowledgeCommentsPlaceholder')
              : t('modals.selfAssess.practicalCommentsPlaceholder')
          }
          className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink text-sm focus:outline-none focus:ring-2 focus:ring-moss"
        />
      </div>

      {!isKnowledge && (
        <div>
          <label className="flex items-center gap-2 text-sm text-secondary">
            <input
              type="checkbox"
              checked={showEvidence}
              onChange={(e) => setShowEvidence(e.target.checked)}
              className="rounded border-hairline"
            />
            {t('modals.selfAssess.provideEvidence')}
          </label>
          {showEvidence && (
            <EvidenceFields
              evidenceUrl={evidenceUrl}
              onEvidenceUrlChange={setEvidenceUrl}
              files={evidenceFiles}
              onFilesChange={setEvidenceFiles}
            />
          )}
        </div>
      )}

      {!isKnowledge && (
        <div className="border-t border-hairline pt-3">
          <label className="flex items-center gap-2 text-sm text-secondary">
            <input
              type="checkbox"
              checked={scheduleNextReview}
              onChange={(e) => setScheduleNextReview(e.target.checked)}
              className="rounded border-hairline"
            />
            {t('modals.selfAssess.scheduleNextSelfReview')}
          </label>
          {scheduleNextReview && (
            <div className="mt-2 space-y-2">
              <div className="w-full min-w-0 max-w-full overflow-x-auto">
                <input
                  type="date"
                  value={nextCheckinDate}
                  min={todayDateString()}
                  onChange={(e) => setNextCheckinDate(e.target.value)}
                  className="w-full min-w-0 rounded-md border border-hairline bg-paper px-3 py-2 text-ink text-sm focus:outline-none focus:ring-2 focus:ring-moss"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-secondary">
                <input
                  type="checkbox"
                  checked={recurring}
                  onChange={(e) => setRecurring(e.target.checked)}
                  className="rounded border-hairline"
                />
                {t('modals.selfAssess.setUpRegularSelfAssessments')}
              </label>
              {recurring && (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-secondary">{t('modals.selfAssess.every')}</span>
                  <input
                    type="number"
                    min={1}
                    value={frequencyValue}
                    onChange={(e) => setFrequencyValue(e.target.value)}
                    onBlur={(e) => setFrequencyValue(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
                    className="w-16 min-w-0 rounded-md border border-hairline bg-paper px-2 py-1.5 text-ink text-sm focus:outline-none focus:ring-2 focus:ring-moss"
                  />
                  <select
                    value={frequencyUnit}
                    onChange={(e) => setFrequencyUnit(e.target.value)}
                    className="rounded-md border border-hairline bg-paper px-2 py-1.5 text-ink text-sm focus:outline-none focus:ring-2 focus:ring-moss"
                  >
                    <option value="weeks">{t('modals.selfAssess.weeks')}</option>
                    <option value="months">{t('modals.selfAssess.months')}</option>
                    <option value="years">{t('modals.selfAssess.years')}</option>
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {offline && <p role="status" className="text-sm text-secondary">{offlineMessage}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {level == null && (
        <p id="self-assess-choose-level" className="text-xs text-secondary">{t('modals.selfAssess.chooseLevelFirst')}</p>
      )}

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={saving || offline || partial || level == null}
          aria-describedby={level == null ? 'self-assess-choose-level' : undefined}
          className="flex-1 rounded-md bg-moss text-paper py-2 px-4 text-sm font-medium hover:opacity-90 disabled:opacity-60"
        >
          {saving ? t('modals.selfAssess.saving') : resolvedSubmitLabel}
        </button>
        {secondaryAction && (
          <button
            type="button"
            onClick={secondaryAction.onClick}
            disabled={saving}
            className="rounded-md border border-hairline text-ink py-2 px-4 text-sm font-medium hover:bg-paper disabled:opacity-60"
          >
            {secondaryAction.label}
          </button>
        )}
      </div>
    </form>
  )
}
