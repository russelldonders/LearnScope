import { useEffect, useState } from 'react'
import AccessibleDialog from '../../components/AccessibleDialog'
import { listPublicationCatalogueOptions } from '../../lib/catalogues'
import {
  assignProviderCourseToCatalogue,
  requestProviderGlobalCataloguePublication,
} from '../../lib/admin/providerCatalogues'

// Catalogue selection during publish is entirely optional -- publishing
// makes this version the org's current live version, full stop. Pushing it
// into a catalogue (so it's discoverable by learners) is a separate choice
// layered on top. Nothing is pre-selected for a genuinely new draft, but a
// version that was already submitted to one or more catalogues (e.g. a
// rejected submission being fixed and resent) opens with those same
// catalogues still ticked, rather than silently dropping them and making
// resubmission look like starting over.
export function PublishCourseDialog({ currentCatalogues, submitting, onClose, onPublish }) {
  const hasCurrentCatalogues = (currentCatalogues?.length ?? 0) > 0

  return (
    <AccessibleDialog
      labelledBy="publish-course-title"
      describedBy="publish-course-description"
      onClose={submitting ? undefined : onClose}
      closeOnBackdrop={!submitting}
      panelClassName="w-full max-w-lg rounded-xl bg-card border border-hairline p-5 shadow-xl"
    >
      <h2 id="publish-course-title" className="font-display text-lg text-ink">Publish this version</h2>
      <p id="publish-course-description" className="text-sm text-secondary mt-1 mb-3">
        Publishing makes this the course's live version for your organisation. Adding it to one of your catalogues,
        or submitting it to the platform-wide Global catalogue, are separate steps you can take afterwards.
      </p>

      {hasCurrentCatalogues && (
        <p className="text-xs text-amber-700 mb-3">
          This course is currently visible in {currentCatalogues.map((c) => c.name).join(', ')}. Publishing this
          version will replace it there, and it won't be discoverable again until you push this version to a
          catalogue.
        </p>
      )}
      <div className="flex justify-end gap-2 mt-5">
        <button type="button" onClick={onClose} disabled={submitting} className="rounded-md border border-hairline px-3 py-1.5 text-sm text-ink hover:bg-paper disabled:opacity-50">
          Cancel
        </button>
        <button
          type="button"
          onClick={onPublish}
          disabled={submitting}
          className="rounded-md bg-moss px-3 py-1.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? 'Publishing…' : 'Publish'}
        </button>
      </div>
    </AccessibleDialog>
  )
}

// The one platform-wide review channel that isn't reachable through the
// catalogue-free Publish above or the post-publish "Push to catalogue" step
// (assign_course_to_catalogue requires already being an approver of the
// target catalogue, which no ordinary provider is for Global) --
// submit_course_for_publication with just the Global catalogue's id is the
// only path left, so this is a single-purpose confirm rather than a picker:
// there's exactly one Global catalogue (0090's system-provider migration).
export function SubmitToGlobalCatalogueDialog({ organisationId, submitting, onClose, onSubmit }) {
  const [globalCatalogueId, setGlobalCatalogueId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    listPublicationCatalogueOptions(organisationId)
      .then((options) => {
        const global = options.find((option) => option.is_global)
        if (!global) throw new Error('The Global catalogue could not be found.')
        setGlobalCatalogueId(global.id)
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [organisationId])

  return (
    <AccessibleDialog
      labelledBy="submit-global-catalogue-title"
      describedBy="submit-global-catalogue-description"
      onClose={submitting ? undefined : onClose}
      closeOnBackdrop={!submitting}
      panelClassName="w-full max-w-lg rounded-xl bg-card border border-hairline p-5 shadow-xl"
    >
      <h2 id="submit-global-catalogue-title" className="font-display text-lg text-ink">Submit to Global catalogue</h2>
      <p id="submit-global-catalogue-description" className="text-sm text-secondary mt-1 mb-3">
        Sends this version for review by a platform admin. It becomes visible platform-wide, and this course's own
        live version for your organisation, once approved.
      </p>

      {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}
      {loading && <p role="status" className="text-sm text-secondary">Loading…</p>}

      <div className="flex justify-end gap-2 mt-5">
        <button type="button" onClick={onClose} disabled={submitting} className="rounded-md border border-hairline px-3 py-1.5 text-sm text-ink hover:bg-paper disabled:opacity-50">
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onSubmit(globalCatalogueId)}
          disabled={submitting || loading || !globalCatalogueId}
          className="rounded-md bg-moss px-3 py-1.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? 'Submitting…' : 'Submit'}
        </button>
      </div>
    </AccessibleDialog>
  )
}

// Standalone catalogue-push, independent of publishing (PublishCourseDialog
// above) -- lets an already-published version be added to a catalogue at
// any later point, not just at the moment it was first published. Mirrors
// ProviderCatalogueDetail's own "Add course" flow for provider-owned
// catalogues, with the platform-moderated Global destination presented in
// the same picker so providers choose every destination in one place.
export function PushToCatalogueDialog({ organisationId, courseId, alreadySelectedIds, onClose, onDone }) {
  const [catalogues, setCatalogues] = useState([])
  const [selectedIds, setSelectedIds] = useState([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    listPublicationCatalogueOptions(organisationId)
      .then((options) => setCatalogues(options.filter((option) => !alreadySelectedIds.includes(option.id))))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
    // alreadySelectedIds is derived fresh from the loaded course each
    // render -- re-running this on every identity change would refetch for
    // no reason, and the dialog is remounted (key-less) whenever it's
    // reopened anyway.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [organisationId])

  function toggleCatalogue(id) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((catalogueId) => catalogueId !== id) : [...current, id]
    )
  }

  async function handlePush() {
    setSubmitting(true)
    setError(null)
    try {
      for (const catalogue of catalogues.filter((option) => selectedIds.includes(option.id))) {
        if (catalogue.is_global) await requestProviderGlobalCataloguePublication(courseId)
        else await assignProviderCourseToCatalogue(catalogue.id, courseId)
      }
      onDone()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AccessibleDialog
      labelledBy="push-catalogue-title"
      describedBy="push-catalogue-description"
      onClose={submitting ? undefined : onClose}
      closeOnBackdrop={!submitting}
      panelClassName="w-full max-w-lg rounded-xl bg-card border border-hairline p-5 shadow-xl"
    >
      <h2 id="push-catalogue-title" className="font-display text-lg text-ink">Push to catalogue</h2>
      <p id="push-catalogue-description" className="text-sm text-secondary mt-1 mb-5">
        Choose where this published version should appear. Your own catalogues update immediately; the Global
        catalogue makes it available platform-wide after a platform admin approves it.
      </p>

      {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}
      {loading ? (
        <p role="status" className="text-sm text-secondary">Loading catalogues…</p>
      ) : catalogues.length === 0 ? (
        <p className="text-sm text-secondary">This version is already in every catalogue available to you.</p>
      ) : (
        <div className="divide-y divide-hairline border-y border-hairline">
          {catalogues.map((catalogue) => (
            <label key={catalogue.id} className="flex items-start gap-3 py-3 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedIds.includes(catalogue.id)}
                onChange={() => toggleCatalogue(catalogue.id)}
                className="mt-0.5 h-4 w-4 accent-moss"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-ink break-words">{catalogue.name}</span>
                  {catalogue.is_global && (
                    <span className="rounded-full border border-gold/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-gold">
                      Approval required
                    </span>
                  )}
                </span>
                {catalogue.description && (
                  <span className="block text-xs text-secondary mt-0.5 break-words">{catalogue.description}</span>
                )}
                <span className="block text-xs text-secondary mt-0.5">
                  {catalogue.is_global ? 'Platform-wide catalogue' : 'Your catalogue · Available immediately'}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}

      <div className="flex justify-end gap-2 mt-5">
        <button type="button" onClick={onClose} disabled={submitting} className="rounded-md border border-hairline px-3 py-1.5 text-sm text-ink hover:bg-paper disabled:opacity-50">
          Cancel
        </button>
        <button
          type="button"
          onClick={handlePush}
          disabled={submitting || loading || selectedIds.length === 0}
          className="rounded-md bg-moss px-3 py-1.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? 'Pushing…' : 'Push to selected'}
        </button>
      </div>
    </AccessibleDialog>
  )
}
