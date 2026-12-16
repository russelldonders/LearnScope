import { useEffect, useState } from 'react'
import { listCourseTrainers, setCourseTrainers, listOrganisationTrainerCandidates } from '../../lib/courseCatalogue'
import { TrainerPicker } from './CourseCohorts'

// Course-level trainer list (item 6) -- separate from, and independent of,
// each cohort's own trainer list below: this is who's generally associated
// with delivering the training, not tied to a specific scheduled run.
export function CourseTrainers({ courseCatalogueId, organisationId, canManage }) {
  const [candidates, setCandidates] = useState([])
  const [trainers, setTrainers] = useState([])
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed values change; the loaders are recreated every render
  }, [courseCatalogueId, organisationId])

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [candidateRows, trainerRows] = await Promise.all([
        organisationId ? listOrganisationTrainerCandidates(organisationId) : Promise.resolve([]),
        listCourseTrainers(courseCatalogueId),
      ])
      setCandidates(candidateRows)
      setTrainers(trainerRows)
      setSelectedIds(new Set(trainerRows.map((t) => t.userId)))
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  function toggle(userId) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(userId)) next.delete(userId)
      else next.add(userId)
      return next
    })
  }

  async function handleSave() {
    setSaving(true)
    setError(null)
    setNotice('')
    try {
      await setCourseTrainers(courseCatalogueId, [...selectedIds])
      setNotice('Trainer list saved.')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-card border border-hairline rounded-lg p-6">
      <h2 className="font-display text-lg text-ink mb-1">Trainers</h2>
      <p className="text-sm text-secondary mb-4">Who's generally associated with delivering this training.</p>
      {loading ? (
        <p className="text-sm text-secondary">Loading…</p>
      ) : !canManage ? (
        trainers.length === 0 ? (
          <p className="text-sm text-secondary">No trainers listed yet.</p>
        ) : (
          <ul className="text-sm text-ink space-y-1">{trainers.map((t) => <li key={t.userId}>{t.name}</li>)}</ul>
        )
      ) : (
        <div className="space-y-3">
          <TrainerPicker candidates={candidates} selectedIds={selectedIds} onToggle={toggle} disabled={saving} />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="text-sm text-moss">{notice}</p>}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-md border border-hairline text-ink py-1.5 px-3 text-sm font-medium hover:bg-paper disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save trainers'}
          </button>
        </div>
      )}
    </div>
  )
}
