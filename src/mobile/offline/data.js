import { supabase } from '../../lib/supabaseClient'
import { listCourseResources, contentFileUrl, markContentComplete } from '../../lib/courseContent'
import { pageHasScoredTest, normalisePageDocument, PANEL_BLOCKS } from '../../lib/pageBuilder'
import { getManagerTeamSkillDetail } from '../../lib/managerTeams'

export async function result(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

export async function verify(uid) {
  const { data, error } = await supabase.auth.getUser()
  if (error || !uid || data?.user?.id !== uid) throw Error('Verify your account online.')
  return data.user
}

const goalFields = 'id,skill_id,title,metric,measure_kind,unit,aggregation,target_value,target_date,skills!inner(user_id,name)'
export async function activeGoal(uid, id) {
  return result(supabase.from('skill_goals').select(goalFields).eq('skills.user_id', uid)
    .eq('status', 'active').eq('id', id).single())
}

export async function snapshot(uid) {
  await verify(uid)
  const own = (table, fields) => supabase.from(table).select(fields).eq('user_id', uid)
  const [profile, skills, goals, timeline, courses, recent, assessments] = await Promise.all([
    result(supabase.rpc('get_my_profile').select('first_name,last_name').single()),
    result(own('skills', 'id,name,level,knowledge_level,lifecycle_stage,next_checkin_date').order('name')),
    result(supabase.from('skill_goals').select(goalFields)
      .eq('skills.user_id', uid).eq('status', 'active')),
    result(own('experience', 'id,title,start_date,end_date').order('start_date', { ascending: false })),
    result(own('courses', 'id,name,catalogue_course_id,completed_date').is('status', null)),
    result(own('xapi_statements', 'id,recorded_at,statement').order('recorded_at', { ascending: false }).limit(30)),
    result(own('skill_assessments', 'skill_id,level,assessed_at').eq('axis', 'practical').order('assessed_at', { ascending: false })),
  ])
  const latest = new Map()
  for (const row of assessments) if (!latest.has(row.skill_id)) latest.set(row.skill_id, row.level)
  return {
    verified: Date.now(), name: [profile.first_name, profile.last_name].filter(Boolean).join(' '),
    skills: skills.filter(s => s.lifecycle_stage !== 'archived').map(s => ({ ...s, level: s.level ?? latest.get(s.id) })),
    goals, timeline, courses,
    recent: recent.map(row => ({ id: row.id, date: row.recorded_at,
      title: row.statement?.object?.definition?.name?.['en-US'] })).filter(row => row.title),
  }
}

export function version(detail) {
  return JSON.stringify([detail.level, detail.knowledge_level, detail.assessments.map(a => a.id).sort()])
}

export async function refresh(uid, state) {
  const next = await snapshot(uid)
  const people = []
  for (const person of state.people) {
    try {
      const detail = await getManagerTeamSkillDetail(person.member, person.skill)
      people.push({ ...person, version: version(detail) })
    } catch (err) {
      if (err.code !== 'P0001' && err.code !== '42501') throw err
    }
  }
  state.people = people
  // A course can stay assigned after a lesson is removed or becomes scored.
  const catalogues = new Map()
  const kept = []
  for (const lesson of state.lessons) {
    if (!next.courses.some(c => c.id === lesson.course && c.catalogue_course_id === lesson.catalogue)) continue
    if (!catalogues.has(lesson.catalogue)) catalogues.set(lesson.catalogue, await listCourseResources(lesson.catalogue))
    const item = catalogues.get(lesson.catalogue).find(i => i.id === lesson.id)
    if (eligible(item) && await fingerprint(item) === lesson.hash) kept.push(lesson)
  }
  state.lessons = kept
  await verify(uid)
  state.reviews = (state.reviews || []).filter(r => next.skills.some(s => s.id === r.skill))
  state.snapshot = next
}

export function eligible(item) {
  if (!item?.id) return false
  if (item.type === 'page') {
    const blocks = normalisePageDocument(item.page_content).blocks
    return blocks.length > 0 && !pageHasScoredTest(item.page_content) &&
      !blocks.some(b => PANEL_BLOCKS[b.type] || ['image','video','test_question'].includes(b.type))
  }
  if (!item.storage_path || item.video_edit) return false
  return ['file','video','screen_recording'].includes(item.type) && /\.(mp4|webm|png|jpg|jpeg|pdf)$/i.test(item.storage_path)
}

export async function fingerprint(item) {
  const raw = JSON.stringify([item.id, item.type, item.title, item.updated_at, item.storage_path, item.page_content])
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))).join('-')
}

export async function download(vault, course, item) {
  if (!eligible(item)) throw Error('This lesson requires a connection.')
  const lesson = { course: course.id, catalogue: course.catalogue_course_id, id: item.id,
    title: item.title || course.name, hash: await fingerprint(item) }
  if (item.type === 'page') lesson.page = item.page_content
  else {
    const url = new URL(contentFileUrl(item))
    if (url.origin !== import.meta.env.VITE_MOBILE_ORIGIN || !url.pathname.startsWith('/course-content/')) throw Error('Invalid lesson')
    const response = await fetch(url, { redirect: 'error', credentials: 'omit' })
    const max = 25 * 1024 * 1024
    if (!response.ok || !response.headers.get('content-length') || Number(response.headers.get('content-length')) > max) throw Error('Download unavailable or too large.')
    const blob = await response.blob()
    if (!blob.size || blob.size > max || !/^(video\/(mp4|webm)|image\/(png|jpeg)|application\/pdf)$/.test(blob.type)) throw Error('Unsupported file')
    lesson.media = await vault.attach(new File([blob], item.title || 'Lesson', { type: blob.type }))
  }
  const state = vault.state
  state.lessons = state.lessons.filter(l => l.id !== lesson.id || l.course !== lesson.course).concat(lesson)
}

export async function complete(uid, task) {
  const course = await result(supabase.from('courses').select('catalogue_course_id').eq('id', task.course)
    .eq('user_id', uid).is('status', null).single())
  const current = (await listCourseResources(course.catalogue_course_id)).find(i => i.id === task.resource)
  if (!eligible(current) || await fingerprint(current) !== task.hash) throw Error('Lesson changed')
  await markContentComplete(task.resource, uid)
}
