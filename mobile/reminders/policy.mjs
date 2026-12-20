import { computeGoalProgress, goalDueOn, isLimitGoal } from '../../src/lib/skillGoalProgress.js'

export function needsLog({ today, items }) {
  const now = new Date(today + 'T12:00:00')
  return items.some(({ goal, rows }) => {
    if (goal.status !== 'active' || goal.started_on > today || isLimitGoal(goal)) return false
    const progress = computeGoalProgress(goal, (rows ?? []).map(row => ({
      ...row, recorded_at: row.recorded_at + 'T12:00:00',
    })), now)
    if (progress.reached || progress.readings.some(({ row }) =>
      row.recent || row.recorded_at.startsWith(today))) return false
    const due = goalDueOn(goal, progress, now)
    return !!due && due <= today
  })
}

export const message = {
  aps: { alert: { title: 'LearnScope Beta', body: 'Have something to log? Tap to capture your activity.' } },
  kind: 'goal-check-in',
}

export async function tick(rpc, send) {
  const result = { accepted: 0, expired: 0, failed: 0 }
  for (const candidate of await rpc('candidates')) {
    const args = { registration: candidate.registration }
    try {
      if (!needsLog(candidate)) continue
      const token = await rpc('claim', args)
      if (!token) continue
      const { status, reason } = await send(token, message)
      if (status === 200) result.accepted++
      else if (status === 410 || reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic') {
        await rpc('expire', args)
        result.expired++
      } else result.failed++
    } catch { result.failed++ }
  }
  return result
}

