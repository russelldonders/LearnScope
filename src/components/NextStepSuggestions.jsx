import { useState } from 'react'
import SkillHeaderCard from './SkillHeaderCard'
import { useLanguage } from '../context/LanguageContext'
import { listSkillGoals } from '../lib/skillGoals'
import { suggestNextStep } from '../lib/nextStepSuggestions'

// The skill header's card for when there's no recommended next action left:
// on request, AI suggests ONE next step from the skill's levels, target,
// goals and activities -- a goal to set while the skill has no current goals,
// otherwise something to try. Choosing it only starts the usual flow (the
// goal form with it written in, or the quick log once it's been done), so
// nothing is saved until the learner confirms it there.
//   onUseGoal(text, goals): open the goal form; goals are the skill's goals.
//   onLogActivity(text): open the quick log.
export default function NextStepSuggestions({ skill, statements, practicalLevel, knowledgeLevel, target, onUseGoal, onLogActivity }) {
  const { t, language } = useLanguage()
  const [state, setState] = useState({ status: 'idle' })
  const k = (key) => t(`skillGoals.nextStep.${key}`)

  async function suggest() {
    setState({ status: 'loading' })
    try {
      const goals = await listSkillGoals(skill.id)
      const suggestions = await suggestNextStep({ skill, practicalLevel, knowledgeLevel, target, goals, statements, language })
      setState({ status: 'done', goals, pick: pickOne(suggestions, goals) })
    } catch (err) {
      setState({ status: 'error', error: err.message })
    }
  }

  const common = { id: 'skill-next-step-suggestion', tone: 'moss', icon: <SparkleIcon /> }

  if (state.status === 'loading') {
    return (
      <div role="status" className="h-full">
        <SkillHeaderCard {...common} label={k('heading')} title={k('loading')} />
      </div>
    )
  }

  if (state.status === 'error' || (state.status === 'done' && !state.pick)) {
    return (
      <div role="alert" className="h-full">
        <SkillHeaderCard
          {...common}
          label={k('heading')}
          title={state.error ?? k('nothing')}
          action={{ label: k('again'), onClick: suggest }}
        />
      </div>
    )
  }

  if (state.status === 'done') {
    const { pick, goals } = state
    const isGoal = pick.kind === 'goal'
    return (
      <SkillHeaderCard
        {...common}
        label={isGoal ? k('goalsHeading') : k('activitiesHeading')}
        title={pick.text}
        description={pick.reason}
        action={{
          label: isGoal ? k('useGoal') : k('logActivity'),
          onClick: () => (isGoal ? onUseGoal(pick.text, goals) : onLogActivity(pick.text)),
        }}
      >
        <button type="button" onClick={suggest} className="font-mono text-[10px] uppercase tracking-wide text-secondary hover:text-ink underline-offset-2 hover:underline">
          · {k('again')}
        </button>
      </SkillHeaderCard>
    )
  }

  return (
    <SkillHeaderCard
      {...common}
      label={k('heading')}
      title={k('idleTitle')}
      description={k('idleNote')}
      action={{ label: k('button'), onClick: suggest }}
    />
  )
}

// One thing only: a goal while the skill has no current goals, otherwise an
// activity -- falling back to whichever came back.
function pickOne(suggestions, goals) {
  const goal = suggestions?.goals?.[0]
  const activity = suggestions?.activities?.[0]
  const hasActiveGoal = (goals ?? []).some((item) => item.status === 'active')
  const asGoal = goal && { kind: 'goal', text: goal.text, reason: goal.reason }
  const asActivity = activity && { kind: 'activity', text: activity.title, reason: activity.reason }
  return (hasActiveGoal ? asActivity || asGoal : asGoal || asActivity) || null
}

function SparkleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </svg>
  )
}
