import { supabase } from './supabaseClient'
import { buildPeerRatingStatement } from './xapiStatement'

const PENDING_INVITE_KEY = 'ls_pending_invite_code'

// localStorage, not sessionStorage -- the signup path routes through an
// emailed confirmation link, which almost always opens in a new tab (or a
// mail app's in-app browser). sessionStorage doesn't survive that, so the
// invitee would land back on /welcome with no memory of the invite that
// brought them here. Welcome.jsx also gets the code via a ?invite= query
// param on the confirmation redirect itself (see signUp in AuthContext),
// which is the more robust path since it survives even a different
// device/browser than the one signup was started on -- this storage is the
// same-browser fallback for the plain login/Google-OAuth paths.
export function setPendingInviteCode(code) {
  localStorage.setItem(PENDING_INVITE_KEY, code)
}

export function getPendingInviteCode() {
  return localStorage.getItem(PENDING_INVITE_KEY)
}

export function clearPendingInviteCode() {
  localStorage.removeItem(PENDING_INVITE_KEY)
}

// A plan invitation's code is stored with this prefix (a character skill
// invite codes never contain), so signing up or logging in can return to
// the plan invitation rather than the skill invite page.
const PLAN_INVITE_PREFIX = 'plan:'

export function planPendingInviteCode(code) {
  return `${PLAN_INVITE_PREFIX}${code}`
}

// The same for an invitation to connect (see Connect.jsx).
const CONNECT_INVITE_PREFIX = 'connect:'

export function connectPendingInviteCode(code) {
  return `${CONNECT_INVITE_PREFIX}${code}`
}

// Where a stored invite code (from the ?invite= query or localStorage)
// should take someone once they're signed in.
export function pendingInvitePath(pendingCode) {
  if (pendingCode.startsWith(PLAN_INVITE_PREFIX)) {
    return `/plan-invite/${encodeURIComponent(pendingCode.slice(PLAN_INVITE_PREFIX.length))}`
  }
  if (pendingCode.startsWith(CONNECT_INVITE_PREFIX)) {
    return `/connect/${encodeURIComponent(pendingCode.slice(CONNECT_INVITE_PREFIX.length))}`
  }
  return `/rate/${pendingCode}`
}

// Opens WhatsApp (the app on mobile, web/desktop WhatsApp otherwise) with a
// pre-filled message -- just a wa.me deep link, no API key or auth needed.
export function whatsappShareUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

export function isDuplicatePendingInviteError(error) {
  return error?.code === '23505' && error?.message?.includes('connection_invites_unique_pending_idx')
}

export function duplicatePendingInviteMessage(email) {
  return `You already have a pending invite out to ${email} for this skill.`
}

const INVITE_PATHS = { rate: 'rate', recommend: 'recommend', connect: 'connect' }

function inviteUrl(shareCode, inviteType) {
  return `${(import.meta.env.VITE_MOBILE_ORIGIN || window.location.origin)}/${INVITE_PATHS[inviteType] ?? 'rate'}/${shareCode}`
}

// An invitation to connect, not about any skill (connect invites in
// 20261119090000_0320_connect_invites.sql). With an email it's sent to that
// person; without, it's a link to share however the learner likes.
export async function createConnectInvite(email, inviterId) {
  const { data, error } = await supabase
    .from('connection_invites')
    .insert({ skill_id: null, invitee_email: email || null, inviter_id: inviterId, invite_type: 'connect' })
    .select('id, share_code, invite_type')
    .single()
  if (error) throw error
  return { ...data, url: inviteUrl(data.share_code, data.invite_type) }
}

// A shared link works for 14 days (connect_invite_expired, 0320); one is
// reused only while it has at least a week left, so a link handed out from
// the dialog never runs out soon after.
const CONNECT_LINK_REUSE_MS = 7 * 24 * 60 * 60 * 1000

// Reuses a waiting link-only connect invite, as getOrCreateShareLink does for
// a skill, so opening the invite dialog repeatedly doesn't leave a trail.
export async function getOrCreateConnectShareLink(inviterId) {
  const { data: existing, error: selectError } = await supabase
    .from('connection_invites')
    .select('id, share_code, invite_type')
    .eq('inviter_id', inviterId)
    .eq('status', 'pending')
    .eq('invite_type', 'connect')
    .is('invitee_email', null)
    .gt('created_at', new Date(Date.now() - CONNECT_LINK_REUSE_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (selectError) throw selectError
  if (existing) return { ...existing, url: inviteUrl(existing.share_code, existing.invite_type) }
  return createConnectInvite(null, inviterId)
}

export function isDuplicatePendingConnectInviteError(error) {
  return error?.code === '23505' && error?.message?.includes('connection_invites_unique_pending_connect_idx')
}

export async function getConnectInvitePreview(code) {
  const { data, error } = await supabase.rpc('get_connect_invite_preview', { p_code: code })
  if (error) throw error
  return data?.[0] ?? null
}

// Connects the visitor with whoever sent the invite; returns that person's id.
export async function acceptConnectInvite(code) {
  const { data, error } = await supabase.rpc('accept_connect_invite', { p_code: code })
  if (error) throw error
  return data
}

export async function createInvite(skillId, email, inviterId, inviteType = 'rate') {
  const { data, error } = await supabase
    .from('connection_invites')
    .insert({ skill_id: skillId, invitee_email: email || null, inviter_id: inviterId, invite_type: inviteType })
    .select('id, share_code, invite_type')
    .single()
  if (error) throw error
  return { ...data, url: inviteUrl(data.share_code, data.invite_type) }
}

// The general-purpose "share this however you like" link shown as soon as
// the invite modal opens (see InviteRaterModal / RecommendSkillModal), as
// opposed to createInvite, which always mints a new row -- reused here so
// repeatedly opening/closing the modal doesn't leave a trail of unused
// pending invites behind. There's no unique index to lean on for this
// (connection_invites_unique_pending_idx only applies once an email is
// attached), so the dedup happens here.
export async function getOrCreateShareLink(skillId, inviterId, inviteType = 'rate') {
  const { data: existing, error: selectError } = await supabase
    .from('connection_invites')
    .select('id, share_code, invite_type')
    .eq('skill_id', skillId)
    .eq('inviter_id', inviterId)
    .eq('status', 'pending')
    .eq('invite_type', inviteType)
    .is('invitee_email', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (selectError) throw selectError
  if (existing) return { ...existing, url: inviteUrl(existing.share_code, existing.invite_type) }
  return createInvite(skillId, null, inviterId, inviteType)
}

// Shared by the first-send flow (InviteRaterModal / RecommendSkillModal) and
// the resend action on the Connections page so both go through the same
// Resend-backed endpoint. emailType selects which of the two invite emails
// the API sends -- 'invite' (rate) or 'recommend'.
export async function sendInviteEmail({ toEmail, inviterName, skillName, shareUrl, emailType = 'invite' }) {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const res = await fetch('/api/send-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ type: emailType, toEmail, inviterName, skillName, shareUrl }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || 'Failed to send invite email.')
  }
}

export async function getInvitePreview(code) {
  const { data, error } = await supabase.rpc('get_invite_preview', { p_code: code })
  if (error) throw error
  return data?.[0] ?? null
}

export async function acceptInviteAndRate(code, level, comments) {
  const { data, error } = await supabase.rpc('accept_invite_and_rate', {
    p_code: code,
    p_level: level,
    p_comments: comments || '',
  })
  if (error) throw error
  return data
}

// Accepting a recommendation creates a new skill on the invitee's own
// profile (linked to the same shared library entry as the inviter's) rather
// than a rating -- see accept_invite_and_recommend in
// 0095_recommend_skill_invites.sql. Returns the new skill's id.
export async function acceptInviteAndRecommend(code, trackingReason) {
  const { data, error } = await supabase.rpc('accept_invite_and_recommend', {
    p_code: code,
    p_tracking_reason: trackingReason,
  })
  if (error) throw error
  return data
}

// Lets the invitee dismiss a pending invite addressed to their own email --
// see decline_invite in 0096_decline_invite.sql. Needed most for recommend
// invites, which (unlike rating) can fail permanently for a given invitee
// (e.g. a same-named skill already exists), otherwise leaving no way to
// clear it from their pending actions.
export async function declineInvite(code) {
  const { error } = await supabase.rpc('decline_invite', { p_code: code })
  if (error) throw error
}

// Invites addressed to the current user's own email that they haven't
// clicked through yet -- see list_incoming_rate_invites in
// 0061_incoming_rate_invites.sql for why this needs a SECURITY DEFINER RPC
// rather than a plain table select.
export async function listIncomingRateInvites() {
  const { data, error } = await supabase.rpc('list_incoming_rate_invites')
  if (error) throw error
  return (data ?? []).map((invite) => ({ ...invite, url: `${(import.meta.env.VITE_MOBILE_ORIGIN || window.location.origin)}/rate/${invite.share_code}` }))
}

// Same as listIncomingRateInvites but for pending skill recommendations --
// see list_incoming_recommend_invites in 0095_recommend_skill_invites.sql.
export async function listIncomingRecommendInvites() {
  const { data, error } = await supabase.rpc('list_incoming_recommend_invites')
  if (error) throw error
  return (data ?? []).map((invite) => ({
    ...invite,
    url: `${(import.meta.env.VITE_MOBILE_ORIGIN || window.location.origin)}/recommend/${invite.share_code}`,
  }))
}

export async function listSentInvites() {
  const { data, error } = await supabase
    .from('connection_invites')
    .select(
      'id, skill_id, invitee_email, share_code, status, invite_type, created_at, accepted_at, accepted_by, skills(name, category)'
    )
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((invite) => ({
    ...invite,
    url: inviteUrl(invite.share_code, invite.invite_type),
  }))
}

export async function revokeInvite(inviteId) {
  const { error } = await supabase
    .from('connection_invites')
    .update({ status: 'revoked' })
    .eq('id', inviteId)
  if (error) throw error
}

// RLS on skill_peer_ratings returns rows where the current user is either
// the rater or the owner of the rated skill — everything needed to render
// both sides is already snapshotted on the row, so this one fetch covers
// both "ratings I gave" and "ratings I received".
export async function listMyPeerRatings() {
  const { data, error } = await supabase
    .from('skill_peer_ratings')
    .select(
      'id, skill_id, skill_name, skill_category, skill_owner_id, skill_owner_email, rater_id, rater_name, rater_email, level, comments, rated_at'
    )
    .order('rated_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

// The current user's own most-recent rating (level + when) per skill,
// scoped to skillIds -- lets SkillsProfile.jsx pre-select the rating dialog
// to what the rater last gave, rather than always starting mid-scale. No
// explicit rater_id filter needed: skill_peer_ratings' RLS ("Raters can
// view ratings they gave") already scopes an unfiltered select to the
// caller's own given ratings for someone else's skills -- the "skill
// owners can view" policy can never match here since skillIds belongs to
// the profile being viewed, not the caller.
export async function listMyRatingsGivenTo(skillIds) {
  const ids = [...new Set(skillIds)].filter(Boolean)
  if (ids.length === 0) return {}
  const { data, error } = await supabase
    .from('skill_peer_ratings')
    .select('skill_id, level, rated_at')
    .in('skill_id', ids)
    .order('rated_at', { ascending: false })
  if (error) throw error
  const myRatingBySkillId = {}
  for (const row of data ?? []) {
    if (!(row.skill_id in myRatingBySkillId)) {
      myRatingBySkillId[row.skill_id] = { level: row.level, ratedAt: row.rated_at }
    }
  }
  return myRatingBySkillId
}

// The latest rating raterId gave each of ownerId's skills (level + when), by
// the owner's skill id -- on a connection's page, what they rated your own
// version of a skill you share. Only ever called with ownerId = the caller:
// skill_peer_ratings' "skill owners can view" policy is what lets these rows
// back, so the filters just narrow it to the one rater.
export async function listRatingsReceivedFrom(raterId, ownerId) {
  const { data, error } = await supabase
    .from('skill_peer_ratings')
    .select('skill_id, level, rated_at')
    .eq('rater_id', raterId)
    .eq('skill_owner_id', ownerId)
    .order('rated_at', { ascending: false })
  if (error) throw error
  const bySkillId = {}
  for (const row of data ?? []) {
    if (!(row.skill_id in bySkillId)) bySkillId[row.skill_id] = { level: row.level, ratedAt: row.rated_at }
  }
  return bySkillId
}

// Ratings received on the current user's own skills that they haven't seen
// yet -- feeds the bell notification (PendingActionsContext) and the
// "Ratings received" section on Actions.jsx. Scoped explicitly to
// skill_owner_id: skill_peer_ratings' seen_at is only ever set for rows
// where the caller is the owner (see mark_peer_ratings_seen,
// 20260908090000), never for ratings the caller themselves gave someone
// else, so an unscoped `seen_at is null` filter would also return every
// rating this user has ever given.
export async function listUnseenPeerRatings(userId) {
  const { data, error } = await supabase
    .from('skill_peer_ratings')
    .select('id, skill_id, skill_name, rater_id, rater_name, level, comments, rated_at')
    .eq('skill_owner_id', userId)
    .is('seen_at', null)
    .order('rated_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

// Marks every unseen rating received as seen -- see mark_peer_ratings_seen
// (20260908090000). skill_peer_ratings has no update policy for regular
// users, so this always goes through the RPC rather than a direct update.
export async function markPeerRatingsSeen() {
  const { error } = await supabase.rpc('mark_peer_ratings_seen')
  if (error) throw error
}

// Rates a connection's shared skill directly, without an invite code -- only
// works when the skill owner has allow_connection_skill_ratings on (see
// ProfilePrivacy.jsx) and the caller is an actual connection; RLS/authorization
// is enforced server-side in rate_connection_skill (20260907210000). That
// function (20260908090000) also writes the owner's own xAPI copy of this
// rating server-side, since it crosses into the owner's user_id; this then
// writes the rater's own copy client-side, which stays within their own row.
// ownerId tags your own copy with the person you rated, so it also shows on
// their page for both of you; without it (or if tagging is refused) the copy
// is saved untagged as before.
export async function rateConnectionSkill(skill, ownerName, level, comments, ownerId = null) {
  const { data, error } = await supabase.rpc('rate_connection_skill', {
    p_skill_id: skill.id,
    p_level: level,
    p_comments: comments || '',
  })
  if (error) throw error

  // Best-effort: the rating itself (skill_peer_ratings row, owner's own
  // xAPI copy, bell notification) already succeeded above via the RPC --
  // this only adds the rater's own /activity visibility, so a failure here
  // must not surface as a failed rating.
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    const { data: profile } = await supabase.from('profiles').select('full_name').eq('id', user.id).single()
    const statement = buildPeerRatingStatement({
      actor: { name: profile?.full_name, email: user.email },
      ownerName,
      skillName: skill.name,
      level,
      comments,
      skillLibraryId: skill.library_skill_id ?? null,
    })
    const row = { user_id: user.id, statement, recorded_at: statement.timestamp }
    const { error: taggedError } = ownerId
      ? await supabase.from('xapi_statements').insert({ ...row, with_user_id: ownerId, with_kind: 'rated' })
      : { error: true }
    if (taggedError) await supabase.from('xapi_statements').insert(row)
  } catch {
    // Non-fatal -- see comment above.
  }

  return data
}

// The person's true signup date (auth.users.created_at), not duplicated
// onto profiles -- see get_member_since in
// 0103_connection_profile_growth_and_member_since.sql.
export async function getMemberSince(userId) {
  const { data, error } = await supabase.rpc('get_member_since', { p_user_id: userId })
  if (error) throw error
  return data
}

// Recent practical-axis level jumps for one other person, in the same shape
// as Dashboard.jsx's own "recent growth" panel (previousLevel/level/target
// per skill) -- see list_connection_recent_growth in
// 0103_connection_profile_growth_and_member_since.sql for why this needs a
// SECURITY DEFINER RPC rather than the direct skill_assessments/
// skill_targets queries Dashboard uses for the signed-in user's own data.
// A reassessment at the same level isn't growth, so it's left out -- the RPC
// is asked for extra rows so those don't crowd out real changes.
export async function listConnectionRecentGrowth(userId, limit = 5) {
  const { data, error } = await supabase.rpc('list_connection_recent_growth', {
    p_user_id: userId,
    p_limit: limit * 4,
  })
  if (error) throw error
  return (data ?? []).filter((row) => row.level !== row.previous_level).slice(0, limit)
}

export async function getProfileNames(userIds) {
  const ids = [...new Set(userIds)].filter(Boolean)
  if (ids.length === 0) return {}
  const { data, error } = await supabase.from('profiles').select('id, full_name').in('id', ids)
  if (error) throw error
  return Object.fromEntries((data ?? []).map((p) => [p.id, p.full_name]))
}

// Like getProfileNames but also carries the avatar, for surfaces that show a
// person's photo next to their name (e.g. the connections list).
export async function getProfiles(userIds) {
  const ids = [...new Set(userIds)].filter(Boolean)
  if (ids.length === 0) return {}
  const { data, error } = await supabase.from('profiles').select('id, full_name, avatar_url').in('id', ids)
  if (error) throw error
  return Object.fromEntries((data ?? []).map((p) => [p.id, { name: p.full_name, avatarUrl: p.avatar_url }]))
}

// Everyone the user is connected to, from the connections table (see
// 0058_skill_discovery_and_connections.sql) — not just people they have a
// rating history with; a direct connection request that's been accepted
// counts too, even with no peer rating between them yet. Email is still
// enriched from rating history where available (connections formed purely
// via a request have no email snapshot), needed so the invite flow can
// offer "pick an existing connection" instead of retyping an address.
// Ends a connection, from either side (0293). Anything shared because the two
// were connected stops being shared; past ratings and history stay.
export async function disconnectConnection(otherUserId) {
  const { error } = await supabase.rpc('disconnect_connection', { p_other_user_id: otherUserId })
  if (error) throw error
}

export async function listConnections(currentUserId) {
  const { data: rows, error } = await supabase.from('connections').select('user_a_id, user_b_id')
  if (error) throw error
  const otherIds = [
    ...new Set((rows ?? []).map((c) => (c.user_a_id === currentUserId ? c.user_b_id : c.user_a_id))),
  ]
  if (otherIds.length === 0) return []

  const ratings = await listMyPeerRatings()
  const emailById = new Map()
  const fallbackNameById = new Map()
  for (const r of ratings) {
    const gaveRating = r.rater_id === currentUserId
    const otherId = gaveRating ? r.skill_owner_id : r.rater_id
    if (!emailById.has(otherId)) {
      emailById.set(otherId, gaveRating ? r.skill_owner_email : r.rater_email)
      if (!gaveRating) fallbackNameById.set(otherId, r.rater_name)
    }
  }

  const names = await getProfileNames(otherIds)
  return otherIds.map((id) => ({
    id,
    email: emailById.get(id) || null,
    name: names[id] || fallbackNameById.get(id) || emailById.get(id) || 'Someone',
  }))
}

// Skills both users track from the shared library catalog (see
// 0013_skill_library.sql) -- library_skill_id ties a personal skill row to
// the reusable catalog entry, so two people's rows count as "the same
// skill" when they reference the same library_skill_id, not just a matching
// name. RLS on skills only returns a connection's rows when they've made
// that skill visible_on_profile and opted skills_profile_visible on (see
// "Connections can view visible skills profiles", 0051) -- so like
// SkillsProfile.jsx, this only ever counts skills the other person has
// chosen to show, never their private tracking list. Returns, per
// connection, the skills they show -- { libraryId, name, shared } sorted by
// name -- where shared means the learner tracks it too.
export async function getConnectionSkills(userId, otherUserIds) {
  const ids = [...new Set(otherUserIds)].filter((id) => id && id !== userId)
  if (ids.length === 0) return {}

  const [{ data: mine, error: mineError }, { data: theirs, error: theirsError }] = await Promise.all([
    supabase.from('skills').select('library_skill_id, name').eq('user_id', userId).not('library_skill_id', 'is', null),
    supabase.from('skills').select('user_id, library_skill_id, name').in('user_id', ids).not('library_skill_id', 'is', null),
  ])
  if (mineError) throw mineError
  if (theirsError) throw theirsError

  // A shared skill is named as the learner's own is, since the match is on
  // the library entry; otherwise as the first connection named it, so one
  // catalogue skill always reads the same across the page.
  const names = new Map((mine ?? []).map((s) => [s.library_skill_id, s.name]))
  const myLibraryIds = new Set(names.keys())
  for (const row of theirs ?? []) if (!names.has(row.library_skill_id)) names.set(row.library_skill_id, row.name)

  const byConnection = {}
  for (const id of ids) byConnection[id] = new Map()
  for (const row of theirs ?? []) {
    byConnection[row.user_id]?.set(row.library_skill_id, {
      libraryId: row.library_skill_id,
      name: names.get(row.library_skill_id),
      shared: myLibraryIds.has(row.library_skill_id),
    })
  }
  return Object.fromEntries(Object.entries(byConnection).map(([id, skills]) => [
    id,
    [...skills.values()].sort((x, y) => x.name.localeCompare(y.name)),
  ]))
}

// Recent milestones from connections who've opted into activity_feed_visible
// (see ProfilePrivacy.jsx) -- list_connections_activity (0063) re-checks the
// connection and the opt-in itself per row, so this never needs to filter
// client-side. Pass userId to scope this to one connection's activity (see
// 0102_scoped_connection_activity.sql) -- used by SkillsProfile.jsx; omit it
// for the Dashboard's "across all your connections" feed.
export async function listConnectionsActivity(limit = 30, userId = null) {
  const { data, error } = await supabase.rpc('list_connections_activity', {
    p_limit: limit,
    p_user_id: userId,
  })
  if (error) throw error
  return data ?? []
}
