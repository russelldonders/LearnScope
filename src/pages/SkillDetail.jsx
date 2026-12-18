import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom'
import { handleTabListKeyDown } from '../lib/tabsKeyboard'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { isSelfAssessmentDue } from '../lib/checkin'
import AppHeader from '../components/AppHeader'
import SkillHeaderCard, { CalendarIcon, FlagIcon, TargetIcon } from '../components/SkillHeaderCard'
import SkillHeaderCarousel from '../components/SkillHeaderCarousel'
import NextStepSuggestions from '../components/NextStepSuggestions'
import SkillGoalModal from '../components/SkillGoalModal'
import BackLink from '../components/BackLink'
import GrowthRing from '../components/GrowthRing'
import { listSkillGoals } from '../lib/skillGoals'
import { enrolInCatalogueCourse, enrolInCourseCohort, listCourseCohorts, removePlannedCourse } from '../lib/courseCatalogue'
import { KNOWLEDGE_LEVEL_LABELS, LEVEL_LABELS } from '../lib/levels'
import { SKILL_LIFECYCLE_LABELS } from '../lib/skillLifecycle'
import { isDiagnosticStatement, isPeerRatingStatement, packageSessionFromStatement } from '../lib/xapiStatement'
import { saveActivity } from '../lib/activitySkillLinks'
import AccessibleDialog from '../components/AccessibleDialog'
import { addTagToSkill, removeSkillTagLink } from '../lib/skillTags'
import { isDuplicateSkillNameError, duplicateSkillMessage } from '../lib/skillDuplicates'
import LifecycleStageIcon from '../components/LifecycleStageIcon'
import { computeUpNextItems } from '../lib/skillNextAction'
import { computeTrustStatus, isPersonValidated, TRUST_STATUS_COLORS } from '../lib/skillProficiencyModel'
import { computeVisibleTarget } from '../lib/skillTargetPrecedence'
import { HistorySection } from './SkillHistorySection'
import { useSkillDetailData, useSkillRelatedData } from './useSkillDetailData'
import SkillKnowledgeTab from './SkillKnowledgeTab'
import SkillApplicationTab from './SkillApplicationTab'
import SkillNetworkTab from './SkillNetworkTab'
import SkillDetailDialogs from './SkillDetailDialogs'
import SkillMeaning from '../components/SkillMeaning'
import { timelineRows } from '../lib/activityTimeline'

// The header's actions sit one step below the recommended next step (the
// page's one filled button): outlined, and each with its name written out
// rather than an icon alone.
const HEADER_ACTION_CLASS = 'inline-flex items-center gap-1.5 rounded-md border border-hairline bg-card text-ink px-2.5 py-1.5 text-xs font-medium hover:bg-paper disabled:opacity-40 disabled:cursor-not-allowed'

const DEMONSTRATE_TIMELINE_LENGTH = 5

// Knowing about the skill (level, quizzes, learning), doing it (level,
// activities, ratings, goals), who else has it, and everything that's
// happened. Network only for a library skill -- without one the skill can't
// be matched to anyone else's.
const SKILL_DETAIL_TABS = [
  { key: 'knowledge' },
  { key: 'application' },
  { key: 'network', needsLibrarySkill: true },
]

export default function SkillDetail({ skillId, embedded = false }) {
  const { id: routeId } = useParams()
  const id = skillId ?? routeId
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const { t } = useLanguage()
  const backTo = location.state?.from ?? '/skills'
  // fromLabel carries a specific destination name (e.g. the parent
  // composite skill a component was started from) -- falls back to the
  // previous two-way generic wording when it's not set, so every existing
  // caller that only ever passed `from` (never `fromLabel`) keeps reading
  // exactly as it did before.
  const backLabel = location.state?.fromLabel
    ? `${t('skillDetail.backToPrefix')} ${location.state.fromLabel}`
    : location.state?.from ? t('skillDetail.backToExperience') : t('skillDetail.backToSkills')
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const requestedAction = searchParams.get('action')
  const tabRefs = useRef({})

  function buildTabParams(overrides) {
    const next = new URLSearchParams(searchParams)
    Object.entries(overrides).forEach(([key, value]) => {
      if (value === null || value === undefined) next.delete(key)
      else next.set(key, value)
    })
    return next
  }

  const {
    skill,
    setSkill,
    loadingSkill,
    notFound,
    history,
    peerRatings,
    invites,
    raterAvatars,
    relationshipLinks,
    statements,
    skillTags,
    allTags,
    targets,
    courseLinks,
    loadingHistory,
    assessorName,
    validationRequests,
    validatorNames,
    recommendInvites,
    recommendAcceptors,
    loadSkill,
    loadHistory,
  } = useSkillDetailData(id)
  // Opening a goal for editing (e.g. Home's "Add a target") lands where goals
  // are. An old ?tab=overview (or ?tab=history) link falls through to the
  // first tab.
  const visibleTabs = SKILL_DETAIL_TABS.filter((d) => !d.needsLibrarySkill || skill?.library_skill_id)
  const tab = visibleTabs.some((d) => d.key === requestedTab)
    ? requestedTab
    : location.state?.editGoalId
      ? 'application'
      : 'knowledge'
  // The timeline opens in a popup over the current tab, like settings. A deep
  // link that highlights a specific timeline entry (from Activity.jsx or
  // elsewhere), or an old ?tab=history link, opens it straight away.
  const [historyOpen, setHistoryOpen] = useState(
    () => requestedTab === 'history' || Boolean(location.state?.highlightActivityId)
  )
  function closeHistory() {
    setHistoryOpen(false)
    if (requestedTab === 'history') setSearchParams(buildTabParams({ tab: null }), { replace: true })
  }
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteAfterSelfAssess, setInviteAfterSelfAssess] = useState(false)
  const [recommendOpen, setRecommendOpen] = useState(false)
  const [selfAssessOpen, setSelfAssessOpen] = useState(false)
  const [selfAssessKnowledgeOpen, setSelfAssessKnowledgeOpen] = useState(false)
  const [confirmingBaselineOpen, setConfirmingBaselineOpen] = useState(false)
  const [interviewOpen, setInterviewOpen] = useState(false)
  const [recordActivityOpen, setRecordActivityOpen] = useState(false)
  const [activitiesListOpen, setActivitiesListOpen] = useState(false)
  const [selectedActivityEvent, setSelectedActivityEvent] = useState(null)
  const [assessMode, setAssessMode] = useState(null)
  const [targetOpen, setTargetOpen] = useState(false)
  const [validateOpen, setValidateOpen] = useState(false)
  const [expertValidationOpen, setExpertValidationOpen] = useState(false)
  const [findExpertOpen, setFindExpertOpen] = useState(false)
  const [cancellingCourse, setCancellingCourse] = useState(null)
  // The course (recommended or planned) being enrolled in from the Learning
  // section, and the cohort picker for one that runs in cohorts.
  const [enrollingCourseId, setEnrollingCourseId] = useState(null)
  const [cohortPicker, setCohortPicker] = useState(null)
  const [cohortEnrolling, setCohortEnrolling] = useState(false)
  const [cohortError, setCohortError] = useState(null)
  // An enrolled course opened over the page.
  const [openCourse, setOpenCourse] = useState(null)
  const [learningError, setLearningError] = useState(null)
  const [quickLogOpen, setQuickLogOpen] = useState(false)
  // What the quick log opens already written in (a suggested activity); it
  // starts empty again once the log is closed.
  const [quickLogText, setQuickLogText] = useState('')
  useEffect(() => {
    if (!quickLogOpen) setQuickLogText('')
  }, [quickLogOpen])
  const [quickLogGoals, setQuickLogGoals] = useState([])
  // A goal the header's suggested next step is starting ({ text, goals }),
  // and a count that tells the Goals section to load again once one is saved.
  const [suggestedGoal, setSuggestedGoal] = useState(null)
  const [goalsVersion, setGoalsVersion] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)

  useEffect(() => {
    if (!skill || !requestedAction) return
    if (import.meta.env.MODE === 'mobile' && requestedAction === 'request-validation' && skill.user_id === user.id) {
      setExpertValidationOpen(true)
    }
    if (requestedAction === 'self-assess') setSelfAssessOpen(true)
    if (requestedAction === 'change-target') setTargetOpen(true)
    // From "you're approved as a coach" (0339), to switch coaching on.
    if (requestedAction === 'settings' && skill.user_id === user.id) setSettingsOpen(true)
    setSearchParams(buildTabParams({ action: null }), { replace: true })
    // The query parameter is consumed once after the skill is available.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skill, requestedAction])
  const [startingComponentId, setStartingComponentId] = useState(null)
  const [startComponentError, setStartComponentError] = useState(null)
  const {
    connectionsWithSkill,
    totalTrackersCount,
    knownPeople,
    availableCourses,
    progressByCatalogueId,
    refreshAvailableCourses,
    composite,
    loadingComposite,
    compositeError,
    parentComposites,
    targetSetByOthers,
  } = useSkillRelatedData(skill, courseLinks)

  // This skill's active goals, so the quick log can fill in goal values from
  // what was said (only the owner has goals).
  useEffect(() => {
    if (!quickLogOpen || !skill || skill.user_id !== user.id) return
    let live = true
    listSkillGoals(skill.id)
      .then((list) => {
        if (live) setQuickLogGoals(list.filter((goal) => goal.status === 'active'))
      })
      .catch(() => {})
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the quick log opens
  }, [quickLogOpen, skill?.id])

  // Starts tracking a not-yet-tracked composite component directly from
  // here, instead of sending the learner off to find and add it themselves
  // from the Skills page. Same shape FindSkillModal's own insert already
  // uses for a fresh manual add (level/lifecycle_stage null/'identified',
  // never pre-filled at the requirement's target level -- creating the row
  // isn't evidence that level is already met). Navigates straight to the
  // new skill's own page since there's nothing left to do on this one.
  async function handleStartComponent(component) {
    setStartComponentError(null)
    setStartingComponentId(component.id)
    try {
      const { data, error } = await supabase
        .from('skills')
        .insert({
          name: component.name,
          category: component.category,
          level: null,
          is_current_role: false,
          tracking_reason: 'career_development',
          lifecycle_stage: 'identified',
          library_skill_id: component.librarySkillId,
          user_id: user.id,
        })
        .select('id')
        .single()
      if (error) throw error
      navigate(`/skills/${data.id}`, { state: { from: `/skills/${skill.id}`, fromLabel: skill.name } })
    } catch (err) {
      setStartComponentError(isDuplicateSkillNameError(err) ? duplicateSkillMessage(component.name) : err.message)
      setStartingComponentId(null)
    }
  }

  // Planning, removing or cancelling a course, then reloading what the
  // Learning section shows.
  async function runLearningAction(action) {
    setLearningError(null)
    try {
      await action()
    } catch (err) {
      setLearningError(err.message)
    }
    await loadHistory()
    refreshAvailableCourses()
  }

  // Enrols straight from the skill page, the same way the catalogue does: a
  // course that runs in cohorts asks which one first. rowId is the row the
  // learner pressed Enrol on; plannedRecord, the planned course it replaces
  // (enrolling reuses that record, except through a cohort, which makes its
  // own -- the planned one then comes off the plan).
  async function handleEnrol(catalogueCourse, rowId, plannedRecord = null) {
    setLearningError(null)
    setEnrollingCourseId(rowId)
    try {
      const cohorts = await listCourseCohorts(catalogueCourse.id)
      if (cohorts.length > 0) {
        setCohortError(null)
        setCohortPicker({ course: catalogueCourse, cohorts, plannedRecord })
        return
      }
      await runLearningAction(() => enrolInCatalogueCourse(user.id, catalogueCourse, skill.id))
    } catch (err) {
      setLearningError(err.message)
    } finally {
      setEnrollingCourseId(null)
    }
  }

  async function handleCohortEnrol(cohortId) {
    const { plannedRecord } = cohortPicker
    setCohortError(null)
    setCohortEnrolling(true)
    try {
      await enrolInCourseCohort(cohortId, skill.id)
      if (plannedRecord) await removePlannedCourse(plannedRecord.id)
      setCohortPicker(null)
      await loadHistory()
      refreshAvailableCourses()
    } catch (err) {
      setCohortError(err.message)
    } finally {
      setCohortEnrolling(false)
    }
  }

  async function handleAddTag(tagName) {
    await addTagToSkill(user.id, skill.id, tagName)
    await loadHistory()
  }

  async function handleRemoveTag(skillTagLinkId) {
    await removeSkillTagLink(skillTagLinkId)
    await loadHistory()
  }

  async function handleDemonstrateSkill() {
    const { error } = await supabase.from('skills').update({ lifecycle_stage: 'developing' }).eq('id', skill.id)
    if (!error) await loadSkill()
  }

  async function handleValidateSkillStage() {
    const { error } = await supabase.from('skills').update({ lifecycle_stage: 'demonstrated' }).eq('id', skill.id)
    if (!error) await loadSkill()
  }

  async function handleRecordActivity(statement, evidence) {
    await saveActivity({ userId: user.id, statement, evidence, skillIds: [skill.id] })
    setRecordActivityOpen(false)
    await loadHistory()
  }

  const selfAssessedCount = history.filter((a) => (a.source === 'self' || !a.source) && a.axis === 'practical').length
  const knowledgeSelfAssessedCount = history.filter(
    (a) => (a.source === 'self' || !a.source) && a.axis === 'knowledge'
  ).length
  // The Confirming Baseline knowledge quiz logs its own xAPI attempt --
  // that's knowledge-axis evidence, not practical activity, so it must be
  // excluded here or it silently marks "Record an activity" done and
  // inflates practical trust/history for a skill nobody has practiced yet.
  const practicalStatements = statements.filter((s) => !isDiagnosticStatement(s.statement) && !isPeerRatingStatement(s.statement))
  // Time spent in a course package is listed as activity on the skill and
  // counts towards goals, but isn't evidence of doing the skill: opening a
  // package mustn't make a level "Evidence supported" or tick off logging an
  // activity that shows the skill in action (0316).
  const evidenceStatements = practicalStatements.filter((s) => !packageSessionFromStatement(s.statement))
  const invitesSentCount = invites.length
  const hasAnyEvaluationInput = selfAssessedCount > 0 || peerRatings.length > 0 || evidenceStatements.length > 0
  const latestKnowledgeAssessment = history.find((a) => a.axis === 'knowledge') ?? null
  // The most recent knowledge-axis event wins, whichever kind it is. A fresh
  // self-assessment after a confirmation is a claim of having grown beyond
  // what was verified -- it should immediately become what's shown, with the
  // trust badge dropping back to Self-assessed (see knowledgeConfirmed
  // below), not stay silently shadowed by the older confirmed number. Before
  // anything is confirmed this is just the latest self-assessment, same as
  // before.
  const displayedKnowledgeLevel = latestKnowledgeAssessment?.level ?? skill?.knowledge_level ?? null
  // The confirmed level (skills.knowledge_level, set only by the Confirming
  // Baseline quiz) never moves on a plain self-assessment -- it's the floor
  // a later self-assessment can't be set below (see SelfAssessSection) and,
  // when a newer self-assessment has since claimed higher, the boundary
  // shown in the level bar's colour gradient between "confirmed" and
  // "self-assessed since" (see the milestoneLevel prop below).
  const confirmedKnowledgeLevel = skill?.knowledge_level ?? null
  // Neither tool has anything to pitch a level at yet -- no self-assessment,
  // no prior confirmation. Rather than silently defaulting to "Unfamiliar"
  // (which would test someone who's actually advanced as a total beginner),
  // the quiz/interview switch into calibration mode: find the level from
  // scratch instead of confirming an assumed one. See ConfirmingBaselineQuizModal
  // and InterviewModal.
  const knowledgeCalibrating = latestKnowledgeAssessment == null && confirmedKnowledgeLevel == null
  const knowledgeMilestone =
    confirmedKnowledgeLevel && displayedKnowledgeLevel && confirmedKnowledgeLevel < displayedKnowledgeLevel
      ? confirmedKnowledgeLevel
      : null
  // Same fallback for the practical axis -- skill.level only moves on an
  // explicit baseline evaluation, so without this a self-assessment would
  // leave the Can Do panel stuck on "Not yet self-assessed" through the
  // whole self-assess -> evaluate gap, same reasoning as knowledge above.
  const latestPracticalAssessment = history.find((a) => a.axis === 'practical') ?? null
  const displayedPracticalLevel = skill?.level ?? latestPracticalAssessment?.level ?? null

  // Practical-primary / knowledge-foundation model: derived, not stored --
  // see skillProficiencyModel.js. Trust status is computed independently
  // per axis and never blended into a level.
  // Only the *latest* knowledge event counts as confirmation, not "ever
  // confirmed at any point" -- otherwise a newer self-assessment could never
  // knock the trust badge back down to Self-assessed the way it should.
  const knowledgeConfirmed = latestKnowledgeAssessment?.source === 'diagnostic_confirmed'
  const practicalVerification = skill
    ? computeTrustStatus({
        axis: 'practical',
        selfAssessedCount,
        evidenceCount: evidenceStatements.length,
        peerRatingsCount: peerRatings.length,
        formallyValidated: isPersonValidated(
          skill.lifecycle_stage,
          validationRequests.some((r) => r.status === 'confirmed')
        ),
      })
    : null
  const knowledgeVerification = computeTrustStatus({
    axis: 'knowledge',
    selfAssessedCount: knowledgeSelfAssessedCount,
    knowledgeConfirmed,
  })
  // The same object while the skill's id and name stay the same, for the quick log.
  const focusSkillId = skill?.id
  const focusSkillName = skill?.name
  // The Demonstrate box's own timeline: the latest few, plus anything just
  // logged for an earlier date so it shows straight away.
  const demonstrateRows = timelineRows(practicalStatements, { limit: DEMONSTRATE_TIMELINE_LENGTH })
  const focusSkill = useMemo(
    () => (focusSkillId ? { id: focusSkillId, name: focusSkillName } : null),
    [focusSkillId, focusSkillName],
  )
  const trainingScopeState = skill
    ? {
        skillId: skill.id,
        skillName: skill.name,
        librarySkillId: skill.library_skill_id,
        skillLevel: skill.level,
        backTo: `/skills/${skill.id}`,
      }
    : null

  // Next milestone reuses the exact same Up Next logic shown lower on the
  // page (computeUpNextItems), just previewed here as a single headline.
  // upNextHandlers mirrors UpNextSection's own key->handler map (see there)
  // so the preview's button acts identically to clicking the same item in
  // the full list, rather than only describing the action in text.
  const upNextHandlers = {
    'self-assess': () => setSelfAssessOpen(true),
    'self-assess-knowledge': () => setSelfAssessKnowledgeOpen(true),
    'confirm-baseline-quiz': () => setConfirmingBaselineOpen(true),
    invite: () => setInviteOpen(true),
    activity: () => setQuickLogOpen(true),
    target: () => setTargetOpen(true),
    'find-course': () => navigate('/training', { state: trainingScopeState }),
    demonstrate: handleDemonstrateSkill,
    'record-activity': () => setQuickLogOpen(true),
    'self-assess-demonstrating': () => setSelfAssessOpen(true),
    'invite-demonstrating': () => setInviteOpen(true),
    validate: handleValidateSkillStage,
    'invite-validating': () => setInviteOpen(true),
    'request-validation': () => setExpertValidationOpen(true),
    'ai-assessment': () => setValidateOpen(true),
  }
  const upNextPreview = computeUpNextItems({
    stage: skill?.lifecycle_stage,
    selfAssessedCount,
    knowledgeSelfAssessedCount,
    hasKnowledgeLevel: Boolean(skill?.knowledge_level),
    peerRatingsCount: peerRatings.length,
    invitesSentCount,
    statementsCount: evidenceStatements.length,
    courseLinks,
    hasTarget: targets.length > 0,
    hasPendingExpertValidation: validationRequests.some((r) => r.status === 'pending'),
  })
  const nextMilestone = upNextPreview.find((item) => !item.done && !item.locked) ?? null
  const nextMilestoneAction = nextMilestone ? upNextHandlers[nextMilestone.key] : undefined

  // Per-panel status figures for the five-panel layout below -- each panel
  // shows its own axis independently of the others (deliberately not gated
  // on lifecycle_stage), since knowledge/practical/training/practice/
  // validation can all progress out of strict order.
  const currentTarget = targets[0] ?? null
  const visibleTarget = computeVisibleTarget({
    employerTargetLevel: targetSetByOthers?.level ?? null,
    employerConfirmedLevel: targetSetByOthers?.met ? targetSetByOthers.level : null,
    personalTargetLevel: currentTarget?.target_level ?? null,
  })
  const pendingValidationRequestsCount = validationRequests.filter((r) => r.status === 'pending').length
  const decidedValidationRequestsCount = validationRequests.length - pendingValidationRequestsCount
  // "Demonstrate skill" / "Move to validating" do advance lifecycle_stage,
  // so unlike the rest of the Demonstrate panel's actions they stay gated --
  // showing them outside their stage would let the stage go backwards or
  // skip ahead of what computeUpNextItems considers reachable.
  const canShowDemonstrateAction = upNextPreview.some((item) => item.key === 'demonstrate')
  const canShowValidateAction = upNextPreview.some((item) => item.key === 'validate')

  return (
    <div className="min-h-screen bg-paper">
      {!embedded && <AppHeader />}
      <main id={embedded ? "lti-skill-content" : "main-content"} tabIndex={-1} className="max-w-4xl mx-auto px-4 py-8">
        {/* Back to whatever opened this skill: a page that said so, else
            the previous page in the app, else the skills list. */}
        <BackLink
          to={location.state?.from ?? null}
          label={backLabel}
          state={{ tab: 'skills' }}
          fallbackTo="/skills"
          fallbackLabel={t('skillDetail.backToSkills')}
          className="text-sm text-secondary hover:text-ink mb-6 inline-block"
        />

        {loadingSkill && <p className="text-secondary">{t('skillDetail.loading')}</p>}
        {notFound && <p className="text-secondary">{t('skillDetail.skillNotFound')}</p>}

        {skill && (
          <div className="bg-card border border-hairline rounded-lg p-6">
            <div className="mb-4">
            {/* On a phone the actions take their own row under the title, so
                the skill's name keeps the full width. */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <div className="flex items-center gap-4">
                <GrowthRing
                  level={displayedPracticalLevel}
                  size={56}
                  color={TRUST_STATUS_COLORS[practicalVerification]}
                />
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-display text-2xl text-ink">{skill.name}</h1>
                    {skill.source === 'role_profile' && (
                      <span
                        title={t('skillDetail.roleProfileBadgeTitle')}
                        className="shrink-0 font-mono text-[10px] uppercase tracking-wide text-moss border border-moss/40 rounded-full px-2 py-0.5"
                      >
                        {t('skillDetail.roleProfileBadgeLabel')}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-secondary flex flex-wrap items-center gap-x-1.5">
                    {!displayedPracticalLevel && skill.lifecycle_stage && (
                      <LifecycleStageIcon stage={skill.lifecycle_stage} />
                    )}
                    {/* Two separate scales (Beginner-Expert for application,
                        Unfamiliar-Deep understanding for knowledge), so each
                        is named after its tab rather than shown bare. */}
                    <span className="whitespace-nowrap">
                      {displayedPracticalLevel
                        ? t('skillDetail.headerApplicationLevel', { level: LEVEL_LABELS[displayedPracticalLevel] })
                        : skill.lifecycle_stage
                          ? SKILL_LIFECYCLE_LABELS[skill.lifecycle_stage]
                          : t('skillDetail.notYetSelfAssessed')}
                    </span>
                    {displayedKnowledgeLevel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">
                          {t('skillDetail.headerKnowledgeLevel', { level: KNOWLEDGE_LEVEL_LABELS[displayedKnowledgeLevel] })}
                        </span>
                      </>
                    )}
                  </p>
                  {parentComposites.length > 0 && (
                    <p className="text-xs text-secondary mt-0.5">
                      {t('skillDetail.partOfPrefix')}{' '}
                      {parentComposites.map((parent, index) => (
                        <span key={parent.librarySkillId}>
                          {index > 0 && ', '}
                          {parent.trackedSkillId ? (
                            <Link to={`/skills/${parent.trackedSkillId}`} className="text-moss hover:underline underline-offset-2">
                              {parent.name}
                            </Link>
                          ) : (
                            parent.name
                          )}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    targets.length > 0
                      ? setValidateOpen(true)
                      : setAssessMode(skill.lifecycle_stage === 'identified' ? 'baseline' : 'evaluate')
                  }
                  disabled={!hasAnyEvaluationInput}
                  aria-label={t('skillDetail.requestAiAssessment')}
                  title={
                    !hasAnyEvaluationInput
                      ? t('skillDetail.requestAiAssessmentDisabledHint')
                      : t('skillDetail.requestAiAssessment')
                  }
                  className={HEADER_ACTION_CLASS}
                >
                  <span aria-hidden="true">✨</span>
                  {t('skillDetail.requestAiAssessment')}
                </button>
                <button
                  type="button"
                  id="skill-detail-history-button"
                  onClick={() => setHistoryOpen(true)}
                  aria-haspopup="dialog"
                  className={HEADER_ACTION_CLASS}
                >
                  {/* A clock with an arrow turning back: the skill's timeline. */}
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                  {t('skillDetail.tabs.history')}
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className={HEADER_ACTION_CLASS}
                >
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                  {t('skillDetail.skillSettings')}
                </button>
              </div>
            </div>

            {/* What the skill means: every AI feature reads it this way. */}
            <SkillMeaning skill={skill} onChange={(changes) => setSkill((current) => ({ ...current, ...changes }))} />

            {/* What's due or coming up for this skill -- the next
                self-assessment and targets, soonest (or most overdue) first
                -- then the recommended next action, as cards in the header
                shown one at a time. */}
            <SkillHeaderCarousel
              slides={[
                skill.next_checkin_date && {
                  key: 'self-assessment',
                  when: skill.next_checkin_date,
                  content: (
                    <SkillHeaderCard
                      id="skill-upcoming-self-assessment"
                      tone={isSelfAssessmentDue(skill.next_checkin_date) ? 'gold' : 'neutral'}
                      icon={<CalendarIcon />}
                      label={t('skillDetail.upcomingCards.selfAssessLabel')}
                      title={isSelfAssessmentDue(skill.next_checkin_date)
                        ? t('skillDetail.upcomingCards.dueSince', { date: formatShortDate(skill.next_checkin_date) })
                        : t('skillDetail.upcomingCards.dueOn', { date: formatShortDate(skill.next_checkin_date) })}
                      description={isSelfAssessmentDue(skill.next_checkin_date)
                        ? t('skillDetail.upcomingCards.selfAssessDueNote')
                        : t('skillDetail.upcomingCards.selfAssessEarlyNote')}
                      action={{ label: t('skillDetail.upcomingCards.selfAssessAction'), onClick: () => setSelfAssessOpen(true) }}
                    />
                  ),
                },
                currentTarget && {
                  key: 'target',
                  when: currentTarget.target_date ?? null,
                  content: (
                    <SkillHeaderCard
                      id="skill-upcoming-target"
                      tone={currentTarget.target_date && daysUntil(currentTarget.target_date) < 0 ? 'gold' : 'neutral'}
                      icon={<TargetIcon />}
                      label={t('skillDetail.upcomingCards.yourTarget')}
                      title={currentTarget.target_date
                        ? t('skillDetail.upcomingCards.targetTitle', { level: LEVEL_LABELS[currentTarget.target_level], date: formatShortDate(currentTarget.target_date) })
                        : t('skillDetail.upcomingCards.targetTitleNoDate', { level: LEVEL_LABELS[currentTarget.target_level] })}
                      description={currentTarget.target_date ? targetTimeLeft(currentTarget.target_date, t) : null}
                      action={{ label: t('skillDetail.upcomingCards.targetAction'), onClick: () => setTargetOpen(true) }}
                    />
                  ),
                },
                targetSetByOthers && {
                  key: 'other-target',
                  content: (
                    <SkillHeaderCard
                      id="skill-upcoming-other-target"
                      tone="neutral"
                      icon={<TargetIcon />}
                      label={t('skillDetail.targetSetByPrefix', { name: targetSetByOthers.contextName })}
                      title={LEVEL_LABELS[targetSetByOthers.level]}
                      description={visibleTarget?.employerTargetMet
                        ? (visibleTarget.source === 'personal'
                          ? t('skillDetail.upcomingCards.otherMetOwnNext')
                          : t('skillDetail.upcomingCards.otherMet'))
                        : t('skillDetail.upcomingCards.otherInProgress', { name: targetSetByOthers.contextName })}
                    />
                  ),
                },
                nextMilestone && {
                  key: 'recommended',
                  last: true,
                  content: (
                    <SkillHeaderCard
                      id="skill-next-milestone"
                      tone="moss"
                      icon={<FlagIcon />}
                      label={t('skillDetail.recommendedNextAction')}
                      title={nextMilestone.label}
                      description={nextMilestone.description}
                      action={nextMilestoneAction ? { label: t('skillDetail.start'), onClick: nextMilestoneAction } : null}
                    >
                      {/* Where this step sits in the stage, in words: a second
                          set of dots would read as the slider's. */}
                      {upNextPreview.length > 1 && upNextPreview.some((item) => item.key === nextMilestone.key) && (
                        <span className="font-mono text-[10px] uppercase tracking-wide text-secondary">
                          · {t('skillDetail.upcomingCards.stepOf', {
                            current: upNextPreview.findIndex((item) => item.key === nextMilestone.key) + 1,
                            total: upNextPreview.length,
                          })}
                        </span>
                      )}
                    </SkillHeaderCard>
                  ),
                },
                // Only when there's no recommended next action: one AI
                // suggestion, on request (goals are the owner's alone).
                !nextMilestone && skill.user_id === user.id && {
                  key: 'suggested-next-step',
                  last: true,
                  content: (
                    <NextStepSuggestions
                      key={`${skill.id}-${goalsVersion}`}
                      skill={skill}
                      statements={statements}
                      practicalLevel={displayedPracticalLevel}
                      knowledgeLevel={displayedKnowledgeLevel}
                      target={currentTarget}
                      onUseGoal={(text, goals) => setSuggestedGoal({ text, goals })}
                      onLogActivity={(text) => {
                        setQuickLogText(text)
                        setQuickLogOpen(true)
                      }}
                    />
                  ),
                },
              ].filter(Boolean).sort(byTimeRelevance)}
            />

            <div
              role="tablist"
              aria-label={t('skillDetail.tabsAriaLabel')}
              className="flex items-center flex-wrap gap-1 mt-4 border-b border-hairline"
            >
              {visibleTabs.map((tabDef) => (
                <button
                  key={tabDef.key}
                  type="button"
                  ref={(el) => { tabRefs.current[tabDef.key] = el }}
                  id={`skill-detail-tab-${tabDef.key}`}
                  role="tab"
                  aria-selected={tab === tabDef.key}
                  aria-controls={`skill-detail-panel-${tabDef.key}`}
                  tabIndex={tab === tabDef.key ? 0 : -1}
                  onClick={() => setSearchParams(buildTabParams({ tab: tabDef.key }))}
                  onKeyDown={(event) =>
                    handleTabListKeyDown(event, {
                      keys: visibleTabs.map((d) => d.key),
                      activeKey: tab,
                      refs: tabRefs,
                      onChange: (key) => setSearchParams(buildTabParams({ tab: key })),
                    })
                  }
                  className={`text-sm px-3 py-2 -mb-px border-b-2 whitespace-nowrap ${
                    tab === tabDef.key
                      ? 'border-moss text-ink font-medium'
                      : 'border-transparent text-secondary hover:text-ink'
                  }`}
                >
                  {t(`skillDetail.tabs.${tabDef.key}`)}
                </button>
              ))}
            </div>

            {tab === 'knowledge' && (
              <SkillKnowledgeTab
                availableCourses={availableCourses}
                courseLinks={courseLinks}
                displayedKnowledgeLevel={displayedKnowledgeLevel}
                displayedPracticalLevel={displayedPracticalLevel}
                enrollingCourseId={enrollingCourseId}
                handleEnrol={handleEnrol}
                knowledgeMilestone={knowledgeMilestone}
                knowledgeVerification={knowledgeVerification}
                learningError={learningError}
                loadHistory={loadHistory}
                progressByCatalogueId={progressByCatalogueId}
                runLearningAction={runLearningAction}
                setCancellingCourse={setCancellingCourse}
                setConfirmingBaselineOpen={setConfirmingBaselineOpen}
                setInterviewOpen={setInterviewOpen}
                setOpenCourse={setOpenCourse}
                setSelfAssessKnowledgeOpen={setSelfAssessKnowledgeOpen}
                setSkill={setSkill}
                skill={skill}
                trainingScopeState={trainingScopeState}
              />
            )}

            {tab === 'application' && (
              <SkillApplicationTab
                assessorName={assessorName}
                canShowDemonstrateAction={canShowDemonstrateAction}
                canShowValidateAction={canShowValidateAction}
                composite={composite}
                compositeError={compositeError}
                currentTarget={currentTarget}
                decidedValidationRequestsCount={decidedValidationRequestsCount}
                demonstrateRows={demonstrateRows}
                displayedPracticalLevel={displayedPracticalLevel}
                goalsVersion={goalsVersion}
                handleDemonstrateSkill={handleDemonstrateSkill}
                handleStartComponent={handleStartComponent}
                handleValidateSkillStage={handleValidateSkillStage}
                invites={invites}
                knownPeople={knownPeople}
                loadHistory={loadHistory}
                loadingComposite={loadingComposite}
                peerRatings={peerRatings}
                pendingValidationRequestsCount={pendingValidationRequestsCount}
                practicalStatements={practicalStatements}
                practicalVerification={practicalVerification}
                raterAvatars={raterAvatars}
                relationshipLinks={relationshipLinks}
                setActivitiesListOpen={setActivitiesListOpen}
                setExpertValidationOpen={setExpertValidationOpen}
                setInviteOpen={setInviteOpen}
                setQuickLogOpen={setQuickLogOpen}
                setSelectedActivityEvent={setSelectedActivityEvent}
                setSelfAssessOpen={setSelfAssessOpen}
                setSkill={setSkill}
                setTargetOpen={setTargetOpen}
                skill={skill}
                startComponentError={startComponentError}
                startingComponentId={startingComponentId}
                statements={statements}
                targets={targets}
                visibleTarget={visibleTarget}
              />
            )}

            {tab === 'network' && (
              <SkillNetworkTab
                connectionsWithSkill={connectionsWithSkill}
                findExpertOpen={findExpertOpen}
                knownPeople={knownPeople}
                recommendAcceptors={recommendAcceptors}
                recommendInvites={recommendInvites}
                setFindExpertOpen={setFindExpertOpen}
                setRecommendOpen={setRecommendOpen}
                skill={skill}
                totalTrackersCount={totalTrackersCount}
              />
            )}
            </div>

            {suggestedGoal && (
              <SkillGoalModal
                skill={skill}
                goals={suggestedGoal.goals}
                initialText={suggestedGoal.text}
                onSaved={() => {
                  setSuggestedGoal(null)
                  setGoalsVersion((version) => version + 1)
                }}
                onSetLevelTarget={() => {
                  setSuggestedGoal(null)
                  setTargetOpen(true)
                }}
                onClose={() => setSuggestedGoal(null)}
              />
            )}

            <SkillDetailDialogs
                activitiesListOpen={activitiesListOpen}
                allTags={allTags}
                assessMode={assessMode}
                assessorName={assessorName}
                backTo={backTo}
                cancellingCourse={cancellingCourse}
                cohortEnrolling={cohortEnrolling}
                cohortError={cohortError}
                cohortPicker={cohortPicker}
                confirmingBaselineOpen={confirmingBaselineOpen}
                displayedKnowledgeLevel={displayedKnowledgeLevel}
                displayedPracticalLevel={displayedPracticalLevel}
                expertValidationOpen={expertValidationOpen}
                focusSkill={focusSkill}
                handleAddTag={handleAddTag}
                handleCohortEnrol={handleCohortEnrol}
                handleRecordActivity={handleRecordActivity}
                handleRemoveTag={handleRemoveTag}
                history={history}
                interviewOpen={interviewOpen}
                inviteAfterSelfAssess={inviteAfterSelfAssess}
                inviteOpen={inviteOpen}
                knowledgeCalibrating={knowledgeCalibrating}
                latestKnowledgeAssessment={latestKnowledgeAssessment}
                loadHistory={loadHistory}
                loadSkill={loadSkill}
                openCourse={openCourse}
                peerRatings={peerRatings}
                practicalStatements={practicalStatements}
                quickLogGoals={quickLogGoals}
                quickLogOpen={quickLogOpen}
                quickLogText={quickLogText}
                recommendOpen={recommendOpen}
                recordActivityOpen={recordActivityOpen}
                refreshAvailableCourses={refreshAvailableCourses}
                runLearningAction={runLearningAction}
                selectedActivityEvent={selectedActivityEvent}
                selfAssessKnowledgeOpen={selfAssessKnowledgeOpen}
                selfAssessOpen={selfAssessOpen}
                setActivitiesListOpen={setActivitiesListOpen}
                setAssessMode={setAssessMode}
                setCancellingCourse={setCancellingCourse}
                setCohortPicker={setCohortPicker}
                setConfirmingBaselineOpen={setConfirmingBaselineOpen}
                setExpertValidationOpen={setExpertValidationOpen}
                setInterviewOpen={setInterviewOpen}
                setInviteAfterSelfAssess={setInviteAfterSelfAssess}
                setInviteOpen={setInviteOpen}
                setOpenCourse={setOpenCourse}
                setQuickLogOpen={setQuickLogOpen}
                setRecommendOpen={setRecommendOpen}
                setRecordActivityOpen={setRecordActivityOpen}
                setSelectedActivityEvent={setSelectedActivityEvent}
                setSelfAssessKnowledgeOpen={setSelfAssessKnowledgeOpen}
                setSelfAssessOpen={setSelfAssessOpen}
                setSettingsOpen={setSettingsOpen}
                setSkill={setSkill}
                setTargetOpen={setTargetOpen}
                setValidateOpen={setValidateOpen}
                settingsOpen={settingsOpen}
                skill={skill}
                skillTags={skillTags}
                statements={statements}
                targetOpen={targetOpen}
                targets={targets}
                validateOpen={validateOpen}
              />

            {historyOpen && (
              <AccessibleDialog
                labelledBy="skill-history-dialog-title"
                onClose={closeHistory}
                overlayClassName="z-40"
                panelClassName="w-full max-w-2xl bg-card border border-hairline rounded-lg p-6 max-h-[90vh] overflow-y-auto overscroll-contain"
              >
                <div className="flex items-center justify-between">
                  <h2 id="skill-history-dialog-title" className="font-display text-2xl text-ink">
                    {t('skillDetail.tabs.history')}
                  </h2>
                  <button type="button" onClick={closeHistory} className="text-secondary hover:text-ink text-sm">
                    {t('skillDetail.close')}
                  </button>
                </div>
            <HistorySection
              skill={skill}
              assessorName={assessorName}
              history={history}
              peerRatings={peerRatings}
              relationshipLinks={relationshipLinks}
              statements={statements}
              courseLinks={courseLinks}
              validationRequests={validationRequests}
              validatorNames={validatorNames}
              loading={loadingHistory}
              raterAvatars={raterAvatars}
              highlightActivityId={location.state?.highlightActivityId}
            />
              </AccessibleDialog>
            )}
          </div>
        )}
      </main>
    </div>
  )
}


// "12 Dec", with the year only when it isn't this one.
function formatShortDate(dateString) {
  const date = new Date(`${dateString}T00:00:00`)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
}

// Whole days from today to a date (negative once it has passed).
function daysUntil(dateString) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((new Date(`${dateString}T00:00:00`) - today) / (24 * 60 * 60 * 1000))
}

// How long is left to reach a target by its date.
function targetTimeLeft(dateString, t) {
  const days = daysUntil(dateString)
  if (days < 0) return t('skillDetail.upcomingCards.targetPassed', { date: formatShortDate(dateString) })
  if (days === 0) return t('skillDetail.upcomingCards.targetToday')
  if (days === 1) return t('skillDetail.upcomingCards.targetOneDayLeft')
  return t('skillDetail.upcomingCards.targetDaysLeft', { count: days })
}

// The header's cards in time order: dated ones by date, earliest first (so
// whatever is overdue leads), then those with no date, keeping their order,
// and the recommended next action last.
function byTimeRelevance(a, b) {
  if (Boolean(a.last) !== Boolean(b.last)) return a.last ? 1 : -1
  if (a.when && b.when) return a.when < b.when ? -1 : a.when > b.when ? 1 : 0
  if (a.when || b.when) return a.when ? -1 : 1
  return 0
}
