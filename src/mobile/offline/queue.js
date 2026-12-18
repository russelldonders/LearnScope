import { supabase } from '../../lib/supabaseClient'
import { insertStatementSkillLinks } from '../../lib/activitySkillLinks'
import { uploadEvidenceFiles } from '../../lib/skillEvidence'
import { MAX_EVIDENCE_BYTES } from '../../lib/evidenceLimits'
import { buildStatement } from '../../lib/xapiStatement'
import { createManagerTeamSkillAssessment, getManagerTeamSkillDetail, setManagerTeamSkillAssessmentEvidence } from '../../lib/managerTeams'
import { buildGoalMeasurement, entryDurationMinutes, goalEntryVerb, validateEntryInput } from '../../lib/skillGoalProgress'
import { activeGoal, complete, result, verify, version } from './data'
import { valid } from './vault'

export async function enqueue(vault, input, files = []) {
  if (!valid(vault.state.snapshot)) throw Error('Refresh offline access first.')
  if (files.some(file => file.size > MAX_EVIDENCE_BYTES || !file.size)) throw Error('Choose files up to 10 MB each.')
  if (input.goal && validateEntryInput(input.goal, input.reading)) throw Error('Invalid goal entry')
  const refs = []
  for (const file of files) refs.push(await vault.attach(file))
  vault.state.tasks.push({ ...input, id: crypto.randomUUID(), created: new Date().toISOString(), files: refs })
}

async function ownRecord(table, row, matches) {
  const old = await result(supabase.from(table).select('*').eq('id', row.id).eq('user_id', row.user_id).maybeSingle())
  if (!old) {
    await result(supabase.from(table).insert(row).select('id').single())
  } else if (!matches(old)) throw Error('Server record changed')
}

async function submit(uid, vault, task) {
  const user = await verify(uid)
  if (task.kind === 'lesson') return complete(uid, task)
  const skill = task.skill
  let table = 'skill_assessments'
  if (task.kind === 'observation') {
    const detail = await getManagerTeamSkillDetail(task.member, skill)
    if (!task.rating) {
      if (task.uncertain || version(detail) !== task.version) throw Error('Review rating history')
      // RPC generates its own id. Persist the uncertainty BEFORE the request:
      // never repeat the rating if the server response is lost.
      task.uncertain = true
      await vault.commit()
      task.rating = await createManagerTeamSkillAssessment(task.member, skill, task)
      if (!task.rating) throw Error('Missing confirmation')
      task.uncertain = false
      await vault.commit()
    }
  } else {
    const skills = await result(supabase.from('skills').select('id,name,lifecycle_stage')
      .eq('user_id', uid).eq('id', skill).single())
    if (skills.lifecycle_stage === 'archived') throw Error('Skill archived')
    const row = { id: task.id, user_id: uid, skill_id: skill }
    if (task.kind === 'activity' || task.kind === 'goal') {
      table = 'xapi_statements'
      let tracking = {}
      if (task.kind === 'goal') {
        const goal = await activeGoal(uid, task.goal.id)
        const changed = ['skill_id','metric','measure_kind','unit','aggregation'].some(field => goal[field] !== task.goal[field])
        if (changed || validateEntryInput(goal, task.reading)) throw Error('Goal changed')
        const minutes = entryDurationMinutes(goal, task.reading)
        tracking = { measurements: [buildGoalMeasurement(goal, task.reading)],
          durationHours: Math.floor(minutes / 60), durationMinutes: minutes % 60 }
      }
      const statement = buildStatement({ actor: { name: vault.state.snapshot.name, email: user.email },
        verbValue: task.goal ? goalEntryVerb(task.goal) : 'experienced', ...tracking, activityName: task.title, description: task.comments,
        timestamp: task.created, relatedSkills: [skills] })
      statement.id = task.id
      await ownRecord(table, { ...row, statement, recorded_at: statement.timestamp, evidence_url: task.evidenceUrl }, old =>
        old.statement?.id === task.id && old.skill_id === skill &&
        old.statement?.object?.definition?.name?.['en-US'] === task.title)
      await insertStatementSkillLinks(uid, task.id, [skill])
    } else if (task.kind === 'practical') {
      await ownRecord(table, { ...row, axis: 'practical', assessed_at: task.created,
        level: task.level, comments: task.comments, evidence_url: task.evidenceUrl }, old =>
        old.level === task.level && old.skill_id === skill && old.comments === task.comments)
    } else throw Error('Unsupported task')
  }
  if (task.files.length) {
    // Only decrypt one attachment at a time. Preserve its original index
    // in the object path if the connection drops between files.
    const paths = task.uploaded ?? []
    for (let index = paths.length; index < task.files.length; index++) {
      const file = await vault.file(task.files[index])
      await verify(uid)
      const [path] = await uploadEvidenceFiles(uid, skill, task.rating || task.id, [file], index)
      paths.push(path)
      task.uploaded = paths
      await vault.commit()
    }
    await verify(uid)
    if (task.rating) await setManagerTeamSkillAssessmentEvidence(task.rating, paths)
    else await result(supabase.from(table).update({ evidence_paths: paths })
      .eq('id', task.id).eq('user_id', uid).select('id').single())
  }
}

export async function flush(uid, vault, retry = false, send = submit) {
  const state = vault.state
  for (const task of [...state.tasks]) {
    if (!valid(state.snapshot) || task.uncertain || (!retry && task.next > Date.now())) continue
    try {
      await send(uid, vault, task)
      if (task.review) {
        state.reviews = [...(state.reviews || []).filter(r => r.skill !== task.skill),
          { skill: task.skill, title: task.title }]
      }
      state.tasks = state.tasks.filter(t => t.id !== task.id)
    } catch {
      task.attempts = (task.attempts || 0) + 1
      task.next = Date.now() + Math.min(3600000, 15000 * 2 ** Math.min(task.attempts, 8))
    }
    await vault.commit()
  }
}
