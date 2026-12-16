import { supabase } from './supabaseClient'
import { listIncomingRateInvites } from './connections'

// Whether the People link is worth showing yet (Skills and Learning always
// show, see AppHeader). Connections counts
// as "something behind it" the moment there's an accepted connection or any
// pending request/invite in either direction, not just accepted connections,
// since a request the learner still needs to act on is exactly the kind of
// thing this tab exists to surface.
export async function getNavVisibility(userId) {
  const [
    { count: connectionsCount },
    { count: pendingRequestCount },
    rateInvites,
  ] = await Promise.all([
    supabase
      .from('connections')
      .select('user_a_id', { count: 'exact', head: true })
      .or(`user_a_id.eq.${userId},user_b_id.eq.${userId}`),
    supabase
      .from('connection_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .or(`requester_id.eq.${userId},recipient_id.eq.${userId}`),
    listIncomingRateInvites(),
  ])
  return {
    hasConnectionsActivity: (connectionsCount ?? 0) > 0 || (pendingRequestCount ?? 0) > 0 || rateInvites.length > 0,
  }
}
