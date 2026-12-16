import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/supabaseClient', () => ({ supabase: {} }))
vi.mock('../context/LanguageContext', async () => {
  const { english } = await import('../lib/i18n/translations')
  const t = (key, params) => {
    const value = key.split('.').reduce((v, part) => v?.[part], english) ?? key
    return params ? value.replace(/\{(\w+)\}/g, (m, name) => (name in params ? params[name] : m)) : value
  }
  return { useLanguage: () => ({ language: 'en', setLanguage: vi.fn(), t }) }
})

import { OverviewStrip } from './Dashboard'
import { FocusPanel } from '../components/SkillsMomentum'

afterEach(cleanup)

function renderWithRouter(ui) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('dashboard focus hierarchy', () => {
  it('turns the first recommendation into one specific primary action', () => {
    renderWithRouter(
      <FocusPanel
        recommendation={{
          skill: { id: 'skill-1', name: 'Facilitation' },
          item: {
            label: 'Add practical evidence',
            description: 'Capture an example from your recent work.',
          },
        }}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Add practical evidence' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Continue with Facilitation/ })).toHaveAttribute(
      'href',
      '/skills/skill-1',
    )
  })

  it('keeps earlier progress behind a link under the latest, opening it in place', () => {
    const growth = (id, name) => ({ id, skill_id: `skill-${id}`, skills: { name }, level: 3, previousLevel: 2, assessed_at: '2026-11-01T10:00:00Z' })
    renderWithRouter(<FocusPanel recentGrowth={growth('a', 'Facilitation')} moreGrowth={[growth('b', 'Coaching'), growth('c', 'Writing')]} />)

    expect(screen.queryByText('Coaching')).not.toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: /Show more recent progress \(2\)/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: /Coaching/ })).toHaveAttribute('href', '/skills/skill-b')
    expect(screen.getByRole('link', { name: /Writing/ })).toHaveAttribute('href', '/skills/skill-c')
  })

  it('describes a level change only as a step up when the level actually rose', () => {
    const growth = (level, previousLevel) => ({ id: 'a', skill_id: 'skill-a', skills: { name: 'Facilitation' }, level, previousLevel, assessed_at: '2026-11-01T10:00:00Z' })

    renderWithRouter(<FocusPanel recentGrowth={growth(3, 2)} />)
    expect(screen.getByText('Developing → Capable')).toBeInTheDocument()
    cleanup()

    renderWithRouter(<FocusPanel recentGrowth={growth(2, 2)} />)
    expect(screen.getByText('Reassessed: still Developing')).toBeInTheDocument()
    cleanup()

    renderWithRouter(<FocusPanel recentGrowth={growth(2, 3)} />)
    expect(screen.getByText('Reassessed at Developing (was Capable)')).toBeInTheDocument()
    cleanup()

    renderWithRouter(<FocusPanel recentGrowth={growth(2, null)} />)
    expect(screen.getByText('New → Developing')).toBeInTheDocument()
  })

  it('has no such link when there is no earlier progress', () => {
    const growth = { id: 'a', skill_id: 'skill-a', skills: { name: 'Facilitation' }, level: 3, previousLevel: 2, assessed_at: '2026-11-01T10:00:00Z' }
    renderWithRouter(<FocusPanel recentGrowth={growth} />)
    expect(screen.queryByRole('button', { name: /more recent progress/i })).not.toBeInTheDocument()
  })

  it('offers a useful fallback when every skill recommendation is complete', () => {
    renderWithRouter(<FocusPanel />)

    expect(screen.getByRole('heading', { name: 'Choose where to grow next' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Review your skills/ })).toHaveAttribute('href', '/skills')
  })

  it('keeps inventory as navigable supporting context', () => {
    renderWithRouter(
      <OverviewStrip counts={{ skills: 4, experience: 2, courses: 3, connections: 6 }} />,
    )

    expect(screen.getByRole('link', { name: /4\s*Skills\s*tracked/ })).toHaveAttribute('href', '/skills')
    expect(screen.getByRole('link', { name: /6\s*Connections\s*people/ })).toHaveAttribute(
      'href',
      '/connections',
    )
  })
})


it('opens the mobile log and shows My team only to managers', async () => {
  const { default: HomeActions } = await import('../mobile/HomeActions')
  const onLog = vi.fn()
  const actions = manager => <MemoryRouter><HomeActions hasSkills manager={manager} onLog={onLog} /></MemoryRouter>
  const { rerender } = render(actions(false))
  expect(screen.queryByRole('link')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Log activity' }))
  expect(onLog).toHaveBeenCalledOnce()
  rerender(actions(true))
  expect(screen.getByRole('link', { name: 'My team' })).toHaveAttribute('href', '/team')
})
