import { supabase } from './supabaseClient'
import { activityName, formatMeasurements } from './xapiStatement'
import {
  computeGoalProgress,
  formatGoalValue,
  isLimitGoal,
  localDateString,
  previousPeriodResult,
} from './skillGoalProgress'

const RECENT_ACTIVITIES = 25

// How a goal is going, in a few plain words for the model: "this week 3 of 4
// push-ups; last week 4 (met); 2 weeks in a row".
export function goalProgressSummary(goal, statements, now = new Date()) {
  const progress = computeGoalProgress(goal, statements, now)
  const parts = []
  const target = goal.target_value != null ? formatGoalValue(goal, goal.target_value) : null
  if (progress.sessions) {
    parts.push(`this ${goal.period}: ${progress.sessions.done} of ${progress.sessions.sessions} sessions of ${progress.sessions.setsPerSession} x ${progress.sessions.perSet} ${goal.unit}`)
  } else if (goal.aggregation === 'best') {
    parts.push(progress.current != null ? `best so far ${formatGoalValue(goal, progress.current)}` : 'nothing logged yet')
    if (target) parts.push(`target ${target}`)
  } else {
    const span = goal.period ? `this ${goal.period}` : 'so far'
    const value = formatGoalValue(goal, progress.current ?? 0)
    parts.push(target ? `${span} ${value} of ${isLimitGoal(goal) ? 'a limit of ' : ''}${target}` : `${span} ${value}`)
  }
  const previous = goal.status === 'active' ? previousPeriodResult(goal, statements, now) : null
  if (previous) {
    const outcome = previous.status === 'met' ? 'met' : previous.status === 'missed' ? 'missed' : null
    parts.push(`last ${goal.period} ${formatGoalValue(goal, previous.value)}${outcome ? ` (${outcome})` : ''}`)
    if (previous.streak >= 2) parts.push(`${previous.streak} ${goal.period}s in a row`)
  }
  if (progress.entryCount) parts.push(`${progress.entryCount} entries`)
  return parts.join('; ')
}

// Asks AI for a next step on this skill. Only what the learner already sees
// on the skill's page is sent: its name, levels and target, the level guide,
// its goals with how they went, and the latest activities logged for it.
// Returns { goals: [{ text, reason }], activities: [{ title, reason }] }, at
// most one of each; nothing is saved here.
export async function suggestNextStep({
  skill,
  practicalLevel,
  knowledgeLevel,
  target,
  goals,
  statements,
  language,
  shown = [],
}) {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Your session has expired. Sign in and try again.')

  const activities = [...statements]
    .sort((a, b) => (a.recorded_at < b.recorded_at ? 1 : -1))
    .slice(0, RECENT_ACTIVITIES)
    .map((row) => ({
      title: activityName(row.statement),
      date: localDateString(new Date(row.recorded_at)),
      detail: formatMeasurements(row.statement),
    }))

  const res = await fetch('/api/suggest-tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({
      operation: 'next-step',
      language,
      today: localDateString(),
      skillId: skill.id,
      skill: {
        name: skill.name,
        practicalLevel,
        knowledgeLevel,
        targetLevel: target?.target_level ?? null,
        targetDate: target?.target_date ?? null,
        practicalGuide: skill.practical_level_guide ?? null,
        knowledgeGuide: skill.knowledge_level_guide ?? null,
      },
      goals: goals.map((goal) => ({
        title: goal.title,
        status: goal.status,
        progress: goalProgressSummary(goal, statements),
        started_on: goal.started_on,
        closed_on: goal.closed_on,
      })),
      activities,
      shown,
    }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || 'Failed to suggest a next step.')
  return body
}
