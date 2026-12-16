import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProviderCourseEditor from './ProviderCourseEditor'
import {
  createDraftCourseVersion,
  getCatalogueCourse,
  listCurrentVersionCatalogues,
  removeCourseImage,
  submitCatalogueCourseForApproval,
  updateProviderCourse,
  uploadCourseImage,
} from '../../lib/admin/catalogue'
import { listPublicationCatalogueOptions } from '../../lib/catalogues'
import { assignProviderCourseToCatalogue, requestProviderGlobalCataloguePublication } from '../../lib/admin/providerCatalogues'
import { listCourseTrainers, listOrganisationTrainerCandidates, setCourseTrainers } from '../../lib/courseCatalogue'
import { publishSystemCourseToGlobal } from '../../lib/admin/skillCourseGeneration'
import { optimizeCourseImage } from '../../lib/optimizeImage'

vi.mock('../../lib/supabaseClient', () => ({ supabase: {} }))
vi.mock('../../context/LanguageContext', () => import('../../test/languageMock'))
vi.mock('../../lib/optimizeImage', () => ({
  COURSE_IMAGE_MAX_INPUT_BYTES: 10 * 1024 * 1024,
  optimizeCourseImage: vi.fn(async (file) => file),
}))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, organisationMemberships: [{ organisation_id: 'org-1', role: 'admin' }] }),
}))
vi.mock('../../components/AppHeader', () => ({ default: () => null }))
vi.mock('./CourseSections', () => ({ CourseSections: () => <p>Content outline</p> }))
vi.mock('./CourseCohorts', () => ({
  CourseCohorts: () => <p>Cohorts list</p>,
  TrainerPicker: ({ candidates, selectedIds, onToggle }) => candidates.map((candidate) => (
    <label key={candidate.userId}>
      <input type="checkbox" checked={selectedIds.has(candidate.userId)} onChange={() => onToggle(candidate.userId)} />
      {candidate.name}
    </label>
  )),
}))
vi.mock('../../lib/admin/catalogue', () => ({
  getCatalogueCourse: vi.fn(),
  updateProviderCourse: vi.fn().mockResolvedValue(),
  submitCatalogueCourseForApproval: vi.fn(),
  createDraftCourseVersion: vi.fn(),
  uploadCourseImage: vi.fn(),
  removeCourseImage: vi.fn(),
  listCurrentVersionCatalogues: vi.fn().mockResolvedValue([]),
}))
vi.mock('../../lib/catalogues', () => ({ listPublicationCatalogueOptions: vi.fn().mockResolvedValue([]) }))
vi.mock('../../lib/admin/providerCatalogues', () => ({ assignProviderCourseToCatalogue: vi.fn(), requestProviderGlobalCataloguePublication: vi.fn() }))
vi.mock('../../lib/courseCatalogue', () => ({
  listCourseTrainers: vi.fn().mockResolvedValue([]),
  setCourseTrainers: vi.fn(),
  listOrganisationTrainerCandidates: vi.fn().mockResolvedValue([]),
}))
vi.mock('../../lib/admin/skillCourseGeneration', () => ({ publishSystemCourseToGlobal: vi.fn() }))
vi.mock('../../lib/scormExport', () => ({ downloadCourseScormPackage: vi.fn() }))

const COURSE = {
  id: 'course-1',
  name: 'Coaching basics',
  organisation_id: 'org-1',
  version_number: 2,
  version_group_id: 'group-1',
  status: 'draft',
  synopsis: 'Learn to coach.',
  course_catalogue_publications: [],
  organisations: { is_system: false },
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>
}

const APPROVED = {
  ...COURSE,
  status: 'approved',
  is_current_published: true,
  course_catalogue_publications: [
    { catalogue_id: 'cat-own', published_at: '2026-11-01', catalogues: { id: 'cat-own', name: 'Our catalogue', is_global: false } },
  ],
}

const CATALOGUE_OPTIONS = [
  { id: 'cat-own', name: 'Our catalogue', is_global: false },
  { id: 'cat-team', name: 'Team catalogue', is_global: false },
  { id: 'cat-global', name: 'Global', is_global: true },
]

function renderAt(url, { adminMode = false } = {}) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/organisation/training/:courseId" element={<><ProviderCourseEditor adminMode={adminMode} /><Where /></>} />
        <Route path="/admin/courses/:courseId/edit" element={<><ProviderCourseEditor adminMode={adminMode} /><Where /></>} />
      </Routes>
    </MemoryRouter>
  )
}

afterEach(cleanup)
beforeEach(() => {
  vi.clearAllMocks()
  getCatalogueCourse.mockResolvedValue(COURSE)
  listCurrentVersionCatalogues.mockResolvedValue([])
  listPublicationCatalogueOptions.mockResolvedValue([])
  listCourseTrainers.mockResolvedValue([])
  listOrganisationTrainerCandidates.mockResolvedValue([])
})

describe('ProviderCourseEditor', () => {
  it('names the course, version and status on the default Content tab', async () => {
    renderAt('/organisation/training/course-1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Coaching basics' })).toBeInTheDocument()
    expect(screen.getByText(/Version 2/)).toBeInTheDocument()
    expect(screen.getByText('Content outline')).toBeInTheDocument()
  })

  it('opens the tab named in the URL and keeps the choice in the URL', async () => {
    renderAt('/organisation/training/course-1?org=org-1&tab=cohorts')
    expect(await screen.findByText('Cohorts list')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Info' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/organisation/training/course-1?org=org-1&tab=info')
  })

  it('only offers to save once the details have changed, and says so', async () => {
    renderAt('/organisation/training/course-1?tab=info')
    const save = await screen.findByRole('button', { name: 'Save details' })
    expect(save).toBeDisabled()
    expect(screen.getByText('Course details saved. Content changes save as you make them.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Synopsis/), { target: { value: 'Learn to coach well.' } })
    expect(screen.getByText('Unsaved changes to the course details on the Info tab.')).toBeInTheDocument()
    expect(save).toBeEnabled()

    getCatalogueCourse.mockResolvedValue({ ...COURSE, synopsis: 'Learn to coach well.' })
    fireEvent.click(save)
    await waitFor(() => expect(updateProviderCourse).toHaveBeenCalled())
    expect(await screen.findByText('Course details saved. Content changes save as you make them.')).toBeInTheDocument()
  })

  it('warns before leaving the page with unsaved details', async () => {
    renderAt('/organisation/training/course-1?tab=info')
    await screen.findByRole('button', { name: 'Save details' })
    fireEvent.change(screen.getByLabelText(/Synopsis/), { target: { value: 'Changed' } })
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('publishes after saving the details, warning where the live version is listed', async () => {
    listCurrentVersionCatalogues.mockResolvedValue([{ id: 'cat-own', name: 'Our catalogue' }])
    renderAt('/organisation/training/course-1?tab=info')
    fireEvent.change(await screen.findByLabelText(/Synopsis/), { target: { value: 'Edited synopsis' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

    const dialog = await screen.findByRole('dialog', { name: 'Publish this version' })
    expect(within(dialog).getByText(/currently visible in Our catalogue/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }))

    await waitFor(() => expect(submitCatalogueCourseForApproval).toHaveBeenCalledWith('course-1', []))
    expect(updateProviderCourse).toHaveBeenCalledWith('course-1', expect.objectContaining({ synopsis: 'Edited synopsis' }))
    expect(updateProviderCourse.mock.invocationCallOrder[0]).toBeLessThan(submitCatalogueCourseForApproval.mock.invocationCallOrder[0])
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publish this version' })).not.toBeInTheDocument())
  })

  it('submits to the Global catalogue by its own id', async () => {
    listPublicationCatalogueOptions.mockResolvedValue(CATALOGUE_OPTIONS)
    renderAt('/organisation/training/course-1')
    fireEvent.click(await screen.findByRole('button', { name: 'Submit to Global catalogue' }))
    const dialog = await screen.findByRole('dialog', { name: 'Submit to Global catalogue' })
    const submit = within(dialog).getByRole('button', { name: 'Submit' })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    await waitFor(() => expect(submitCatalogueCourseForApproval).toHaveBeenCalledWith('course-1', ['cat-global']))
  })

  it('says so when the Global catalogue cannot be found, and offers no submit', async () => {
    listPublicationCatalogueOptions.mockResolvedValue([{ id: 'cat-own', name: 'Our catalogue', is_global: false }])
    renderAt('/organisation/training/course-1')
    fireEvent.click(await screen.findByRole('button', { name: 'Submit to Global catalogue' }))
    const dialog = await screen.findByRole('dialog', { name: 'Submit to Global catalogue' })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The Global catalogue could not be found.')
    expect(within(dialog).getByRole('button', { name: 'Submit' })).toBeDisabled()
  })

  it('shows a rejection and offers to resubmit', async () => {
    getCatalogueCourse.mockResolvedValue({ ...COURSE, status: 'rejected', rejection_reason: 'Needs a clearer synopsis.' })
    renderAt('/organisation/training/course-1')
    expect(await screen.findByRole('alert')).toHaveTextContent('This course was rejected:Needs a clearer synopsis.')
    expect(screen.getByRole('button', { name: 'Resubmit to Global catalogue' })).toBeInTheDocument()
  })

  it('shows a published version read-only, with where it is listed', async () => {
    getCatalogueCourse.mockResolvedValue(APPROVED)
    renderAt('/organisation/training/course-1?tab=info')
    expect(await screen.findByText('Published to: Our catalogue.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save details' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Synopsis/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Upload image' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export SCORM 1.2' })).toBeInTheDocument()
  })

  it('creates the next version and opens it, keeping the organisation context', async () => {
    getCatalogueCourse.mockResolvedValue(APPROVED)
    createDraftCourseVersion.mockResolvedValue('course-2')
    renderAt('/organisation/training/course-1?org=org-1&tab=info')
    fireEvent.click(await screen.findByRole('button', { name: 'Create next version' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/organisation/training/course-2?org=org-1'))
  })

  it('pushes a published version to the catalogues chosen, not ones it is already in', async () => {
    getCatalogueCourse.mockResolvedValue(APPROVED)
    listPublicationCatalogueOptions.mockResolvedValue(CATALOGUE_OPTIONS)
    renderAt('/organisation/training/course-1?tab=info')
    fireEvent.click(await screen.findByRole('button', { name: 'Push to catalogue' }))
    const dialog = await screen.findByRole('dialog', { name: 'Push to catalogue' })
    await within(dialog).findByText('Team catalogue')
    expect(within(dialog).queryByText('Our catalogue')).not.toBeInTheDocument()

    const push = within(dialog).getByRole('button', { name: 'Push to selected' })
    expect(push).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Team catalogue/ }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Global/ }))
    fireEvent.click(push)

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Push to catalogue' })).not.toBeInTheDocument())
    expect(assignProviderCourseToCatalogue).toHaveBeenCalledWith('cat-team', 'course-1')
    expect(requestProviderGlobalCataloguePublication).toHaveBeenCalledWith('course-1')
  })

  it('lets a platform admin publish a system course straight to Global', async () => {
    getCatalogueCourse.mockResolvedValue({ ...COURSE, organisations: { is_system: true } })
    renderAt('/admin/courses/course-1/edit', { adminMode: true })
    fireEvent.click(await screen.findByRole('button', { name: 'Publish to Global' }))
    expect(screen.getByText(/Publish Coaching basics to the Global catalogue now\?/)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Publish to Global' }).at(-1))
    await waitFor(() => expect(publishSystemCourseToGlobal).toHaveBeenCalledWith('course-1'))
    expect(screen.queryByRole('button', { name: 'Submit to Global catalogue' })).not.toBeInTheDocument()
  })

  it('saves the chosen trainers', async () => {
    listOrganisationTrainerCandidates.mockResolvedValue([
      { userId: 'u-1', name: 'Ada Trainer' },
      { userId: 'u-2', name: 'Bo Trainer' },
    ])
    listCourseTrainers.mockResolvedValue([{ userId: 'u-1', name: 'Ada Trainer' }])
    renderAt('/organisation/training/course-1?tab=info')
    const bo = await screen.findByRole('checkbox', { name: 'Bo Trainer' })
    expect(screen.getByRole('checkbox', { name: 'Ada Trainer' })).toBeChecked()
    fireEvent.click(bo)
    fireEvent.click(screen.getByRole('button', { name: 'Save trainers' }))
    await waitFor(() => expect(setCourseTrainers).toHaveBeenCalledWith('course-1', ['u-1', 'u-2']))
    expect(await screen.findByRole('status')).toHaveTextContent('Trainer list saved.')
  })

  it('uploads a course image, refusing other file types, and removes it', async () => {
    renderAt('/organisation/training/course-1?tab=info')
    await screen.findByRole('button', { name: 'Upload image' })
    const input = document.querySelector('input[type="file"]')

    fireEvent.change(input, { target: { files: [new File(['x'], 'notes.gif', { type: 'image/gif' })] } })
    expect(screen.getByText('Choose a JPEG, PNG, or WebP image.')).toBeInTheDocument()
    expect(uploadCourseImage).not.toHaveBeenCalled()

    const image = new File(['x'], 'cover.png', { type: 'image/png' })
    getCatalogueCourse.mockResolvedValue({ ...COURSE, image_url: 'https://example.com/cover.webp' })
    fireEvent.change(input, { target: { files: [image] } })
    await waitFor(() => expect(uploadCourseImage).toHaveBeenCalledWith('course-1', image))
    expect(optimizeCourseImage).toHaveBeenCalledWith(image)

    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(removeCourseImage).toHaveBeenCalledWith('course-1'))
  })
})
