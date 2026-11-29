import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { english } from '../lib/i18n/translations'

const goals = [
  { id: 'g1', title: 'Total push-ups per day', status: 'active', metric: 'push_ups', measure_kind: 'count', unit: 'push-ups', direction: 'higher', aggregation: 'total', period: 'day', target_value: null, target_date: null, started_on: '2026-11-07', tracker_question: 'How many?' },
  { id: 'g0', title: 'Old goal', status: 'replaced', closed_on: '2026-11-01', metric: 'push_ups', measure_kind: 'count', unit: 'push-ups', aggregation: 'total', period: 'day', target_value: 10, started_on: '2026-10-01' },
]

vi.mock('../lib/skillGoals', () => ({ listSkillGoals: vi.fn(() => Promise.resolve(goals)), logGoalEntry: vi.fn() }))
vi.mock('./SkillGoalEntryForm', () => ({ default: () => <form aria-label="Log entry" /> }))
vi.mock('./SkillGoalEntriesModal', () => ({ default: () => null }))
vi.mock('./SkillGoalModal', () => ({
  default: ({ goal, initialText }) => <div role="dialog" aria-label={`Editing ${goal?.title ?? 'new goal'}`}>{initialText}</div>,
}))
const suggestNextStep = vi.fn()
vi.mock('../lib/nextStepSuggestions', () => ({ suggestNextStep: (...args) => suggestNextStep(...args) }))
vi.mock('../context/LanguageContext', async () => {
  const { english } = await import('../lib/i18n/translations')
  const t = (key, params) => {
    const value = key.split('.').reduce((v, part) => v?.[part], english) ?? key
    return typeof value === 'string' && params ? value.replace(/\{(\w+)\}/g, (m, name) => (name in params ? params[name] : m)) : value
  }
  return { useLanguage: () => ({ language: 'en', setLanguage: vi.fn(), t }) }
})

const { default: SkillGoalsSection } = await import('./SkillGoalsSection')

afterEach(cleanup)

function renderSection(props = {}) {
  return render(
    <SkillGoalsSection
      skill={{ id: 'skill-1', name: 'Push ups' }}
      user={{ id: 'me' }}
      actor={{ name: 'Me', email: 'me@example.com' }}
      statements={[]}
      onActivitiesChanged={vi.fn()}
      onSetLevelTarget={vi.fn()}
      {...props}
    />,
  )
}

describe('opening a goal for editing from elsewhere', () => {
  it('opens the requested goal once the goals have loaded, then lets the page forget the request', async () => {
    const onEditGoalOpened = vi.fn()
    renderSection({ editGoalId: 'g1', onEditGoalOpened })
    expect(await screen.findByRole('dialog', { name: 'Editing Total push-ups per day' })).toBeInTheDocument()
    expect(onEditGoalOpened).toHaveBeenCalledTimes(1)
  })

  it('opens nothing for a goal that is no longer active', async () => {
    const onEditGoalOpened = vi.fn()
    renderSection({ editGoalId: 'g0', onEditGoalOpened })
    await screen.findByText('Total push-ups per day')
    // The request is let go in an effect after the goals arrive, which can
    // land a moment after they're on screen.
    await waitFor(() => expect(onEditGoalOpened).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens nothing without a request', async () => {
    renderSection()
    await screen.findByText('Total push-ups per day')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('a goal on the skill page', () => {
  it('is the Home tile: the entry form waits behind Log progress', async () => {
    renderSection()
    await screen.findByText('Total push-ups per day')
    expect(screen.queryByRole('form', { name: 'Log entry' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: english.skillGoals.dashboard.logButton }))
    expect(screen.getByRole('form', { name: 'Log entry' })).toBeInTheDocument()
  })

  it('keeps editing the goal and seeing its entries on the tile', async () => {
    renderSection()
    await screen.findByText('Total push-ups per day')
    expect(screen.getByRole('button', { name: english.skillGoals.seeEntries.replace('{count}', '0') })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: english.skillGoals.edit }))
    expect(screen.getByRole('dialog', { name: 'Editing Total push-ups per day' })).toBeInTheDocument()
  })
})

describe('suggesting a next step', () => {
  it('sends the skill’s levels, target, goals and activities, then starts a chosen goal or activity', async () => {
    suggestNextStep.mockResolvedValue({
      summary: 'Nearly Capable.',
      goals: [{ text: '50 push-ups a day', reason: 'A step up.' }],
      activities: [{ title: 'Try diamond push-ups', reason: 'Variety.' }],
    })
    const onLogActivity = vi.fn()
    const target = { target_level: 3, target_date: null }
    renderSection({ practicalLevel: 2, knowledgeLevel: 1, target, onLogActivity })
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest a next step' }))
    expect(await screen.findByText('Nearly Capable.')).toBeInTheDocument()
    expect(suggestNextStep).toHaveBeenCalledWith(expect.objectContaining({ practicalLevel: 2, knowledgeLevel: 1, target, goals, language: 'en' }))

    fireEvent.click(screen.getByRole('button', { name: 'Log it once done: Try diamond push-ups' }))
    expect(onLogActivity).toHaveBeenCalledWith('Try diamond push-ups')

    fireEvent.click(screen.getByRole('button', { name: 'Set this goal: 50 push-ups a day' }))
    expect(screen.getByRole('dialog', { name: 'Editing new goal' })).toHaveTextContent('50 push-ups a day')
  })
})
