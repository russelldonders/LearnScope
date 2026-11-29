import { supabase } from './supabaseClient'
import { generateLevelGuide, isCompleteLevelGuide, LEVEL_GUIDE_AXES } from './levelGuide'

// What a skill means -- "Dutch: the Dutch language: speaking, listening,
// reading and writing" -- is the one line every AI feature reads, so they all
// take the skill in the same sense (see api/_lib/skillMeaning.js). A library
// skill uses the library's shared description; a learner's own custom skill
// keeps its own (skills.description), which they can write or change.
export const MAX_MEANING_LENGTH = 300

// Asks AI what a skill name means. Returns { meaning, ambiguous, options }:
// options (most likely first) when the name could mean different skills.
export async function suggestSkillMeaning(skillName, language) {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Your session has expired. Sign in and try again.')
  const res = await fetch('/api/suggest-tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ operation: 'skill-meaning', skillName, language }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || 'Failed to describe this skill.')
  return body
}

export function cleanMeaningInput(text) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_MEANING_LENGTH).trim()
  return clean || null
}

// Saves a custom skill's meaning (null clears it).
export async function saveSkillMeaning(skillId, meaning) {
  const { error } = await supabase.from('skills').update({ description: cleanMeaningInput(meaning) }).eq('id', skillId)
  if (error) throw error
}

// After a custom skill's meaning changes: writes its level descriptions again
// from the new meaning, replacing the old ones. Returns the new guides by
// column; an axis that couldn't be written keeps its old text.
export async function rewriteLevelGuides(skill) {
  const updates = {}
  for (const axis of LEVEL_GUIDE_AXES) {
    const statements = await generateLevelGuide(axis, skill.name, null, { skillId: skill.id })
    if (isCompleteLevelGuide(statements)) updates[`${axis}_level_guide`] = statements
  }
  if (Object.keys(updates).length) {
    const { error } = await supabase.from('skills').update(updates).eq('id', skill.id)
    if (error) throw error
  }
  return updates
}
