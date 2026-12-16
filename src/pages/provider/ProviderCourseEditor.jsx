import { useEffect, useRef, useState } from 'react'
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import AppHeader from '../../components/AppHeader'
import ConfirmDialog from '../../components/ConfirmDialog'
import {
  getCatalogueCourse,
  updateProviderCourse,
  submitCatalogueCourseForApproval,
  createDraftCourseVersion,
  listCurrentVersionCatalogues,
} from '../../lib/admin/catalogue'
import { COURSE_STATUS_LABELS } from '../../lib/statusLabels'
import { formFromCourse } from '../../lib/providerCourseForm'
import { CourseSections } from './CourseSections'
import { CourseCohorts } from './CourseCohorts'
import { PublishCourseDialog, SubmitToGlobalCatalogueDialog, PushToCatalogueDialog } from './CourseCatalogueDialogs'
import { CourseHeader } from './CourseHeader'
import { CourseTrainers } from './CourseTrainers'
import { publishSystemCourseToGlobal } from '../../lib/admin/skillCourseGeneration'
import { downloadCourseScormPackage } from '../../lib/scormExport'

// Info (name/code/type/duration/price/synopsis/image and save/publish) and
// Content (sections/resources) used to sit stacked on one long page --
// split into tabs since the two are edited at different times (details
// first, content once the basics are settled) and content on its own can
// already run long for a course with several sections. Mirrors the
// Overview/Skills/Activities/Details tab pattern in CourseModal.jsx.
const TABS = [
  { id: 'info', label: 'Info' },
  { id: 'content', label: 'Content' },
  { id: 'cohorts', label: 'Cohorts' },
]

// A course's own full-page editor -- structuring content into named,
// ordered sections (0078) needs more room than the summary card in
// ProviderConsole ever had, so editing moved off that inline expand-in-
// place form onto its own route, the same way AdminUserDetail/
// AdminSkillDetail moved their consoles' inline expansions onto dedicated
// pages. Mirrors the learner-facing CourseLearn's grouped-by-section
// structure, just for building it rather than taking it.
export default function ProviderCourseEditor({ adminMode = false }) {
  const { courseId } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const employerContext = searchParams.get('org')
  const { user, organisationMemberships } = useAuth()
  const [course, setCourse] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState(null)
  // Kept in ?tab= so a refresh, the back button or a shared link opens the
  // same tab (Content when none is given).
  const tab = TABS.some((t) => t.id === searchParams.get('tab')) ? searchParams.get('tab') : 'content'
  function setTab(id) {
    const next = new URLSearchParams(searchParams)
    if (id === 'content') next.delete('tab')
    else next.set('tab', id)
    setSearchParams(next)
  }
  // Name/type/duration/synopsis form state used to live inside CourseHeader
  // (only mounted on the Info tab), with its own Save/Submit buttons. Lifted
  // here so Save/Publish can sit above the tabs and work from either one --
  // a nice side effect is that unsaved edits now survive switching to the
  // Content tab and back, instead of being lost when CourseHeader unmounted.
  const [form, setForm] = useState(null)
  const loadedCourseIdRef = useRef(null)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [showPublishDialog, setShowPublishDialog] = useState(false)
  const [showGlobalSubmitDialog, setShowGlobalSubmitDialog] = useState(false)
  const [showCatalogueDialog, setShowCatalogueDialog] = useState(false)
  const [showAdminPublishDialog, setShowAdminPublishDialog] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [exportingScorm, setExportingScorm] = useState(false)
  const [exportError, setExportError] = useState(null)
  // Whichever version is currently live for this course (which may not be
  // the one being edited -- a new draft starts with no publications of its
  // own, 0107) -- surfaced so the publish dialog can warn if publishing
  // with no catalogue selected would pull the course out of a catalogue
  // it's currently visible in.
  const [currentCatalogues, setCurrentCatalogues] = useState([])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed values change; the loaders are recreated every render
  }, [courseId])

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const data = await getCatalogueCourse(courseId)
      if (!data) {
        setNotFound(true)
      } else {
        setCourse(data)
        if (loadedCourseIdRef.current !== data.id) {
          loadedCourseIdRef.current = data.id
          setForm(formFromCourse(data))
        }
        if (data.status === 'draft' || data.status === 'rejected') {
          listCurrentVersionCatalogues(data.version_group_id)
            .then(setCurrentCatalogues)
            .catch(() => setCurrentCatalogues([]))
        }
      }
      return data
    } catch (err) {
      setError(err.message)
      return null
    } finally {
      setLoading(false)
    }
  }

  async function handleSave(e) {
    e?.preventDefault()
    setSaving(true)
    setSaveError(null)
    try {
      await updateProviderCourse(course.id, form)
      // Back to exactly what was stored (trimmed, normalised), so the form
      // reads as saved rather than still differing by whitespace.
      const saved = await load()
      if (saved) setForm(formFromCourse(saved))
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handlePublish() {
    setSubmitting(true)
    setSaveError(null)
    try {
      await updateProviderCourse(course.id, form)
      await submitCatalogueCourseForApproval(course.id, [])
      setShowPublishDialog(false)
      await load()
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSubmitToGlobal(globalCatalogueId) {
    setSubmitting(true)
    setSaveError(null)
    try {
      await updateProviderCourse(course.id, form)
      await submitCatalogueCourseForApproval(course.id, [globalCatalogueId])
      setShowGlobalSubmitDialog(false)
      await load()
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const myRole = (organisationMemberships ?? []).find((m) => m.organisation_id === course?.organisation_id)?.role
  const isSystemCourse = Boolean(course?.organisations?.is_system)
  const canEdit = (adminMode ? isSystemCourse : Boolean(myRole)) && (course?.status === 'draft' || course?.status === 'rejected')
  // Unsaved Info edits (content edits save as they happen). Leaving the page
  // with any asks first, via the browser's own leave-page prompt.
  const hasUnsavedDetails = Boolean(canEdit && course && form) &&
    JSON.stringify(form) !== JSON.stringify(formFromCourse(course))
  useEffect(() => {
    if (!hasUnsavedDetails) return undefined
    function warn(event) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsavedDetails])
  const publishedCatalogues = (course?.course_catalogue_publications ?? [])
    .filter((publication) => publication.published_at && publication.catalogues)
    .map((publication) => publication.catalogues)
  const selectedCatalogueIds = (course?.course_catalogue_publications ?? []).map((publication) => publication.catalogue_id)
  const globalCataloguePending = (course?.course_catalogue_publications ?? []).some(
    (publication) => publication.catalogues?.is_global && !publication.published_at
  )

  async function handleCreateDraftVersion() {
    setSaveError(null)
    setSaving(true)
    try {
      const draftId = await createDraftCourseVersion(course.id)
      navigate(adminMode
        ? `/admin/courses/${draftId}/edit`
        : `/organisation/training/${draftId}${employerContext ? `?org=${encodeURIComponent(employerContext)}` : ''}`)
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleAdminPublishGlobal() {
    setSubmitting(true)
    setSaveError(null)
    try {
      await updateProviderCourse(course.id, form)
      await publishSystemCourseToGlobal(course.id)
      setShowAdminPublishDialog(false)
      await load()
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleScormExport() {
    setExportingScorm(true)
    setExportError(null)
    try {
      await downloadCourseScormPackage(course.id)
    } catch (err) {
      setExportError(err.message)
    } finally {
      setExportingScorm(false)
    }
  }

  return (
    <div className="min-h-screen bg-paper">
      <AppHeader hideNavLinks />
      <main id="main-content" tabIndex={-1} className="max-w-4xl mx-auto px-4 py-8">
        {/* Reconstructed from the loaded course itself (its organisation and
            the Training section it's always reached from), not passed-through
            navigation state -- so this always returns to the right
            organisation/section even after a refresh or a bookmarked link
            straight to this course. Falls back to a bare /provider before
            the course has loaded. */}
        <Link
          to={adminMode
            ? (course ? `/admin/courses/${course.id}` : '/admin/courses')
            : employerContext
              ? `/organisation?org=${encodeURIComponent(employerContext)}&section=provider-training`
              : course ? `/organisation?org=${course.organisation_id}&section=training` : '/organisation'}
          className="text-sm text-secondary hover:text-ink mb-4 inline-block"
        >
          ← Back to {adminMode ? 'course details' : 'learning content'}
        </Link>

        {loading && <p className="text-secondary">Loading…</p>}
        {notFound && <p className="text-secondary">Course not found.</p>}
        {error && <p className="text-sm text-red-700">{error}</p>}

        {course && form && (
          <div className="space-y-6">
            {/* On every tab, so it's always clear which course and which
                version is being edited. */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h1 className="font-display text-xl text-ink">{course.name}</h1>
              <span className="font-mono text-[10px] uppercase tracking-wide text-secondary shrink-0">
                Version {course.version_number} · {COURSE_STATUS_LABELS[course.status] ?? course.status}
              </span>
            </div>

            {/* Rendered above the tabs (rather than inside the Info-tab-only
                CourseHeader below) so a provider lands on this notice no
                matter which tab the editor opens on -- Content is the
                default tab, so a rejection notice that only lived inside
                CourseHeader was easy to miss entirely. rejection_reason
                itself is untouched -- this only changes where it's shown. */}
            {course.status === 'rejected' && (
              <div role="alert" className="rounded-lg border border-red-700 bg-red-50 p-4">
                <p className="text-sm font-medium text-red-800">
                  This course was rejected{course.rejection_reason ? ':' : '.'}
                </p>
                <p className="text-sm text-red-700 mt-1">
                  {course.rejection_reason || 'No reason was given.'}
                </p>
                {canEdit && (
                  <p className="text-sm text-red-700 mt-2">
                    Revise the course below, then publish it or submit it to the Global catalogue again.
                  </p>
                )}
              </div>
            )}

            {canEdit && (
              <div className="space-y-2">
                {saveError && <p className="text-sm text-red-700">{saveError}</p>}
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving || submitting || !hasUnsavedDetails}
                    className="rounded-md border border-hairline text-ink py-1.5 px-3 text-sm font-medium hover:bg-paper disabled:opacity-60"
                  >
                    {saving ? 'Saving…' : 'Save details'}
                  </button>
                  <button
                    type="button"
                    onClick={() => adminMode ? setShowAdminPublishDialog(true) : setShowPublishDialog(true)}
                    disabled={saving || submitting}
                    className="rounded-md bg-moss text-paper py-1.5 px-3 text-sm font-medium hover:opacity-90 disabled:opacity-60"
                  >
                    {adminMode ? 'Publish to Global' : 'Publish'}
                  </button>
                  {!adminMode && <button
                    type="button"
                    onClick={() => setShowGlobalSubmitDialog(true)}
                    disabled={saving || submitting}
                    className="rounded-md border border-hairline text-ink py-1.5 px-3 text-sm font-medium hover:bg-paper disabled:opacity-60"
                  >
                    {course.status === 'rejected' ? 'Resubmit to Global catalogue' : 'Submit to Global catalogue'}
                  </button>}
                </div>
                <p className="text-xs text-secondary" aria-live="polite">
                  {hasUnsavedDetails
                    ? 'Unsaved changes to the course details on the Info tab.'
                    : 'Course details saved. Content changes save as you make them.'}
                </p>
              </div>
            )}

            {!adminMode && myRole === 'admin' && course.status === 'approved' && course.is_current_published && (
              <div className="flex items-start justify-between gap-4 border-y border-hairline py-4 max-sm:flex-col">
                <div className="max-w-2xl">
                  <p className="text-sm font-medium text-ink">Use this course in another LMS</p>
                  <p className="mt-1 text-sm leading-relaxed text-secondary">
                    Export a SCORM 1.2 launcher for this live version. Completion, score and resume position return
                    to the receiving LMS; detailed activity remains in LearnScope.
                  </p>
                  {exportError && <p role="alert" className="mt-2 text-sm text-red-700">{exportError}</p>}
                </div>
                <button
                  type="button"
                  onClick={handleScormExport}
                  disabled={exportingScorm}
                  className="shrink-0 rounded-md border border-hairline px-3 py-1.5 text-sm font-medium text-ink hover:bg-card disabled:opacity-60"
                >
                  {exportingScorm ? 'Creating SCORM package…' : 'Export SCORM 1.2'}
                </button>
              </div>
            )}

            {showPublishDialog && (
              <PublishCourseDialog
                currentCatalogues={currentCatalogues}
                submitting={submitting}
                onClose={() => setShowPublishDialog(false)}
                onPublish={handlePublish}
              />
            )}

            {showAdminPublishDialog && (
              <ConfirmDialog
                message={`Publish ${course.name} to the Global catalogue now? Learners will be able to find it immediately.`}
                confirmLabel="Publish to Global"
                confirming={submitting}
                onConfirm={handleAdminPublishGlobal}
                onCancel={() => setShowAdminPublishDialog(false)}
              />
            )}

            {showGlobalSubmitDialog && (
              <SubmitToGlobalCatalogueDialog
                organisationId={course.organisation_id}
                submitting={submitting}
                onClose={() => setShowGlobalSubmitDialog(false)}
                onSubmit={handleSubmitToGlobal}
              />
            )}

            {showCatalogueDialog && (
              <PushToCatalogueDialog
                organisationId={course.organisation_id}
                courseId={course.id}
                alreadySelectedIds={selectedCatalogueIds}
                onClose={() => setShowCatalogueDialog(false)}
                onDone={() => {
                  setShowCatalogueDialog(false)
                  load()
                }}
              />
            )}

            <div className="flex items-center flex-wrap gap-1 border-b border-hairline">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${
                    tab === t.id
                      ? 'border-moss text-ink'
                      : 'border-transparent text-secondary hover:text-ink'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'info' && (
              <div className="space-y-4">
                <CourseHeader
                  course={course}
                  canEdit={canEdit}
                  onSaved={load}
                  form={form}
                  setForm={setForm}
                  onSubmit={handleSave}
                  onCreateDraftVersion={handleCreateDraftVersion}
                  creatingDraft={saving}
                  publishedCatalogues={publishedCatalogues}
                  globalCataloguePending={globalCataloguePending}
                  onPushToCatalogue={() => setShowCatalogueDialog(true)}
                  adminMode={adminMode}
                />
                <CourseTrainers courseCatalogueId={course.id} organisationId={course.organisation_id} canManage={Boolean(myRole)} />
              </div>
            )}
            {tab === 'content' && (
              <CourseSections courseId={course.id} organisationId={course.organisation_id} userId={user.id} canEdit={canEdit} />
            )}
            {tab === 'cohorts' && (
              <CourseCohorts courseCatalogueId={course.id} organisationId={course.organisation_id} canManage={Boolean(myRole)} />
            )}
          </div>
        )}
      </main>
    </div>
  )
}
