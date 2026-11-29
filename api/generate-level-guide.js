import { verifySupabaseUser } from './_lib/auth.js'
import { consumeQuota, sendQuotaExceeded } from './_lib/quota.js'
import { readableLibrarySkill } from './_lib/skillLibrary.js'
import { resolveSkillContext, skillMeaningRule, skillSubject } from './_lib/skillMeaning.js'
import { supabaseAdmin } from './_lib/supabaseAdmin.js'
import { createTrackedMessage } from './_lib/trackedAnthropic.js'

// Longer names are trimmed rather than rejected: nothing else in the app
// limits a custom skill's name, so rejecting would break the feature for it.
const MAX_SKILL_NAME_LENGTH = 200

const LEVEL_GUIDE_SCHEMA = {
  type: 'object',
  properties: {
    statements: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['statements'],
  additionalProperties: false,
}

// Merges what were previously two near-identical serverless functions
// (generate-knowledge-levels, generate-practical-levels) into one,
// parameterized by axis -- to stay under Vercel's per-deployment
// serverless function cap as the platform-admin console added new
// functions of its own. Same schema, auth, and error handling either way;
// only the prompt differs per axis.
const PROMPTS = {
  knowledge: (skillName, meaning) => `Write 5 short statements describing what a learner's theoretical knowledge and understanding of ${skillSubject(skillName, meaning)} looks like at each of 5 levels, from least to most developed:

1. Unfamiliar -- never studied it
2. Aware -- basic awareness it exists
3. Familiar -- understands the fundamentals
4. Knowledgeable -- solid theoretical grasp
5. Deep understanding -- comprehensive mastery

For each level write one concise, second-person sentence (starting "You...") describing what that level of understanding specifically looks like for "${skillName}" -- not a generic description that could apply to any skill. Focus on what they know/understand in theory, not what they can practically do. Return exactly 5 statements in order from level 1 to level 5.${skillMeaningRule(skillName, meaning)}`,
  practical: (skillName, meaning) => `Write 5 short statements describing what a learner's demonstrated, practical ability at ${skillSubject(skillName, meaning)} looks like at each of 5 levels, from least to most developed:

1. Beginner -- has observed it being done, hasn't tried it themselves
2. Developing -- can attempt it with guidance, supervision, or a reference
3. Capable -- can complete it alone, without needing help
4. Skilled -- confident handling harder or less familiar situations, not just the routine ones
5. Expert -- others turn to them on this; they push quality or improve how it's done

For each level write one concise, second-person sentence (starting "You...") describing what that level of demonstrated, hands-on ability specifically looks like for "${skillName}" -- not a generic description that could apply to any skill. Focus on what they can practically do, not what they understand in theory. Return exactly 5 statements in order from level 1 to level 5.${skillMeaningRule(skillName, meaning)}`,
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
  const { axis, librarySkillId, skillId, regenerate } = req.body ?? {}
  if (!skillName || typeof skillName !== 'string') {
    res.status(400).json({ error: 'Missing skillName' })
    return
  }
  skillName = skillName.slice(0, MAX_SKILL_NAME_LENGTH)
  const buildPrompt = Object.hasOwn(PROMPTS, axis) ? PROMPTS[axis] : null
  if (!buildPrompt) {
    res.status(400).json({ error: 'Missing or invalid axis' })
    return
  }

  // For a library skill the guide is shared by everyone tracking it, so it
  // is generated from the library entry's own name and cached here, server-
  // side -- learners can no longer write shared guide text themselves.
  // A platform admin may replace a library entry's stored text, e.g. after
  // correcting what the skill means; anyone else only ever fills an empty one.
  const guideColumn = `${axis}_level_guide`
  let cacheLibraryId = null
  let replacing = false
  let meaning = null
  try {
    const entry = await readableLibrarySkill(authHeader.slice(7), librarySkillId)
    if (entry) {
      skillName = entry.name
      cacheLibraryId = entry.id
      if (regenerate === true) {
        const { data: isAdmin, error: roleError } = await supabaseAdmin().rpc('is_platform_admin', { check_user_id: user.id })
        if (roleError) throw roleError
        if (!isAdmin) {
          res.status(403).json({ error: 'Platform administrator access required.' })
          return
        }
        replacing = true
      }
      const { data: row, error } = await supabaseAdmin()
        .from('skill_library')
        .select(guideColumn)
        .eq('id', cacheLibraryId)
        .maybeSingle()
      if (error) throw error
      if (!replacing && row?.[guideColumn]?.length === 5) {
        res.status(200).json({ statements: row[guideColumn] })
        return
      }
    }
    // Every prompt about a skill reads it with its one stored meaning.
    const context = await resolveSkillContext({
      accessToken: authHeader.slice(7),
      admin: supabaseAdmin(),
      userId: user.id,
      librarySkillId: cacheLibraryId,
      skillId,
      skillName,
    })
    skillName = context.name || skillName
    meaning = context.meaning
  } catch (err) {
    console.error(`generate-level-guide (${axis}) library lookup error:`, err)
    res.status(500).json({ error: 'Failed to generate level guidance.' })
    return
  }

  if (!(await consumeQuota(user.id, 'ai'))) {
    sendQuotaExceeded(res)
    return
  }

  try {
    const response = await createTrackedMessage({
      feature: 'level_guide_generation',
      userId: user.id,
      params: {
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1024,
        output_config: {
          format: { type: 'json_schema', schema: LEVEL_GUIDE_SCHEMA },
        },
        messages: [{ role: 'user', content: buildPrompt(skillName.trim(), meaning) }],
      },
    })

    if (response.stop_reason === 'refusal') {
      res.status(422).json({ error: "Couldn't generate level guidance for this skill." })
      return
    }

    const textBlock = response.content.find((b) => b.type === 'text')
    const data = JSON.parse(textBlock.text)
    if (cacheLibraryId && data.statements?.length === 5) {
      // Only fills an empty column, so a slower concurrent generation never
      // replaces one that already landed (or an admin's edit) -- and then
      // answers with whatever is stored, so the caller sees the same
      // definitions as everyone else rather than its own losing draft.
      let update = supabaseAdmin()
        .from('skill_library')
        .update({ [guideColumn]: data.statements })
        .eq('id', cacheLibraryId)
      if (!replacing) update = update.is(guideColumn, null)
      const { error } = await update
      if (error) console.error(`generate-level-guide (${axis}) cache error:`, error)
      const { data: stored, error: readError } = await supabaseAdmin()
        .from('skill_library')
        .select(guideColumn)
        .eq('id', cacheLibraryId)
        .maybeSingle()
      if (readError) console.error(`generate-level-guide (${axis}) cache read error:`, readError)
      if (stored?.[guideColumn]?.length === 5) {
        res.status(200).json({ statements: stored[guideColumn] })
        return
      }
    }
    res.status(200).json(data)
  } catch (err) {
    console.error(`generate-level-guide (${axis}) error:`, err)
    res.status(500).json({ error: 'Failed to generate level guidance.' })
  }
}
