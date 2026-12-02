// Suggests a next step for one of the learner's skills: a goal to set and an
// activity to try, from where they are now -- their levels and
// target, the goals they have (and how those went) and what they've been
// doing lately. The model only proposes: a goal idea goes through the usual
// goal drafting and review, an activity is only logged once the learner has
// done it and says so, so nothing is saved here.
import { LANGUAGE_NAMES, clean, resolveToday } from './skillGoalDraft.js'
import { skillMeaningRule, skillSubject } from './skillMeaning.js'

const MAX_GOALS_IN = 20
const MAX_ACTIVITIES_IN = 25
// Suggestions already shown this time ("Next"), so the next ones differ.
const MAX_SHOWN_IN = 20
// One of each, short and broad: more, or exact numbers, read as homework
// rather than a next step.
const MAX_GOAL_SUGGESTIONS = 1
const MAX_ACTIVITY_SUGGESTIONS = 1
const GOAL_STATUSES = ['active', 'achieved', 'stopped', 'replaced']
const LEVELS = [1, 2, 3, 4, 5]
const PRACTICAL_LABELS = { 1: 'Beginner', 2: 'Developing', 3: 'Capable', 4: 'Skilled', 5: 'Expert' }
const KNOWLEDGE_LABELS = { 1: 'Unfamiliar', 2: 'Aware', 3: 'Familiar', 4: 'Knowledgeable', 5: 'Deep understanding' }

const suggestion = (textKey) => ({
  type: 'object',
  properties: {
    [textKey]: { type: 'string' },
    reason: { type: 'string' },
  },
  required: [textKey, 'reason'],
  additionalProperties: false,
})

export const NEXT_STEP_SCHEMA = {
  type: 'object',
  properties: {
    goals: { type: 'array', items: suggestion('text') },
    activities: { type: 'array', items: suggestion('title') },
  },
  required: ['goals', 'activities'],
  additionalProperties: false,
}

const level = (value) => (LEVELS.includes(Number(value)) ? Number(value) : null)
const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

function guide(statements) {
  if (!Array.isArray(statements) || statements.length !== 5) return null
  const cleaned = statements.map((statement) => clean(statement, 300))
  return cleaned.every(Boolean) ? cleaned : null
}

function normalizeGoals(goals) {
  if (!Array.isArray(goals)) return []
  return goals
    .map((goal) => ({
      title: clean(goal?.title, 200),
      status: GOAL_STATUSES.includes(goal?.status) ? goal.status : null,
      progress: clean(goal?.progress, 200),
      started_on: isDate(goal?.started_on) ? goal.started_on : null,
      closed_on: isDate(goal?.closed_on) ? goal.closed_on : null,
    }))
    .filter((goal) => goal.title && goal.status)
    .slice(0, MAX_GOALS_IN)
}

function normalizeActivities(activities) {
  if (!Array.isArray(activities)) return []
  return activities
    .map((activity) => ({
      title: clean(activity?.title, 200),
      date: isDate(activity?.date) ? activity.date : null,
      detail: clean(activity?.detail, 200),
    }))
    .filter((activity) => activity.title && activity.date)
    .slice(0, MAX_ACTIVITIES_IN)
}

function levelLine(name, value, labels) {
  return value ? `${name}: level ${value} of 5 (${labels[value]})` : `${name}: not assessed yet`
}

function guideLines(name, statements, current) {
  if (!statements) return ''
  const lines = statements.map((statement, index) => `  ${index + 1}${index + 1 === current ? ' (current)' : ''}. ${statement}`)
  return `\n${name} levels for this skill:\n${lines.join('\n')}`
}

function goalLine(goal) {
  const when = goal.closed_on ? `, ended ${goal.closed_on}` : goal.started_on ? `, since ${goal.started_on}` : ''
  const status = goal.status === 'replaced' ? 'replaced by a newer target' : goal.status
  return `- "${goal.title}" (${status}${when})${goal.progress ? ` -- ${goal.progress}` : ''}`
}

export function buildNextStepRequest(body, serverToday = new Date().toISOString().slice(0, 10)) {
  const skillName = clean(body?.skill?.name, 200)
  if (!skillName) return { error: 'Missing skill name' }

  const practical = level(body.skill.practicalLevel)
  const knowledge = level(body.skill.knowledgeLevel)
  const targetLevel = level(body.skill.targetLevel)
  const targetDate = isDate(body.skill.targetDate) ? body.skill.targetDate : null
  const goals = normalizeGoals(body?.goals)
  const activities = normalizeActivities(body?.activities)
  const language = LANGUAGE_NAMES[body?.language] ?? 'English'
  const today = resolveToday(body?.today, serverToday)
  const activeTitles = goals.filter((goal) => goal.status === 'active').map((goal) => goal.title)
  const shown = (Array.isArray(body?.shown) ? body.shown : []).map((text) => clean(text, 200)).filter(Boolean).slice(-MAX_SHOWN_IN)

  const target = targetLevel
    ? `Their target: practical level ${targetLevel} (${PRACTICAL_LABELS[targetLevel]})${targetDate ? ` by ${targetDate}` : ''}.`
    : practical && practical < 5
      ? `They have no target set; the next stage is practical level ${practical + 1} (${PRACTICAL_LABELS[practical + 1]}).`
      : 'They have no target set.'

  const prompt = `You are a supportive coach helping a learner take the next stage in ${skillSubject(skillName, body.skillMeaning)}. Today is ${today}.

Where they are:
${levelLine('Practical ability', practical, PRACTICAL_LABELS)}
${levelLine('Knowledge', knowledge, KNOWLEDGE_LABELS)}
${target}${guideLines('Practical', guide(body.skill.practicalGuide), practical)}${guideLines('Knowledge', guide(body.skill.knowledgeGuide), knowledge)}

Their goals for this skill (current and past):
${goals.length ? goals.map(goalLine).join('\n') : '(none yet)'}

What they have done recently, newest first:
${activities.length ? activities.map((a) => `- ${a.date}: ${a.title}${a.detail ? ` (${a.detail})` : ''}`).join('\n') : '(nothing logged yet)'}

Suggest ONE small next step towards the next level, building on what they have actually been doing. Keep it broad: a direction to head in, not a plan. Use everyday words, no jargon, and no exact numbers, times, distances or dates -- the learner fills in the details themselves.
- goals: one new goal, at most 6 words (e.g. "Run a little further each week", "Do push-ups more often"). Pitch it as the natural next step from their recent results: a step up from a goal they achieved or are beating, an easier aim for one they keep missing. Never repeat one of their current goals${activeTitles.length ? ` (${activeTitles.map((title) => `"${title}"`).join(', ')})` : ''}. Return an empty list if their current goals already cover the next step.
- activities: one kind of practice to try this week, at most 5 words (e.g. "Try an interval run").
- reason: at most 12 words each, on why it helps now, in general terms.${shown.length ? `
They have already seen these suggestions and asked for something else, so suggest something clearly different from each of them: ${shown.map((text) => `"${text}"`).join(', ')}.` : ''}

Keep everything safe, realistic and specific to "${skillName}". If something suggests the learner may be at risk (e.g. extreme dieting, overtraining through injury), make the suggestions gentle and suggest getting proper advice. Write every text in ${language}, in plain words, as "you".${skillMeaningRule(skillName, body.skillMeaning)}`

  return {
    schema: NEXT_STEP_SCHEMA,
    prompt,
    maxTokens: 1024,
    activeTitles,
    logLabel: 'next-step suggestions',
    refusalError: "Couldn't suggest a next step for this skill.",
    failureError: 'Failed to suggest a next step.',
  }
}

// Trims what came back to what the app shows: a goal and an activity with a
// reason each, neither repeating a current goal.
export function normalizeNextStep(data, request) {
  const seen = new Set((request?.activeTitles ?? []).map((title) => title.toLowerCase()))
  const pick = (items, key, limit) => {
    const picked = []
    for (const item of Array.isArray(items) ? items : []) {
      const text = clean(item?.[key], 200)
      const reason = clean(item?.reason, 300)
      const seenKey = text.toLowerCase()
      if (!text || !reason || seen.has(seenKey)) continue
      seen.add(seenKey)
      picked.push({ [key]: text, reason })
      if (picked.length === limit) break
    }
    return picked
  }
  const goals = pick(data?.goals, 'text', MAX_GOAL_SUGGESTIONS)
  const activities = pick(data?.activities, 'title', MAX_ACTIVITY_SUGGESTIONS)
  if (!goals.length && !activities.length) return null
  return { goals, activities }
}
