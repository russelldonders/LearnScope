import { supabase } from './supabaseClient'
import { computeGoalProgress, goalDueOn, localDateString } from './skillGoalProgress'
import { listActiveGoalsWithActivities } from './skillGoals'
import { saveActivity } from './activitySkillLinks'
import { deleteActivity } from './activityEdits'
import { buildStatement } from './xapiStatement'

// Plans (20261116100000_0295_learner_plans.sql) are shared (0303): their
// owners -- whoever created the plan, and anyone they've made an owner --
// edit them and invite people; followers work through them. Ordered sections
// of items each point at a record (a course, skill, goal or resource) of
// whoever added it, or are a free-text step.
//
// Plans are read through get_my_learner_plans, which gives every item as the
// viewer sees it: their own linked course, skill and goal in place of the
// owner's, and their own ticks. Each plan carries my_role ('owner' |
// 'follower') and is_creator; each item is_author, and needs_link when it
// points at someone else's record the viewer hasn't added to their own yet
// (source_title says what it is meanwhile). Progress is worked out in
// planProgress.js from those records, exactly as before.
//
// Each plan also carries my_joined_on: the day the viewer joined it, which
// a plan timed as a period from each person's start counts from
// (planTimeframe in planProgress.js). Members can always see their own row.
async function readMyPlans(planId = null) {
  const { data: { session } } = await supabase.auth.getSession()
  let memberships = supabase.from('learner_plan_members').select('plan_id, joined_at').eq('user_id', session?.user?.id)
  if (planId) memberships = memberships.eq('plan_id', planId)
  const [plans, members] = await Promise.all([
    supabase.rpc('get_my_learner_plans', { p_plan_id: planId }),
    memberships,
  ])
  if (plans.error) throw plans.error
  if (members.error) throw members.error
  const joinedOn = new Map((members.data ?? []).map((row) => [row.plan_id, row.joined_at ? localDateString(new Date(row.joined_at)) : null]))
  return (plans.data ?? []).map((plan) => ({ ...plan, my_joined_on: joinedOn.get(plan.id) ?? null }))
}

export async function listPlans() {
  return readMyPlans()
}

export async function getPlan(planId) {
  return (await readMyPlans(planId))[0] ?? null
}

// Adds the viewer's own records for every item that needs one (items added
// since they joined). Resolves to how many were added.
export async function linkPlanItemsForMe(planId) {
  const { data, error } = await supabase.rpc('link_learner_plan_items_for_me', { p_plan_id: planId })
  if (error) throw error
  return data
}

// Anyone but the creator can leave a plan. Their own records, and the
// activities their ticks recorded, stay theirs.
export async function leavePlan(planId) {
  const { error } = await supabase.rpc('leave_learner_plan', { p_plan_id: planId })
  if (error) throw error
}

// An owner takes someone else off the plan (never its creator). Their own
// records stay theirs; items they added stop pointing at them.
export async function removePlanMember(planId, userId) {
  const { error } = await supabase.rpc('remove_learner_plan_member', { p_plan_id: planId, p_user_id: userId })
  if (error) throw error
}

// An owner makes someone on the plan an owner ('owner') or a follower.
export async function setPlanMemberRole(planId, userId, role) {
  const { error } = await supabase.rpc('set_learner_plan_member_role', { p_plan_id: planId, p_user_id: userId, p_role: role })
  if (error) throw error
}

export async function inviteConnectionsToPlan(planId, recipientIds) {
  const { data, error } = await supabase.rpc('invite_connections_to_learner_plan', {
    p_plan_id: planId,
    p_recipient_ids: recipientIds,
  })
  if (error) throw error
  return data ?? []
}

// For owners: everyone on the plan (user_id, name, role, is_creator, via,
// joined_at and their progress; status 'member') and every invitation not
// matched by someone on it (status 'pending' | 'declined' | 'revoked', or
// 'left' for someone who joined and left).
export async function listPlanMembers(planId) {
  const { data, error } = await supabase.rpc('list_learner_plan_members', { p_plan_id: planId })
  if (error) throw error
  return data ?? []
}

// Each member's progress on a plan (only done / total) is shared with its
// owners. It's worked out here, from the member's own records, so each time
// a page works it out it records it. Resolves to the set of these plans the
// viewer follows, whose progress is therefore shared with someone else.
export async function recordPlanProgress(entries) {
  if (entries.length === 0) return new Set()
  const { data, error } = await supabase.rpc('record_learner_plan_progress', {
    p_progress: entries.map(({ planId, done, total, items }) => ({ plan_id: planId, done, total, ...(items ? { items } : {}) })),
  })
  if (error) throw error
  return new Set((data ?? []).map((row) => (typeof row === 'string' ? row : row.record_learner_plan_progress)))
}

// Inviting by link or email (see 0302): anyone who accepts follows the plan,
// connection or not. The share link is reusable until replaced; each
// emailed invitation has its own single-use link.
export function planInviteUrl(code) {
  return `${(import.meta.env.VITE_MOBILE_ORIGIN || window.location.origin)}/plan-invite/${code}`
}

export async function getPlanShareLink(planId) {
  const { data, error } = await supabase.rpc('get_learner_plan_share_link', { p_plan_id: planId })
  if (error) throw error
  return planInviteUrl(data)
}

// A new link in place of the old one, which stops letting people join.
export async function replacePlanShareLink(planId) {
  const { data, error } = await supabase.rpc('replace_learner_plan_share_link', { p_plan_id: planId })
  if (error) throw error
  return planInviteUrl(data)
}

// Creates (or reuses) one invitation per address and emails each its link.
// Resolves to { email, ok, error } per address, so one failure doesn't hide
// the rest.
export async function inviteEmailsToPlan(planId, planTitle, emails) {
  const { data, error } = await supabase.rpc('invite_emails_to_learner_plan', {
    p_plan_id: planId,
    p_emails: emails,
  })
  if (error) throw error
  const { data: { session } } = await supabase.auth.getSession()
  return Promise.all((data ?? []).map(async (row) => {
    try {
      const res = await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ type: 'plan_invite', toEmail: row.email, skillName: planTitle, shareUrl: planInviteUrl(row.share_code) }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to send invite email.')
      }
      return { email: row.email, ok: true }
    } catch (err) {
      return { email: row.email, ok: false, error: err.message }
    }
  }))
}

// What an invitation link is for, before signing in: kind ('link' |
// 'email'), status ('open' | 'used' | 'revoked' | 'own_plan' | 'joined'),
// the plan's title, description and size, who shared it, and the caller's
// copy if they've already joined. Null for an unknown code.
export async function getPlanInvitePreview(code) {
  const { data, error } = await supabase.rpc('get_learner_plan_invite_preview', { p_code: code })
  if (error) throw error
  return data?.[0] ?? null
}

// The owner withdraws an invitation still waiting, so it can't be accepted.
export async function withdrawPlanInvitation(invitationId) {
  const { error } = await supabase.rpc('withdraw_learner_plan_invitation', { p_invitation_id: invitationId })
  if (error) throw error
}

// Joins the plan as a follower: resolves to the plan's id.
export async function acceptPlanInvite(code) {
  const { data, error } = await supabase.rpc('accept_learner_plan_invite', { p_code: code })
  if (error) throw error
  return data
}

export async function listIncomingPlanInvitations() {
  const { data, error } = await supabase.rpc('list_incoming_learner_plan_invitations')
  if (error) throw error
  return data ?? []
}

export async function respondToPlanInvitation(invitationId, accept) {
  const { data, error } = await supabase.rpc('respond_to_learner_plan_invitation', {
    p_invitation_id: invitationId,
    p_accept: accept,
  })
  if (error) throw error
  return data
}

// What planItemStatus needs beyond the items themselves: the learner's goals
// (to follow a replaced goal to its successor) and progress on the active
// ones, worked out exactly as on the dashboard. Skill targets live on their
// plan items and are deliberately separate from the learner's own targets.
export async function loadPlanContext(userId, items) {
  const needsGoals = items.some((i) => i.skill_goal_id)
  const [goals, activeGoals] = await Promise.all([
    needsGoals
      ? supabase.from('skill_goals').select('id, title, status, replaces_goal_id, skill_id, skills!inner(user_id)').eq('skills.user_id', userId)
      : Promise.resolve({ data: [] }),
    needsGoals ? listActiveGoalsWithActivities(userId) : Promise.resolve([]),
  ])
  if (goals.error) throw goals.error

  const goalsById = new Map((goals.data ?? []).map((goal) => [goal.id, goal]))
  const replacedBy = new Map()
  for (const goal of goals.data ?? []) if (goal.replaces_goal_id) replacedBy.set(goal.replaces_goal_id, goal.id)
  // Each active goal as its tile needs it (as on Home), so a plan can show the
  // goal itself rather than sending the learner to its skill's page.
  const goalItemsById = new Map(activeGoals.map((item) => {
    const progress = computeGoalProgress(item.goal, item.statements)
    return [item.goal.id, { ...item, progress, nextLog: goalDueOn(item.goal, progress) }]
  }))
  const goalProgressById = new Map([...goalItemsById].map(([id, item]) => [id, item.progress]))

  return { goalsById, replacedBy, goalProgressById, goalItemsById, today: localDateString() }
}

// The learner's records that can go into a plan.
export async function listPlannableRecords(userId) {
  const [courses, skills, goals, resources] = await Promise.all([
    supabase.from('courses').select('id, name, provider, status, completed_date').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('skills').select('id, name, library_skill_id').eq('user_id', userId).or('lifecycle_stage.is.null,lifecycle_stage.neq.archived').order('name'),
    supabase.from('skill_goals').select('id, title, status, skill_id, skills!inner(name, user_id)').eq('skills.user_id', userId).in('status', ['active', 'achieved']).order('created_at', { ascending: false }),
    supabase.from('skill_resources').select('id, title, kind, skill_id').eq('user_id', userId).order('created_at', { ascending: false }),
  ])
  for (const result of [courses, skills, goals, resources]) if (result.error) throw result.error
  return {
    course: courses.data ?? [],
    skill: skills.data ?? [],
    skill_goal: (goals.data ?? []).map(({ skills: skill, ...goal }) => ({ ...goal, skill_name: skill?.name ?? null })),
    skill_resource: resources.data ?? [],
  }
}

const blankToNull = (value) => (typeof value === 'string' ? value.trim() || null : value ?? null)

export const PLAN_DURATION_UNITS = ['days', 'weeks', 'months']

// A plan's timeframe: a fixed end date, or (durationAmount and
// durationUnit) a period from when each person starts -- one or the other.
function timeframeColumns({ startsOn, targetOn, durationAmount, durationUnit }) {
  const amount = Number(durationAmount)
  const isPeriod = Number.isInteger(amount) && amount > 0 && PLAN_DURATION_UNITS.includes(durationUnit)
  return {
    starts_on: startsOn || null,
    target_on: isPeriod ? null : targetOn || null,
    duration_amount: isPeriod ? amount : null,
    duration_unit: isPeriod ? durationUnit : null,
  }
}

export async function createPlan(userId, { title, description, ...timeframe }) {
  const { data, error } = await supabase
    .from('learner_plans')
    .insert({
      user_id: userId,
      title: title.trim(),
      description: blankToNull(description),
      ...timeframeColumns(timeframe),
    })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

export async function updatePlan(planId, { title, description, ...timeframe }) {
  const { error } = await supabase
    .from('learner_plans')
    .update({ title: title.trim(), description: blankToNull(description), ...timeframeColumns(timeframe) })
    .eq('id', planId)
  if (error) throw error
}

// Completing records the day; reopening clears it.
export async function setPlanStatus(planId, status) {
  const { error } = await supabase
    .from('learner_plans')
    .update({ status, completed_on: status === 'completed' ? localDateString() : null })
    .eq('id', planId)
  if (error) throw error
}

// A plan in preparation becomes ready to use. Without a start date, it
// starts today, so its timeframe and pace have something to go by.
export async function startPlan(plan) {
  const changes = { status: 'active', completed_on: null }
  const today = localDateString()
  if (!plan.starts_on && (!plan.target_on || plan.target_on >= today)) changes.starts_on = today
  const { error } = await supabase.from('learner_plans').update(changes).eq('id', plan.id)
  if (error) throw error
}

// Removes the plan and its sections and items, never the records they point at.
export async function deletePlan(planId) {
  const { error } = await supabase.from('learner_plans').delete().eq('id', planId)
  if (error) throw error
}

export async function addSection(planId, { title, targetOn, position }) {
  const { error } = await supabase
    .from('learner_plan_sections')
    .insert({ plan_id: planId, title: title.trim(), target_on: targetOn || null, position })
  if (error) throw error
}

export async function updateSection(sectionId, { title, targetOn }) {
  const { error } = await supabase
    .from('learner_plan_sections')
    .update({ title: title.trim(), target_on: targetOn || null })
    .eq('id', sectionId)
  if (error) throw error
}

// Its items move to the top of the plan rather than being removed.
export async function deleteSection(sectionId) {
  const { error } = await supabase.from('learner_plan_sections').delete().eq('id', sectionId)
  if (error) throw error
}

const REFERENCE_COLUMN = {
  course: 'course_id',
  skill: 'skill_id',
  skill_goal: 'skill_goal_id',
  skill_resource: 'skill_resource_id',
}

// Who on a shared plan sees a resource on it (0304): only whoever added it,
// all owners, or everyone on the plan. Other items are always for everyone.
export const PLAN_RESOURCE_VISIBILITIES = ['private', 'owners', 'members']

export async function addItem(planId, { itemType, recordId, stepTitle, stepSkillId, sectionId, note, targetOn, position, planKnowledgeLevel, planPracticalLevel, visibility }) {
  const row = {
    plan_id: planId,
    section_id: sectionId || null,
    item_type: itemType,
    note: blankToNull(note),
    target_on: targetOn || null,
    position,
  }
  if (itemType === 'step') {
    row.step_title = stepTitle.trim()
    row.step_skill_id = stepSkillId || null
  } else {
    row[REFERENCE_COLUMN[itemType]] = recordId
  }
  if (itemType === 'skill_resource') {
    row.visibility = PLAN_RESOURCE_VISIBILITIES.includes(visibility) ? visibility : 'members'
  }
  if (itemType === 'skill') {
    row.plan_knowledge_level = planKnowledgeLevel ? Number(planKnowledgeLevel) : null
    row.plan_practical_level = planPracticalLevel ? Number(planPracticalLevel) : null
    // Skills are shown in their own plan-wide section, never inside an
    // activity section even if an older caller sends one.
    row.section_id = null
  }
  const { error } = await supabase.from('learner_plan_items').insert(row)
  if (error) throw error
}

export async function updateItem(itemId, { note, targetOn, sectionId, stepTitle, stepSkillId, planKnowledgeLevel, planPracticalLevel, visibility }) {
  const changes = { note: blankToNull(note), target_on: targetOn || null, section_id: sectionId || null }
  if (visibility !== undefined && PLAN_RESOURCE_VISIBILITIES.includes(visibility)) changes.visibility = visibility
  if (stepTitle !== undefined) changes.step_title = stepTitle.trim()
  if (stepSkillId !== undefined) changes.step_skill_id = stepSkillId || null
  if (planKnowledgeLevel !== undefined) changes.plan_knowledge_level = planKnowledgeLevel ? Number(planKnowledgeLevel) : null
  if (planPracticalLevel !== undefined) changes.plan_practical_level = planPracticalLevel ? Number(planPracticalLevel) : null
  if (planKnowledgeLevel !== undefined || planPracticalLevel !== undefined) changes.section_id = null
  const { error } = await supabase.from('learner_plan_items').update(changes).eq('id', itemId)
  if (error) throw error
}

// What a ticked item records: its title, and the skill it's linked to (a
// step's chosen skill, or the skill a resource belongs to).
function itemActivity(item) {
  if (item.item_type === 'step') {
    return { name: item.step_title, skill: item.step_skill ?? null }
  }
  const resource = item.skill_resources
  return { name: resource?.title, skill: resource?.skills ?? null }
}

// The activity a tick recorded, still as recorded: the one the item points
// at, under the same name, with nothing added since (a description, a
// duration or measurements, evidence). Only then does unticking take it
// away. The activity is an ordinary one -- the learner can edit it like any
// other -- so a change they've made is what keeps it.
export function isUneditedPlanActivity(row, item) {
  const definition = row?.statement?.object?.definition
  return Boolean(
    row
    && item.completion_statement_id
    && row.id === item.completion_statement_id
    && definition?.name?.['en-US'] === itemActivity(item).name
    && !definition?.description
    && !row.statement.result
    && !(row.evidence_paths?.length)
    && !row.evidence_url,
  )
}

// A done item's recorded activity, to see whether it carries anything the
// learner added (a comment or evidence) before unticking it.
export async function getItemActivity(item) {
  if (!item.completion_statement_id) return null
  const { data, error } = await supabase
    .from('xapi_statements')
    .select('id, statement, evidence_paths, evidence_url')
    .eq('id', item.completion_statement_id)
    .maybeSingle()
  if (error) throw error
  return data
}

// Whether an activity holds something the learner wrote or attached.
export function activityHasLearnerContent(row) {
  return Boolean(
    row?.statement?.object?.definition?.description
    || row?.evidence_paths?.length
    || row?.evidence_url,
  )
}

// Ticking a step or resource (each member's own tick, 0303) records it as an
// activity in the learner's activity log, through saveActivity like every other activity, and links
// the item to it. A step can be marked done on an earlier day, with a
// comment (the activity's description) and evidence (a link and files).
//
// Unticking clears the tick and, by default, removes that activity unless
// it has anything of the learner's in it. removeActivity true or false
// overrides that, for when the learner has been asked.
// plan ({ id, title }) is recorded on the activity, so it can lead back to
// the step wherever it shows.
export async function setItemDone(item, done, { userId, actor, plan = null, completedOn = null, comment = '', evidence = null, removeActivity } = {}) {
  if (done) {
    // Already ticked (a second click, or another tab): nothing to record.
    if (item.completion_statement_id || item.completed_on) return
    const day = completedOn || localDateString()
    const { name, skill } = itemActivity(item)
    const statement = buildStatement({
      actor,
      verbValue: 'completed',
      activityName: name,
      description: comment?.trim() || undefined,
      // Midday on the day, so it stays on that day wherever it's read.
      timestamp: day === localDateString() ? new Date().toISOString() : new Date(`${day}T12:00:00`).toISOString(),
      relatedSkills: skill ? [{ id: skill.id, name: skill.name }] : [],
      relatedPlan: plan ? { id: plan.id, title: plan.title, itemId: item.id } : undefined,
    })
    const hasEvidence = Boolean(evidence?.evidenceUrl?.trim() || evidence?.files?.length)
    const row = await saveActivity({
      userId,
      statement,
      evidence: hasEvidence ? { evidenceUrl: evidence.evidenceUrl?.trim() || null, files: evidence.files ?? [] } : null,
      skillIds: skill ? [skill.id] : [],
    })
    const { error } = await supabase
      .from('learner_plan_item_progress')
      .insert({ item_id: item.id, user_id: userId, completed_on: day, completion_statement_id: row.id })
    if (error) {
      // Don't leave an activity behind for a tick that didn't save.
      await deleteActivity(row).catch(() => {})
      throw error
    }
    return
  }

  // The activity first: if removing it fails, the item stays ticked and the
  // learner sees why, rather than a stray activity being left behind.
  if (item.completion_statement_id && removeActivity !== false) {
    const row = await getItemActivity(item)
    // Only ever the activity this item recorded.
    const isItsActivity = row && row.id === item.completion_statement_id
    if (removeActivity === true ? isItsActivity : isUneditedPlanActivity(row, item)) await deleteActivity(row)
  }
  const { error } = await supabase
    .from('learner_plan_item_progress')
    .delete()
    .eq('item_id', item.id)
    .eq('user_id', userId)
  if (error) throw error
}

// Takes the item off the plan; its record stays where it is.
export async function removeItem(itemId) {
  const { error } = await supabase.from('learner_plan_items').delete().eq('id', itemId)
  if (error) throw error
}

// Saves a new order: rows are { id, position } in the order wanted. One call
// per reorder (reorder_learner_plan_sections / _items, run 0312) -- all rows
// move or none do, instead of one update request per row.
const REORDER_FUNCTIONS = {
  learner_plan_sections: ['reorder_learner_plan_sections', 'p_section_ids'],
  learner_plan_items: ['reorder_learner_plan_items', 'p_item_ids'],
}

export async function savePositions(table, rows) {
  const reorder = REORDER_FUNCTIONS[table]
  if (!reorder) throw new Error(`Can't reorder ${table}.`)
  const [fn, param] = reorder
  const ordered = [...rows].sort((x, y) => x.position - y.position).map((row) => row.id)
  const { error } = await supabase.rpc(fn, { [param]: ordered })
  if (error) throw error
}

// The learner's name, for the activities their ticks record (xAPI actor).
export async function getActorName(userId) {
  const { data } = await supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle()
  return data?.full_name ?? ''
}
