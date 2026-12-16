import { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import AdminLayout from './AdminLayout'
import StatusBadge from '../../components/StatusBadge'
import { getUserProfile, startUserImpersonation } from '../../lib/admin/users'
import { IMPERSONATION_BOOTSTRAP_KEY } from '../../lib/supabaseClient'
import AccessibleDialog from '../../components/AccessibleDialog'
import { formatMonthYear } from '../../lib/dates'
import GrowthRing from '../../components/GrowthRing'
import AdminCoachApprovals from './AdminCoachApprovals'

const EXPERIENCE_TYPE_LABELS = { employment: 'Employment', education: 'Education' }

// Read-only "everything connected to this account" view for a platform
// admin -- name, org roles (including pending invites), skills, courses,
// experience and connections, in one place. Deliberately service-role/RLS-
// bypassing via getUserProfile rather than the client-side query
// SkillsProfile.jsx uses, since that page only shows what the *viewed* user
// has opted into sharing with others -- an admin needs the whole record.
//
// Skills below link to AdminSkillDetail.jsx only when library_skill_id is
// set -- that's a real FK to the shared skill_library (0013), the same
// table that page shows; a skill with no library_skill_id is this learner's
// own custom entry with no shared/admin-visible counterpart. Courses and
// experience stay plain text: courses only carry a copied name/provider (no
// stable course_code) and this personal `courses` row can outlive the
// specific catalogue version it came from, so a text-search link risks
// landing on the wrong version or nothing at all; experience has no
// platform-admin detail page to link to at all. Both are safer left
// unlinked than forced into a misleading destination.
export default function AdminUserDetail() {
  const { userId } = useParams()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewReason, setPreviewReason] = useState('')
  const [previewing, setPreviewing] = useState(false)
  const [previewError, setPreviewError] = useState(null)

  useEffect(() => {
    setLoading(true)
    setError(null)
    getUserProfile(userId)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [userId])

  const name = data ? [data.profile.firstName, data.profile.lastName].filter(Boolean).join(' ') : ''

  async function startPreview(event) {
    event.preventDefault()
    if (import.meta.env.MODE === 'mobile') return
    setPreviewing(true)
    setPreviewError(null)
    const previewWindow = window.open('about:blank', '_blank')
    if (!previewWindow) {
      setPreviewError('Allow pop-ups for LearnScope, then try again.')
      setPreviewing(false)
      return
    }
    previewWindow.document.title = 'Opening read-only preview…'
    previewWindow.document.body.textContent = 'Opening read-only preview…'
    try {
      const session = await startUserImpersonation(userId, previewReason)
      previewWindow.sessionStorage.setItem(IMPERSONATION_BOOTSTRAP_KEY, JSON.stringify(session))
      previewWindow.location.replace('/dashboard')
      setPreviewOpen(false)
      setPreviewReason('')
    } catch (err) {
      previewWindow.close()
      setPreviewError(err.message)
    } finally {
      setPreviewing(false)
    }
  }

  return (
    <AdminLayout>
      <div className="space-y-6">
        <Link to="/admin/users" className="text-sm text-moss font-medium">
          ← Back to users
        </Link>

        {loading ? (
          <p className="text-secondary">Loading…</p>
        ) : error ? (
          <p className="text-sm text-red-700">{error}</p>
        ) : (
          <>
            <div className="bg-card border border-hairline rounded-lg p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl text-ink mb-1">{name || '(no name set)'}</h2>
                  <p className="font-mono text-xs text-secondary">{data.profile.userCode}</p>
                  <p className="text-sm text-secondary mb-3">{data.profile.email}</p>
                </div>
                {import.meta.env.MODE === 'mobile' ? (
                  <p className="text-sm text-secondary">Use the web console to preview a user in a separate window.</p>
                ) : <button
                  type="button"
                  onClick={() => { setPreviewError(null); setPreviewOpen(true) }}
                  disabled={data.isPlatformAdmin || data.profile.accountStatus === 'blocked'}
                  title={data.isPlatformAdmin ? 'Platform administrator accounts cannot be previewed' : undefined}
                  className="rounded-md border border-hairline px-3 py-2 text-sm font-medium text-ink hover:bg-paper disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Preview as user
                </button>}
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <StatusBadge
                  size="inherit"
                  label={data.profile.accountStatus}
                  tone={data.profile.accountStatus === 'blocked' ? 'danger' : 'neutral'}
                />
                {data.isPlatformAdmin && <StatusBadge size="inherit" label="Platform admin" />}
                {data.organisationMemberships.map((m, i) => (
                  <StatusBadge
                    key={i}
                    size="inherit"
                    label={`${m.organisationName} · ${m.role}${m.status === 'pending' ? ' · pending' : ''}`}
                  />
                ))}
              </div>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-xs text-secondary">
                {data.profile.location && (
                  <div>
                    <dt className="uppercase tracking-wide">Location</dt>
                    <dd className="text-ink">{data.profile.location}</dd>
                  </div>
                )}
                {data.profile.country && (
                  <div>
                    <dt className="uppercase tracking-wide">Country</dt>
                    <dd className="text-ink">{data.profile.country}</dd>
                  </div>
                )}
                <div>
                  <dt className="uppercase tracking-wide">Joined</dt>
                  <dd className="text-ink">{new Date(data.profile.createdAt).toLocaleDateString()}</dd>
                </div>
                <div>
                  <dt className="uppercase tracking-wide">Last sign-in</dt>
                  <dd className="text-ink">
                    {data.profile.lastSignInAt ? new Date(data.profile.lastSignInAt).toLocaleDateString() : '—'}
                  </dd>
                </div>
              </dl>
            </div>

            <Section title={`Skills (${data.skills.length})`}>
              {data.skills.length === 0 ? (
                <EmptyRow />
              ) : (
                <ul className="divide-y divide-hairline">
                  {data.skills.map((s) => (
                    <li key={s.id} className="px-4 py-2 text-sm flex items-center gap-3">
                      <GrowthRing level={s.level} size={32} />
                      <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                        {s.library_skill_id ? (
                          <Link to={`/admin/skills/${s.library_skill_id}`} className="text-moss font-medium hover:underline">
                            {s.name}
                          </Link>
                        ) : (
                          <span className="text-ink">{s.name}</span>
                        )}
                        <span className="text-secondary text-xs shrink-0">
                          {[s.category, s.level ? `Level ${s.level}` : 'Not yet self-assessed'].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Coaching approvals">
              <AdminCoachApprovals userId={userId} skills={data.skills} />
            </Section>

            <Section title={`Courses (${data.courses.length})`}>
              {data.courses.length === 0 ? (
                <EmptyRow />
              ) : (
                <ul className="divide-y divide-hairline">
                  {data.courses.map((c) => (
                    <li key={c.id} className="px-4 py-2 text-sm flex items-center justify-between gap-2">
                      <span className="text-ink">
                        {c.name}
                        {c.provider ? ` — ${c.provider}` : ''}
                      </span>
                      <span className="text-secondary text-xs">
                        {c.completed_date ? formatMonthYear(c.completed_date) : 'In progress'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title={`Experience (${data.experience.length})`}>
              {data.experience.length === 0 ? (
                <EmptyRow />
              ) : (
                <ul className="divide-y divide-hairline">
                  {data.experience.map((e) => (
                    <li key={e.id} className="px-4 py-2 text-sm flex items-center justify-between gap-2">
                      <span className="text-ink">
                        {e.title} — {e.organization}
                      </span>
                      <span className="text-secondary text-xs">
                        {EXPERIENCE_TYPE_LABELS[e.type] ?? e.type} · {formatMonthYear(e.start_date)} –{' '}
                        {e.end_date ? formatMonthYear(e.end_date) : 'Present'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title={`Connections (${data.connections.length})`}>
              {data.connections.length === 0 ? (
                <EmptyRow />
              ) : (
                <ul className="divide-y divide-hairline">
                  {data.connections.map((c) => (
                    <li key={c.id} className="px-4 py-2 text-sm text-ink">
                      {c.name || '(no name set)'}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            {previewOpen && (
              <AccessibleDialog
                label={`Preview ${name || data.profile.email} as a user`}
                describedBy="impersonation-description"
                onClose={previewing ? undefined : () => setPreviewOpen(false)}
                closeOnBackdrop={!previewing}
                panelClassName="w-full max-w-lg bg-card border border-hairline rounded-lg p-6"
              >
                <form onSubmit={startPreview} className="space-y-5">
                  <div>
                    <h3 className="font-display text-xl text-ink">Open a read-only user preview</h3>
                    <p id="impersonation-description" className="mt-2 text-sm leading-relaxed text-secondary">
                      This opens a separate window for 15 minutes. Changes are blocked, privileged accounts are excluded,
                      and the reason is retained in the audit log.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="impersonation-reason" className="mb-1.5 block text-sm font-medium text-ink">
                      Reason for access
                    </label>
                    <textarea
                      id="impersonation-reason"
                      aria-describedby="impersonation-reason-help"
                      required
                      minLength={10}
                      maxLength={500}
                      rows={4}
                      value={previewReason}
                      onChange={(event) => setPreviewReason(event.target.value)}
                      placeholder="For example: Investigating support ticket LS-1042"
                      className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-gold"
                    />
                    <span id="impersonation-reason-help" className="mt-1 block text-xs text-secondary">10–500 characters</span>
                  </div>
                  {previewError && <p role="alert" className="text-sm text-red-700">{previewError}</p>}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(false)}
                      disabled={previewing}
                      className="rounded-md border border-hairline px-4 py-2 text-sm font-medium text-ink hover:bg-paper disabled:opacity-60"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={previewing || previewReason.trim().length < 10}
                      className="rounded-md bg-moss px-4 py-2 text-sm font-medium text-paper hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {previewing ? 'Opening…' : 'Open preview'}
                    </button>
                  </div>
                </form>
              </AccessibleDialog>
            )}
          </>
        )}
      </div>
    </AdminLayout>
  )
}

function Section({ title, children }) {
  return (
    <div>
      <h3 className="font-display text-lg text-ink mb-2">{title}</h3>
      <div className="bg-card border border-hairline rounded-lg overflow-hidden">{children}</div>
    </div>
  )
}

function EmptyRow() {
  return <p className="px-4 py-6 text-center text-sm text-secondary">Nothing here.</p>
}
