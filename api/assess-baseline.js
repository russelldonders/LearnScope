import { verifySupabaseUser } from './_lib/auth.js'
import { consumeQuota, sendQuotaExceeded } from './_lib/quota.js'
import { createTrackedMessage } from './_lib/trackedAnthropic.js'
import { resolveSkillContext, skillMeaningRule, skillSubject } from './_lib/skillMeaning.js'
import { supabaseAdmin } from './_lib/supabaseAdmin.js'

// Longer names are trimmed rather than rejected: nothing else in the app
// limits a custom skill's name, so rejecting would break the feature for it.
const MAX_SKILL_NAME_LENGTH = 200

const ASSESSMENT_SCHEMA = {
  type: 'object',
  properties: {
    level: { type: 'integer' },
    reasoning: { type: 'string' },
  },
  required: ['level', 'reasoning'],
  additionalProperties: false,
}

// Practical axis only -- self-assessment, recorded activity and peer
// ratings are all evidence of what the learner has actually *done*.
// Knowledge (e.g. a quiz score) is deliberately excluded: it belongs to a
// separate axis and must never blend into or raise this practical estimate.
function buildPrompt({ skillName, meaning, selfLevel, selfComments, activities, peerRatings }) {
  const lines = []
  lines.push(`Skill: ${skillSubject(skillName.trim(), meaning)}`)
  lines.push('')
  lines.push(
    'Practical proficiency scale (low to high): Beginner, Developing, Capable, Skilled, Expert.'
  )
  lines.push('')
  lines.push(
    selfLevel
      ? `Self-assessment: the learner rates themself as "${selfLevel}".${selfComments ? ` Their comment: "${selfComments}"` : ''}`
      : 'Self-assessment: none given yet.'
  )
  lines.push('')
  if (Array.isArray(activities) && activities.length > 0) {
    lines.push(`Recorded activities (${activities.length}):`)
    activities
      .slice(0, 10)
      .forEach((e) => lines.push(`- ${e.verb} "${e.activity}"${e.description ? `: ${e.description}` : ''} (${e.date})`))
  } else {
    lines.push('Recorded activities: none.')
  }
  lines.push('')
  if (Array.isArray(peerRatings) && peerRatings.length > 0) {
    lines.push(
      `Peer ratings (${peerRatings.length}), each with a credibility weight -- weight this rater's opinion in your judgement roughly proportional to the weight value, higher weight means give it more influence:`
    )
    peerRatings.slice(0, 15).forEach((r) => {
      const trackNote = r.raterTracksThisSkill
        ? ` This rater also tracks this same skill themselves and is at the "${r.raterOwnStage}" stage of their own development, which is why their weight is higher.`
        : ''
      lines.push(`- Rated "${r.level}" (weight ${r.weight}x).${r.comments ? ` Comment: "${r.comments}"` : ''}${trackNote}`)
    })
  } else {
    lines.push('Peer ratings: none.')
  }

  return `You are helping a learner establish a baseline *practical* proficiency level for a skill they are tracking, by synthesizing several inputs into a single best-estimate level. Practical proficiency is what someone can reliably do, not what they know in theory -- do not treat familiarity or understanding as proof of practical capability.

${lines.join('\n')}

Weigh all the available evidence -- self-assessment, recorded activity, and peer ratings (using the given weights) -- to propose a single overall level from this scale: 1=Beginner, 2=Developing, 3=Capable, 4=Skilled, 5=Expert. A single demonstration is weaker evidence than repeated or varied application -- weigh repetition and variety of context accordingly. If little or no evidence is available, default toward a conservative (lower) estimate rather than guessing high. Return the level as an integer 1-5, and a short 2-4 sentence explanation of how you weighed the inputs.${skillMeaningRule(skillName.trim(), meaning)}`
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

  let { skillName } = req.body ?? {}
  const { skillId, selfLevel, selfComments, activities, peerRatings } = req.body ?? {}
  if (!skillName || typeof skillName !== 'string') {
    res.status(400).json({ error: 'Missing skillName' })
    return
  }
  skillName = skillName.slice(0, MAX_SKILL_NAME_LENGTH)

  // What the skill means, as every other AI feature reads it.
  let meaning = null
  try {
    const context = await resolveSkillContext({
      accessToken: authHeader.slice(7),
      admin: supabaseAdmin(),
      userId: user.id,
      skillId,
      skillName,
    })
    skillName = context.name || skillName
    meaning = context.meaning
  } catch (err) {
    console.error('assess-baseline skill meaning error:', err)
  }

  // Free text from the learner is trimmed rather than rejected (the comment
  // box has no limit) -- it only bounds what gets sent to the model.
  const prompt = buildPrompt({
    skillName,
    meaning,
    selfLevel,
    selfComments: typeof selfComments === 'string' ? selfComments.slice(0, 4000) : null,
    activities,
    peerRatings,
  })

  if (!(await consumeQuota(user.id, 'ai'))) {
    sendQuotaExceeded(res)
    return
  }

  try {
    const response = await createTrackedMessage({
      feature: 'baseline_assessment',
      userId: user.id,
      params: {
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1024,
        output_config: {
          format: { type: 'json_schema', schema: ASSESSMENT_SCHEMA },
        },
        messages: [{ role: 'user', content: prompt }],
      },
    })

    if (response.stop_reason === 'refusal') {
      res.status(422).json({ error: "Couldn't assess a baseline for this skill." })
      return
    }

    const textBlock = response.content.find((b) => b.type === 'text')
    const data = JSON.parse(textBlock.text)
    const level = Math.min(5, Math.max(1, Math.round(Number(data.level) || 1)))
    res.status(200).json({ level, reasoning: data.reasoning })
  } catch (err) {
    console.error('assess-baseline error:', err)
    res.status(500).json({ error: 'Failed to assess baseline.' })
  }
}
