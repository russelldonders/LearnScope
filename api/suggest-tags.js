import { verifySupabaseUser } from './_lib/auth.js'
import { consumeQuota, sendQuotaExceeded } from './_lib/quota.js'
import { buildGoalDraftRequest, normalizeGoalDraft } from './_lib/skillGoalDraft.js'
import { buildActivityDraftRequest, normalizeActivityDraft } from './_lib/activityDraft.js'
import { buildNextStepRequest, normalizeNextStep } from './_lib/nextStepSuggestions.js'
import { createTrackedMessage } from './_lib/trackedAnthropic.js'
import { cleanMeaning, generateSkillMeaning, resolveSkillContext, skillMeaningRule, skillSubject } from './_lib/skillMeaning.js'
import { LANGUAGE_NAMES } from './_lib/skillGoalDraft.js'
import { supabaseAdmin } from './_lib/supabaseAdmin.js'
import {
  buildRoleProfileSkillSuggestionRequest,
  normalizeRoleProfileSkillSuggestions,
} from './_lib/roleProfileSkillSuggestions.js'

const SUGGESTION_SCHEMA = {
  type: 'object',
  properties: {
    tags: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['tags'],
  additionalProperties: false,
}

const RECOMMENDATIONS_SCHEMA = {
  type: 'object',
  properties: {
    recommendations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['name', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['recommendations'],
  additionalProperties: false,
}

// Operations about one skill, whose prompts read it with its meaning.
const SINGLE_SKILL_OPERATIONS = new Set(['tags', 'skill-goal', 'next-step'])

function clean(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function buildExperienceRecommendationRequest(body) {
  const { experience, linkedSkillNames } = body
  const title = clean(experience?.title, 160)
  if (!title) return { error: 'Missing experience title' }

  const type = clean(experience?.type, 40) || 'experience'
  const organization = clean(experience?.organization, 160)
  const description = clean(experience?.description, 2000)
  const excluded = Array.isArray(linkedSkillNames)
    ? linkedSkillNames.map((name) => clean(name, 120)).filter(Boolean).slice(0, 100)
    : []

  return {
    schema: RECOMMENDATIONS_SCHEMA,
    maxTokens: 768,
    excluded,
    refusalError: "Couldn't recommend skills for this experience.",
    failureError: 'Failed to recommend skills.',
    logLabel: 'recommend-experience-skills',
    prompt: `Recommend the most important additional skills a learner would need for this job or experience.

Experience type: ${type}
Title: ${title}
Organization: ${organization || '(not supplied)'}
Description: ${description || '(not supplied)'}

Skills already linked (do not recommend these or close synonyms):
${excluded.length ? excluded.join(', ') : '(none)'}

Return at most 3 recommendations, ordered from most important to least important. Use established, reusable skill names rather than responsibilities, tools that are too specific, or vague traits. Each reason must be one concise sentence explaining why the skill matters for this exact experience. If the title and description do not support 3 useful recommendations, return fewer.`,
  }
}

function buildActivitySkillSuggestionRequest(body) {
  const { activityTitle, activityDescription, existingSkillNames } = body
  const title = clean(activityTitle, 200)
  if (!title) return { error: 'Missing activityTitle' }

  const description = clean(activityDescription, 2000)
  const existing = Array.isArray(existingSkillNames)
    ? existingSkillNames.map((name) => clean(name, 120)).filter(Boolean).slice(0, 200)
    : []

  return {
    schema: RECOMMENDATIONS_SCHEMA,
    maxTokens: 512,
    excluded: [],
    refusalError: "Couldn't suggest skills for this activity.",
    failureError: 'Failed to suggest skills.',
    logLabel: 'suggest-activity-skills',
    prompt: `A learner just described something they did. Suggest which skill(s) it most likely relates to.

What they did: ${title}
${description ? `Further detail: ${description}` : ''}

The learner's existing tracked skills (prefer matching one of these by its exact name if it's a good fit):
${existing.length ? existing.join(', ') : '(none yet)'}

Return up to 3 possibilities, ordered by likelihood. If an existing skill above is a strong match, use its exact name from the list. Only suggest a new skill name if none of the existing ones are a reasonable fit. Each reason must be one concise sentence explaining why that skill fits what they described.`,
  }
}

function buildTagSuggestionRequest(body) {
  const { skillName, existingTags } = body
  if (!skillName || typeof skillName !== 'string') return { error: 'Missing skillName' }

  const existingList = Array.isArray(existingTags) ? existingTags.filter((tag) => typeof tag === 'string') : []
  return {
    schema: SUGGESTION_SCHEMA,
    maxTokens: 512,
    refusalError: "Couldn't suggest tags for this.",
    failureError: 'Failed to suggest tags.',
    logLabel: 'suggest-tags',
    prompt: `Suggest up to 3 short tags that best categorize the skill ${skillSubject(skillName.trim(), body.skillMeaning)} -- broad, reusable categories (e.g. "Technical", "Leadership", "Languages", "Cooking"), not overly specific restatements of the skill name itself.

Pick whichever tags are the best fit, freely inventing new ones as needed -- do not force a fit to an existing tag just to reuse it. For reference, these tags already exist and can be reused if one is a genuinely strong fit:
${existingList.length > 0 ? existingList.join(', ') : '(none yet)'}

It's fine to suggest just one or two tags if that's all that genuinely applies. Use Title Case, 1-3 words per tag.${skillMeaningRule(skillName.trim(), body.skillMeaning)}`,
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing authorization' })
    return
  }

  const user = await verifySupabaseUser(authHeader.slice(7))
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired session' })
    return
  }

  const body = { ...(req.body ?? {}) }

  // What a skill name means, for a learner adding or describing one of their
  // own skills: a meaning, and options when the name could mean more than one
  // thing. Nothing is saved here.
  if (body.operation === 'skill-meaning') {
    const name = clean(body.skillName, 200)
    if (!name) {
      res.status(400).json({ error: 'Missing skillName' })
      return
    }
    if (!(await consumeQuota(user.id, 'ai'))) {
      sendQuotaExceeded(res)
      return
    }
    try {
      const result = await generateSkillMeaning({ name, userId: user.id, language: LANGUAGE_NAMES[body.language] ?? 'English' })
      if (result) res.status(200).json(result)
      else res.status(422).json({ error: "Couldn't say what this skill means. Describe it yourself instead." })
    } catch (err) {
      console.error('skill-meaning error:', err)
      res.status(500).json({ error: 'Failed to describe this skill.' })
    }
    return
  }
  // An operation about one skill reads it with its one stored meaning (see
  // _lib/skillMeaning.js), looked up here from the skill or library entry --
  // never taken from the request, except for tags on a skill still being
  // added, which only suggests tags to the learner adding it.
  const clientMeaning = body.operation ? null : cleanMeaning(body.skillMeaning)
  delete body.skillMeaning
  if (SINGLE_SKILL_OPERATIONS.has(body.operation ?? 'tags') && (body.skillId || body.librarySkillId || body.skill?.id)) {
    try {
      const context = await resolveSkillContext({
        accessToken: authHeader.slice(7),
        admin: supabaseAdmin(),
        userId: user.id,
        skillId: body.skillId ?? body.skill?.id ?? null,
        librarySkillId: body.librarySkillId ?? null,
      })
      body.skillMeaning = context.meaning
    } catch (err) {
      console.error('suggest-tags skill meaning error:', err)
    }
  }
  if (!body.skillMeaning && clientMeaning) body.skillMeaning = clientMeaning
  const request = body.operation === 'skill-goal'
    ? buildGoalDraftRequest(body)
    : body.operation === 'log-activity'
    ? buildActivityDraftRequest(body)
    : body.operation === 'next-step'
    ? buildNextStepRequest(body)
    : body.operation === 'experience-skills'
      ? buildExperienceRecommendationRequest(body)
      : body.operation === 'activity-skills'
        ? buildActivitySkillSuggestionRequest(body)
        : body.operation === 'role-profile-skills'
          ? buildRoleProfileSkillSuggestionRequest(body)
          : buildTagSuggestionRequest(body)
  const feature = body.operation === 'skill-goal'
    ? 'goal_drafting'
    : body.operation === 'log-activity'
      ? 'activity_drafting'
      : body.operation === 'next-step'
      ? 'next_step_suggestions'
      : body.operation === 'experience-skills'
        ? 'experience_skill_recommendations'
        : body.operation === 'activity-skills'
          ? 'activity_skill_suggestions'
          : body.operation === 'role-profile-skills'
            ? 'role_profile_skill_suggestions'
            : 'tag_suggestions'
  if (request.error) {
    res.status(400).json({ error: request.error })
    return
  }

  if (!(await consumeQuota(user.id, 'ai'))) {
    sendQuotaExceeded(res)
    return
  }

  try {
    const response = await createTrackedMessage({
      feature,
      userId: user.id,
      params: {
        model: 'claude-haiku-4-5-20251001',
        max_tokens: request.maxTokens,
        output_config: {
          format: { type: 'json_schema', schema: request.schema },
        },
        messages: [{ role: 'user', content: request.prompt }],
      },
    })

    if (response.stop_reason === 'refusal') {
      res.status(422).json({ error: request.refusalError })
      return
    }

    const textBlock = response.content.find((block) => block.type === 'text')
    const data = JSON.parse(textBlock?.text ?? '{}')
    if (body.operation === 'skill-goal') {
      const draft = normalizeGoalDraft(data, request.today, request.skillNames)
      if (draft) res.status(200).json(draft)
      else res.status(422).json({ error: request.refusalError })
      return
    }
    if (body.operation === 'log-activity') {
      const draft = normalizeActivityDraft(data, request.context)
      if (draft) res.status(200).json(draft)
      else res.status(422).json({ error: request.refusalError })
      return
    }
    if (body.operation === 'next-step') {
      const suggestions = normalizeNextStep(data, request)
      if (suggestions) res.status(200).json(suggestions)
      else res.status(422).json({ error: request.refusalError })
      return
    }
    if (body.operation === 'role-profile-skills') {
      res.status(200).json({ recommendations: normalizeRoleProfileSkillSuggestions(data, request) })
      return
    }
    if (body.operation !== 'experience-skills' && body.operation !== 'activity-skills') {
      res.status(200).json({ tags: (data.tags ?? []).slice(0, 3) })
      return
    }

    const seen = new Set(request.excluded.map((name) => name.toLowerCase()))
    const recommendations = []
    for (const item of data.recommendations ?? []) {
      const name = clean(item?.name, 120)
      const reason = clean(item?.reason, 240)
      const key = name.toLowerCase()
      if (!name || !reason || seen.has(key)) continue
      seen.add(key)
      recommendations.push({ name, reason })
      if (recommendations.length === 3) break
    }
    res.status(200).json({ recommendations })
  } catch (err) {
    console.error(`${request.logLabel} error:`, err)
    res.status(500).json({ error: request.failureError })
  }
}
