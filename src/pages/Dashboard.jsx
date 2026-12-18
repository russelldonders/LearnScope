import AccessibleDialog from '../components/AccessibleDialog'
import HomeActions from '../mobile/HomeActions'
import { useEffect, useState } from 'react'
import { MoreWaysToProgress, NeedsYourAttention } from '../components/SkillsMomentum'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useNavVisibility } from '../context/NavVisibilityContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabaseClient'
import { listConnections } from '../lib/connections'
import AppHeader from '../components/AppHeader'
import RecordActivitySection from '../components/RecordActivitySection'
import FindSkillModal from '../components/FindSkillModal'
import SkillGoalsDashboardPanel from '../components/SkillGoalsDashboardPanel'
import SkillGoalModal from '../components/SkillGoalModal'
import QuickActivityLog from '../components/QuickActivityLog'
import GettingStarted from '../components/GettingStarted'
import { listActiveGoalsForAttention } from '../lib/skillGoals'
import { isGoalAchieved, openGoalsFirst } from '../lib/skillGoalProgress'
import { settledValue } from '../lib/settledValue'
import { todayDateString } from '../lib/checkin'

// Drives the "add your current role" banner, dismissible on its own, and
// whether the learner hid the Getting started list. Both are kept on the
// profile so they follow the account to every device. (The CV import banner
// lives on the Experience page; see ImportCvBanner.)
async function loadCurrentRoleBannerState() {
  const { data } = await supabase
    .rpc('get_my_profile')
    .select('current_role_banner_dismissed_at, getting_started_hidden_at' + (import.meta.env.MODE === 'mobile' ? ', first_name' : ''))
    .single()
  return data ?? { current_role_banner_dismissed_at: null, getting_started_hidden_at: null }
}

async function countRows(table, userId, narrow = (query) => query) {
  const { count } = await narrow(
    supabase
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId),
  )
  return count ?? 0
}

// Home: anything overdue first, then logging what you did and your goals.
// Where to take each skill next (the focus card, reminders coming up, more
// ways to progress) is on the Skills page;
// the CV import prompt is on Experience; courses in progress are on Learning.
// With no goal due, how many of the rest show before "Show all".
const NEXT_GOALS_COUNT = 3

export default function Dashboard() {
  const { user, managerContexts } = useAuth()
  const { refreshNavVisibility } = useNavVisibility()
  const { t } = useLanguage()
  const navigate = useNavigate()
  const [addSkillOpen, setAddSkillOpen] = useState(false)
  const [addGoalOpen, setAddGoalOpen] = useState(false)
  // Goals added here while the page is open, shown first so the learner sees
  // what they just set up.
  const [addedGoalIds, setAddedGoalIds] = useState([])
  const [counts, setCounts] = useState(null)
  const [bannerState, setBannerState] = useState(null)
  const [goals, setGoals] = useState([])
  const [openGoalId, setOpenGoalId] = useState(null)
  // Goals that have been due a log while the page is open. They sit at the top
  // of the dashboard, and stay there once logged so the learner sees what they
  // just saved; they rejoin the other goals on the next visit.
  const [dueGoalIds, setDueGoalIds] = useState(() => new Set())
  const [fullFormOpen, setFullFormOpen] = useState(false)
  const [activityRefresh, setActivityRefresh] = useState(0)
  const [repeatRequest, setRepeatRequest] = useState(null)
  const location = useLocation()
  const mobile = import.meta.env.MODE === 'mobile'
  const capturing = mobile && (location.state?.capture || repeatRequest)
  const [draft, setDraft] = useState(null)
  function closeCapture() {
    setRepeatRequest(null)
    navigate('/dashboard', { replace: true })
  }
  function openEvidence(text, files) {
    setDraft({ text, files })
    closeCapture()
    setFullFormOpen(true)
  }

  useEffect(() => {
    const requestedGoalId = new URLSearchParams(location.search).get('goal')
    if (requestedGoalId) setOpenGoalId(requestedGoalId)
  }, [location.search])

  // "Log again" from the full activity page arrives here, since this is where
  // the "What did you do?" box is. Cleared from history once taken, so going
  // back or refreshing doesn't add the card a second time.
  useEffect(() => {
    const row = location.state?.logAgainRow
    if (!row) return
    setRepeatRequest({ row, nonce: Date.now() })
    navigate(location.pathname, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only reacts to a new hand-off
  }, [location.state])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadSummary()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed values change; the loaders are recreated every render
  }, [])

  async function loadSummary() {
    setLoading(true)
    const results = await Promise.allSettled([
      countRows('skills', user.id),
      // A planned or cancelled course isn't one taken.
      countRows('courses', user.id, (query) => query.is('status', null)),
      countRows('experience', user.id),
      listConnections(user.id).then((c) => c.length),
      loadCurrentRoleBannerState(),
      listActiveGoalsForAttention(user.id),
      // Activities the learner logged themselves (not a package's own).
      countRows('xapi_statements', user.id, (query) => query.is('skill_resource_id', null)),
    ])
    const valueOr = (index, fallback) => settledValue(results, index, fallback)
    setCounts({ skills: valueOr(0, 0), courses: valueOr(1, 0), experience: valueOr(2, 0), connections: valueOr(3, 0), activities: valueOr(6, 0) })
    setBannerState(valueOr(4, null))
    showGoals(valueOr(5, []))
    setLoading(false)
  }

  function showGoals(items) {
    const today = todayDateString()
    setGoals(items)
    setDueGoalIds((prev) => {
      const next = new Set(prev)
      for (const item of items) {
        if (item.nextLog && item.nextLog <= today) next.add(item.goal.id)
      }
      return next.size === prev.size ? prev : next
    })
  }

  // After a goal entry: reloads only the goals, and returns them so the card
  // can tell whether the entry was a new best.
  async function refreshGoals() {
    const items = await listActiveGoalsForAttention(user.id).catch(() => null)
    if (items) showGoals(items)
    return items
  }

  // After the quick log saved activities: goals and the recent activity list
  // both change.
  async function handleQuickLogged() {
    const items = await refreshGoals()
    setActivityRefresh((value) => value + 1)
    return items
  }

  async function dismissCurrentRoleBanner() {
    setBannerState((prev) => ({ ...prev, current_role_banner_dismissed_at: new Date().toISOString() }))
    await supabase
      .from('profiles')
      .update({ current_role_banner_dismissed_at: new Date().toISOString() })
      .eq('id', user.id)
  }

  // One goals section: those due first and shown by default; with none due,
  // the next few. "Show all" opens the rest either way. Goals still to do
  // always come before achieved ones, even one just added or due.
  const addedGoals = addedGoalIds.map((id) => goals.find((item) => item.goal.id === id)).filter(Boolean)
  const isAdded = (item) => addedGoalIds.includes(item.goal.id)
  const dueGoals = goals.filter((item) => dueGoalIds.has(item.goal.id) && !isAdded(item))
  const otherGoals = goals.filter((item) => !dueGoalIds.has(item.goal.id) && !isAdded(item))
  const orderedGoals = openGoalsFirst([...addedGoals, ...dueGoals, ...otherGoals])
  const pinnedCount = [...addedGoals, ...dueGoals].filter((item) => !isGoalAchieved(item)).length

  // A goal added from Home: its skill may be new, so the nav and goals reload.
  async function handleGoalAdded(created) {
    setAddGoalOpen(false)
    if (created) setAddedGoalIds((ids) => [created.id, ...ids.filter((id) => id !== created.id)])
    refreshNavVisibility()
    await refreshGoals()
  }
  const isEmpty = !loading && counts.skills + counts.experience + counts.courses + counts.connections === 0

  // Hiding the Getting started list is the learner's choice for the account;
  // the list also goes once every step is done.
  async function hideGettingStarted() {
    const hiddenAt = new Date().toISOString()
    setBannerState((prev) => ({ ...prev, getting_started_hidden_at: hiddenAt }))
    await supabase.from('profiles').update({ getting_started_hidden_at: hiddenAt }).eq('id', user.id)
  }
  function focusQuickLog() {
    if (mobile) return navigate('/dashboard', { state: { capture: true } })
    const box = document.getElementById('quick-log-text')
    box?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    box?.focus({ preventScroll: true })
  }
  // counts is null until the first load finishes; the list only shows after.
  const stepCounts = counts ?? { skills: 0, experience: 0, activities: 0 }
  const gettingStartedSteps = [
    { key: 'skill', title: t('dashboard.gettingStarted.addSkillTitle'), done: stepCounts.skills > 0, actionLabel: t('dashboard.gettingStarted.addSkillAction'), onAction: () => setAddSkillOpen(true) },
    { key: 'role', title: t('dashboard.gettingStarted.currentRoleTitle'), done: stepCounts.experience > 0, actionLabel: t('dashboard.gettingStarted.currentRoleAction'), onAction: () => navigate('/experience', { state: { autoOpenType: 'employment' } }) },
    {
      key: 'activity',
      title: t('dashboard.gettingStarted.logActivityTitle'),
      done: (stepCounts.activities ?? 0) > 0,
      actionLabel: t('dashboard.gettingStarted.logActivityAction'),
      onAction: focusQuickLog,
      // The quick log only appears once there is a skill to log against.
      blockedReason: stepCounts.skills > 0 ? null : t('dashboard.gettingStarted.logActivityNeedsSkill'),
    },
    { key: 'goal', title: t('dashboard.gettingStarted.setGoalTitle'), done: goals.length > 0, actionLabel: t('dashboard.gettingStarted.setGoalAction'), onAction: () => setAddGoalOpen(true) },
  ]
  // While it shows, it stands in for the empty-profile box, the current-role
  // banner, an empty goals section and the row of counts.
  const showGettingStarted = !loading && !bannerState?.getting_started_hidden_at && gettingStartedSteps.some((step) => !step.done)

  return (
    <div className="min-h-screen bg-paper">
      <AppHeader />

      <main id="main-content" tabIndex={-1} className={mobile ? 'max-w-4xl mx-auto px-4 py-5 space-y-6' : 'max-w-4xl mx-auto px-4 py-8 space-y-12'}>
        <h1 className="sr-only">{t('nav.home')}</h1>

        {mobile && !loading && (
          <HomeActions
            firstName={bannerState?.first_name}
            hasSkills={counts.skills > 0}
            manager={managerContexts?.length > 0}
            counts={counts}
            onLog={() => navigate('/dashboard', { state: { capture: true } })}
          />
        )}

        {capturing && !loading && (
          <AccessibleDialog label="Capture" onClose={closeCapture} closeOnBackdrop={false}
            overlayClassName="!items-end" panelClassName="w-full max-w-lg max-h-full overflow-y-auto bg-card text-ink rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-widest">Capture</span>
              <button type="button" className="w-11 text-2xl" aria-label="Close" onClick={closeCapture}>×</button>
            </div>
            {counts.skills > 0 ? (
              <QuickActivityLog inDialog user={user} goalItems={goals} onLogged={handleQuickLogged}
                repeatRequest={repeatRequest} onCapture={openEvidence} />
            ) : (
              <Link to="/skills" className="block py-4 text-moss underline">{t('dashboard.gettingStarted.logActivityNeedsSkill')}</Link>
            )}
          </AccessibleDialog>
        )}

        {/* Anything overdue leads the page; nothing shows when nothing is. */}
        {!loading && counts.skills > 0 && <NeedsYourAttention overdueOnly onLogGoal={setOpenGoalId} />}

        {showGettingStarted && <GettingStarted steps={gettingStartedSteps} onHide={hideGettingStarted} />}

        {!loading && !(showGettingStarted && orderedGoals.length === 0) && (
          <SkillGoalsDashboardPanel
            items={orderedGoals}
            collapsedCount={pinnedCount > 0 ? pinnedCount : NEXT_GOALS_COUNT}
            onAddGoal={() => setAddGoalOpen(true)}
            user={user}
            openGoalId={openGoalId}
            onOpenGoal={setOpenGoalId}
            onChanged={handleQuickLogged}
            subtitle={
              orderedGoals.length === 0
                ? t('skillGoals.dashboard.emptySubtitle')
                : dueGoals.length > 0 ? t('skillGoals.dashboard.dueSubtitle') : undefined
            }
          />
        )}

        {loading ? (
          <DashboardSkeleton />
        ) : showGettingStarted ? null : isEmpty ? (
          <div className="text-center py-16 border border-dashed border-hairline rounded-lg">
            <p className="text-secondary mb-4">
              {t('dashboard.emptyState')}
            </p>
            <button
              type="button"
              onClick={() => setAddSkillOpen(true)}
              className="inline-block rounded-md bg-moss text-paper py-2 px-4 text-sm font-medium hover:opacity-90"
            >
              {t('dashboard.addFirstSkill')}
            </button>
          </div>
        ) : (
          !mobile && <OverviewStrip counts={counts} />
        )}

        {!loading &&
          !showGettingStarted &&
          counts.experience === 0 &&
          counts.skills + counts.courses + counts.connections > 0 &&
          !bannerState?.current_role_banner_dismissed_at && (
            <div className="rounded-lg border border-dashed border-hairline bg-card p-6 text-center">
              <h2 className="font-display text-xl text-ink mb-1">{t('dashboard.addCurrentRole.title')}</h2>
              <p className="text-sm text-secondary mb-4 max-w-md mx-auto text-pretty">
                Your Experience timeline is empty. Record the job you're in now so LearnScope can
                start linking your skills, courses and achievements to it.
              </p>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/experience', { state: { autoOpenType: 'employment' } })}
                  className="inline-block rounded-md bg-moss text-paper py-2 px-4 text-sm font-medium hover:opacity-90"
                >
                  {t('dashboard.addCurrentRole.recordButton')}
                </button>
                <button
                  type="button"
                  onClick={dismissCurrentRoleBanner}
                  className="text-sm text-secondary hover:text-ink whitespace-nowrap"
                >
                  {t('dashboard.addCurrentRole.dismiss')}
                </button>
              </div>
            </div>
          )}

        {!loading && counts.skills > 0 && !mobile && (
          <QuickActivityLog
            user={user}
            goalItems={goals}
            onLogged={handleQuickLogged}
            onOpenFullForm={() => setFullFormOpen(true)}
            repeatRequest={repeatRequest}
          />
        )}

        {!loading && counts.skills > 0 && (
          <RecordActivitySection
            formOpen={fullFormOpen}
            initialDraft={draft}
            onFormOpenChange={open => {
              if (!open) setDraft(null)
              setFullFormOpen(open)
            }}
            refreshKey={activityRefresh}
            onSaved={refreshGoals}
            onLogAgain={(row) => setRepeatRequest({ row, nonce: Date.now() })}
          />
        )}

        {/* Useful next steps across the learner's skills, last on the page. */}
        {!loading && counts.skills > 0 && <MoreWaysToProgress />}
      </main>

      {addGoalOpen && (
        <SkillGoalModal userId={user.id} onSaved={handleGoalAdded} onClose={() => setAddGoalOpen(false)} />
      )}

      {addSkillOpen && (
        <FindSkillModal
          onClose={() => setAddSkillOpen(false)}
          onCreated={() => {
            refreshNavVisibility()
            navigate('/skills')
          }}
        />
      )}
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading your dashboard…</span>
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-3 animate-pulse motion-reduce:animate-none">
        <div className="h-20 rounded-lg bg-card border border-hairline lg:col-span-3" />
        <div className="h-48 rounded-lg bg-card border border-hairline lg:col-span-3" />
      </div>
    </div>
  )
}

export function OverviewStrip({ counts }) {
  const items = [
    { to: '/skills', label: 'Skills', value: counts.skills, unit: 'tracked' },
    { to: '/experience', label: 'Experience', value: counts.experience, unit: 'entries' },
    { to: '/learning', label: 'Courses', value: counts.courses, unit: 'completed' },
    { to: '/connections', label: 'Connections', value: counts.connections, unit: 'people' },
  ]

  return (
    <div className="grid grid-cols-2 border-y border-hairline lg:grid-cols-4">
      {items.map((item, index) => (
        <Link
          key={item.to}
          to={item.to}
          className={`group flex items-baseline gap-2 py-4 hover:text-moss ${
            index % 2 === 0 ? 'pr-4' : 'pl-4'
          } ${index % 2 === 1 ? 'border-l border-hairline' : ''} ${
            index > 1 ? 'border-t border-hairline lg:border-t-0' : ''
          } ${index > 0 ? 'lg:border-l lg:pl-5' : ''}`}
        >
          <span className="font-display text-2xl text-ink group-hover:text-moss">{item.value}</span>
          <span className="min-w-0 text-sm text-secondary">
            <span className="block text-ink group-hover:text-moss">{item.label}</span>
            <span className="text-xs">{item.unit}</span>
          </span>
        </Link>
      ))}
    </div>
  )
}
