import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppHeader from './AppHeader'

const authMock = vi.hoisted(() => ({
  value: {
    signOut: vi.fn(),
    user: { id: 'user-1' },
    isPlatformAdmin: false,
    organisationMemberships: [],
    employerMemberships: [],
    managerContexts: [],
  },
}))
const databaseMock = vi.hoisted(() => ({ employerRows: [], organisationRows: [] }))
const refreshPendingActionCount = vi.hoisted(() => vi.fn())

vi.mock('../context/AuthContext', () => ({
  useAuth: () => authMock.value,
}))

vi.mock('../context/PendingActionsContext', () => ({
  usePendingActions: () => ({
    pendingActionCount: 1,
    pendingActionItems: [{
      id: 'course:1',
      title: 'Course Assigned',
      detail: 'Safe Handling',
      source: 'Acme',
      occurredAt: '2026-09-29T10:00:00Z',
      actions: [{ label: 'Start course', href: '/actions#assigned-training' }],
    }],
    pendingActionsLoading: false,
    pendingActionsError: null,
    refreshPendingActionCount,
    dismissPendingAction: vi.fn(),
  }),
}))

vi.mock('../context/NavVisibilityContext', () => ({
  useNavVisibility: () => ({ navVisibility: {} }),
}))

vi.mock('../context/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key) => ({
      'nav.actions': 'Actions',
      'menu.switchWorkspace': 'Switch workspace',
      'menu.learningWorkspaces': 'Learning workspaces',
      'menu.administration': 'Administration',
      'menu.organisationConsole': 'Organisation console',
      'menu.personalAccount': 'Personal account',
    })[key] ?? key,
  }),
}))

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: (table) => table === 'profiles'
      ? {
          select() { return this },
          eq() { return this },
          single() { return Promise.resolve({ data: { avatar_url: null, full_name: null } }) },
        }
      : {
          select() { return this },
          in() { return this },
          order() { return Promise.resolve({ data: table === 'employers' ? databaseMock.employerRows : databaseMock.organisationRows, error: null }) },
        },
  },
}))

afterEach(() => {
  cleanup()
  authMock.value = {
    signOut: vi.fn(),
    user: { id: 'user-1' },
    isPlatformAdmin: false,
    organisationMemberships: [],
    employerMemberships: [],
    managerContexts: [],
  }
  databaseMock.employerRows = []
  databaseMock.organisationRows = []
  refreshPendingActionCount.mockClear()
})

describe('AppHeader organisation branding', () => {
  it('uses the organisation foreground for the title and header controls', () => {
    render(
      <MemoryRouter initialEntries={['/organisations/leeds']}>
        <AppHeader
          hideNavLinks
          brandLogoUrl="https://example.com/logo.png"
          brandName="Leeds United"
          brandHomeHref="/organisations/leeds"
        />
      </MemoryRouter>,
    )

    const organisationTextClass = 'text-[var(--org-text,var(--color-ink))]'
    expect(screen.getByRole('link', { name: 'Leeds United' }).className).toContain(organisationTextClass)
    expect(screen.getByRole('button', { name: 'Actions, 1 pending' }).className).toContain(organisationTextClass)
    expect(screen.getByRole('button', { name: 'Account menu' }).firstElementChild.className)
      .toContain(organisationTextClass)
    expect(screen.getByText('1').className)
      .toContain('text-[var(--org-primary-contrast,var(--color-paper))]')
  })

  it('offers Personal LearnScope from a branded employer context', () => {
    render(
      <MemoryRouter initialEntries={['/organisation/learning?org=acme']}>
        <AppHeader hideNavLinks contextExitHref="/dashboard" />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(screen.getByRole('navigation', { name: 'Switch workspace' })).toBeVisible()
    expect(screen.getByRole('group', { name: 'Learning workspaces' })).toBeVisible()
    expect(screen.queryByRole('group', { name: 'Administration' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Personal LearnScope' })).toHaveAttribute('href', '/dashboard')
    expect(screen.queryByText('Personal account')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'menu.profile' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'menu.help' })).toBeVisible()
  })

  it('groups learner-owned destinations under Personal account only in the personal workspace', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppHeader />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(screen.getByText('Personal account')).toBeVisible()
    expect(screen.getByRole('link', { name: 'menu.profile' })).toHaveAttribute('href', '/profile')
    expect(screen.getByRole('link', { name: 'menu.connectedApps' })).toHaveAttribute('href', '/profile/connected-accounts')
    expect(screen.getByRole('link', { name: 'menu.privacySettings' })).toHaveAttribute('href', '/profile/privacy')
    expect(screen.getByRole('link', { name: 'menu.importSkills' })).toHaveAttribute('href', '/profile/import')
    expect(screen.getByRole('link', { name: 'menu.help' })).toHaveAttribute('href', '/help')
  })

  it('lists every employer LMS and identifies the active workspace', async () => {
    authMock.value = {
      ...authMock.value,
      employerMemberships: [
        { employer_id: 'employer-1', role: 'member' },
        { employer_id: 'employer-2', role: 'member' },
      ],
    }
    databaseMock.organisationRows = [
      { id: 'employer-1', name: 'Acme Stores', slug: 'acme', logo_url: null },
      { id: 'employer-2', name: 'Northwind', slug: 'northwind', logo_url: 'https://example.com/northwind.png' },
    ]

    render(
      <MemoryRouter initialEntries={['/organisation/learning?org=acme']}>
        <AppHeader hideNavLinks contextExitHref="/dashboard" />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(await screen.findByRole('link', { name: 'Acme Stores' })).toHaveAttribute('href', '/organisations/acme')
    expect(screen.getByRole('link', { name: 'Acme Stores' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Northwind' })).toHaveAttribute('href', '/organisations/northwind')
    expect(screen.getByRole('link', { name: 'Personal LearnScope' })).not.toHaveAttribute('aria-current')
  })

  it('shows a learner workspace and one organisation console entry for its administration', async () => {
    authMock.value = {
      ...authMock.value,
      employerMemberships: [{ employer_id: 'employer-1', role: 'admin' }],
    }
    databaseMock.organisationRows = [
      { id: 'employer-1', name: 'Acme Stores', slug: 'acme', logo_url: null },
    ]

    render(
      <MemoryRouter initialEntries={['/organisation/learning?org=acme']}>
        <AppHeader hideNavLinks contextExitHref="/dashboard" />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(await screen.findByRole('link', { name: 'Acme Stores' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Organisation console' })).toHaveAttribute('href', '/organisation')
  })

  it('separates learner-facing workspaces from organisation and platform administration', async () => {
    authMock.value = {
      ...authMock.value,
      isPlatformAdmin: true,
      organisationMemberships: [{ organisation_id: 'employer-1', role: 'admin' }],
      employerMemberships: [{ employer_id: 'employer-1', role: 'admin' }],
    }
    databaseMock.organisationRows = [{ id: 'employer-1', name: 'Acme Stores', slug: 'acme', logo_url: null }]

    render(
      <MemoryRouter initialEntries={['/organisation?org=employer-1']}>
        <AppHeader hideNavLinks />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    const learningWorkspaces = screen.getByRole('group', { name: 'Learning workspaces' })
    const administration = screen.getByRole('group', { name: 'Administration' })

    expect(within(learningWorkspaces).getByRole('link', { name: 'Personal LearnScope' })).toBeVisible()
    expect(await within(learningWorkspaces).findByRole('link', { name: 'Acme Stores' })).toBeVisible()
    expect(within(administration).getByRole('link', { name: 'Organisation console' })).toHaveAttribute('href', '/organisation')
    expect(within(administration).queryByRole('link', { name: 'Acme Stores' })).not.toBeInTheDocument()
    expect(within(administration).getByRole('link', { name: 'menu.platformConsole' })).toHaveAttribute('href', '/admin')
    expect(learningWorkspaces.compareDocumentPosition(administration) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByText('Personal account')).not.toBeInTheDocument()
  })
})

describe('AppHeader notifications', () => {
  it('opens the account-wide drawer with the notification action directly available', () => {
    render(
      <MemoryRouter initialEntries={['/organisation/learning?org=acme']}>
        <AppHeader
          brandName="Acme"
          brandHomeHref="/organisation/learning?org=acme"
        />
      </MemoryRouter>
    )

    const bell = screen.getByRole('button', { name: 'Actions, 1 pending' })
    bell.focus()
    fireEvent.click(bell)

    expect(refreshPendingActionCount).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
    expect(screen.getAllByText('Acme')).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'Start course' })).toHaveAttribute('href', '/actions#assigned-training')
    expect(screen.queryByRole('button', { name: /View all/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Close notifications' }))
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument()
    expect(bell).toHaveFocus()
  })
})

describe('AppHeader People link', () => {
  it('is hidden for a learner with no connections and no one to manage', () => {
    render(<MemoryRouter initialEntries={['/dashboard']}><AppHeader /></MemoryRouter>)
    expect(screen.queryByRole('link', { name: 'nav.people' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(screen.queryByRole('link', { name: 'menu.connections' })).not.toBeInTheDocument()
  })

  it('leads a manager to the People page and stays current on a team member', () => {
    authMock.value = { ...authMock.value, managerContexts: [{ employerId: 'employer-1', employerName: 'Acme' }] }
    render(<MemoryRouter initialEntries={['/team/member-1']}><AppHeader /></MemoryRouter>)
    const link = screen.getByRole('link', { name: 'nav.people' })
    expect(link).toHaveAttribute('href', '/connections')
    expect(link.className).toContain('font-medium')
    expect(screen.queryByRole('link', { name: 'nav.team' })).not.toBeInTheDocument()
  })
})

it('uses the same manager visibility rules in mobile tabs', async () => {
  vi.stubEnv('MODE', 'mobile')
  try {
    const header = () => <MemoryRouter initialEntries={['/dashboard']}><AppHeader /></MemoryRouter>
    const { rerender } = render(header())
    expect(screen.getByText('nav.home').closest('nav')).toHaveClass('device-tabs')
    expect(screen.getByRole('link', { name: 'Capture' })).toHaveAttribute('href', '/dashboard')
    const more = screen.getByRole('button', { name: 'nav.more' })
    fireEvent.click(more)
    expect(screen.getByRole('dialog', { name: 'nav.more' })).toBeVisible()
    expect(screen.getByText('nav.home')).not.toHaveAttribute('aria-current')
    expect(screen.getByText('nav.experience')).toHaveAttribute('href', '/experience')
    expect(screen.queryByText('nav.people')).toBeNull()
    authMock.value.managerContexts = [{ id: 'manager' }]
    rerender(header())
    expect(await screen.findByText('nav.people')).toHaveAttribute('href', '/connections')
    fireEvent.keyDown(more, { key: 'Escape' })
    expect(more).toHaveFocus()
    expect(screen.queryByText('nav.people')).toBeNull()
    fireEvent.click(screen.getByText('nav.skills'))
    expect(screen.getByText('nav.skills')).toHaveAttribute('aria-current', 'page')
  } finally {
    vi.unstubAllEnvs()
  }
})

describe('AppHeader main links', () => {
  it('offers Skills and Learning to a brand-new learner with nothing in either', () => {
    render(<MemoryRouter initialEntries={['/dashboard']}><AppHeader /></MemoryRouter>)
    const nav = screen.getByRole('navigation')
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'nav.home', 'nav.skills', 'nav.experience', 'nav.learning', 'nav.plans',
    ])
  })

  it('stays current on a sub-page: a skill under Skills, the catalogue and a course under Learning', () => {
    render(<MemoryRouter initialEntries={['/skills/skill-1']}><AppHeader /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'nav.skills' }).className).toContain('font-medium')
    cleanup()
    render(<MemoryRouter initialEntries={['/training']}><AppHeader /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'nav.learning' }).className).toContain('font-medium')
    cleanup()
    render(<MemoryRouter initialEntries={['/courses/course-1/learn']}><AppHeader /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'nav.learning' }).className).toContain('font-medium')
    expect(screen.getByRole('link', { name: 'nav.home' }).className).not.toContain('font-medium')
  })
})

it('warns a mobile user when logout fails', async () => {
  vi.stubEnv('MODE', 'mobile')
  try {
    authMock.value.signOut.mockResolvedValueOnce({ error: Error('offline') })
    render(<MemoryRouter><AppHeader /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    fireEvent.click(screen.getByText('menu.logout'))
    expect(await screen.findByRole('alert')).toHaveTextContent('still be signed in')
  } finally {
    vi.unstubAllEnvs()
  }
})
