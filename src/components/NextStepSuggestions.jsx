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
// nothing is saved until the learner confirms it there. "Next" shows the
// other suggestion already fetched, then asks again for ones not yet shown;
// "Close" puts the card back as it was.
//   onUseGoal(text, goals): open the goal form; goals are the skill's goals.
//   onLogActivity(text): open the quick log.
export default function NextStepSuggestions({ skill, statements, practicalLevel, knowledgeLevel, target, onUseGoal, onLogActivity }) {
  const { t, language } = useLanguage()
  const [state, setState] = useState({ status: 'idle' })
  const k = (key) => t(`skillGoals.nextStep.${key}`)

  // shown: the texts already seen, so a new batch brings something else.
  async function suggest(shown = []) {
    setState({ status: 'loading' })
    try {
      const goals = await listSkillGoals(skill.id)
      const suggestions = await suggestNextStep({ skill, practicalLevel, knowledgeLevel, target, goals, statements, language, shown })
      const seen = new Set(shown.map((text) => text.toLowerCase()))
      const picks = orderPicks(suggestions, goals).filter((pick) => !seen.has(pick.text.toLowerCase()))
      setState({ status: 'done', goals, picks, index: 0, shown: [...shown, ...picks.slice(0, 1).map((pick) => pick.text)] })
    } catch (err) {
      setState({ status: 'error', error: err.message, shown })
    }
  }

  function next() {
    const { picks, index, shown } = state
    const following = picks[index + 1]
    if (following) setState({ ...state, index: index + 1, shown: [...shown, following.text] })
    else suggest(shown)
  }

  const close = () => setState({ status: 'idle' })
  const linkClass = 'font-mono text-[10px] uppercase tracking-wide text-secondary hover:text-ink underline-offset-2 hover:underline'
  const closeLink = (
    <button type="button" onClick={close} className={linkClass} title={k('closeLabel')}>
      · {k('close')}
    </button>
  )

  const common = { id: 'skill-next-step-suggestion', tone: 'moss', icon: <SparkleIcon /> }

  if (state.status === 'loading') {
    return (
      <div role="status" className="h-full">
        <SkillHeaderCard {...common} label={k('heading')} title={k('loading')} />
      </div>
    )
  }

  if (state.status === 'error' || (state.status === 'done' && !state.picks[state.index])) {
    return (
      <div role="alert" className="h-full">
        <SkillHeaderCard
          {...common}
          label={k('heading')}
          title={state.error ?? k('nothing')}
          action={{ label: k('again'), onClick: () => suggest(state.shown ?? []) }}
        >
          {closeLink}
        </SkillHeaderCard>
      </div>
    )
  }

  if (state.status === 'done') {
    const { picks, index, goals } = state
    const pick = picks[index]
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
        <button type="button" onClick={next} className={linkClass} title={k('nextLabel')}>
          · {k('next')}
        </button>
        {closeLink}
      </SkillHeaderCard>
    )
  }

  return (
    <SkillHeaderCard
      {...common}
      label={k('heading')}
      title={k('idleTitle')}
      description={k('idleNote')}
      action={{ label: k('button'), onClick: () => suggest() }}
    />
  )
}

// One thing at a time, in order: a goal first while the skill has no current
// goals, otherwise an activity, then the other kind for "Next".
function orderPicks(suggestions, goals) {
  const goal = suggestions?.goals?.[0]
  const activity = suggestions?.activities?.[0]
  const hasActiveGoal = (goals ?? []).some((item) => item.status === 'active')
  const asGoal = goal?.text && { kind: 'goal', text: goal.text, reason: goal.reason }
  const asActivity = activity?.title && { kind: 'activity', text: activity.title, reason: activity.reason }
  return (hasActiveGoal ? [asActivity, asGoal] : [asGoal, asActivity]).filter(Boolean)
}

function SparkleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </svg>
  )
}
