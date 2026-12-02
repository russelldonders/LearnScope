import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../context/LanguageContext', () => import('../test/languageMock'))
const listSkillGoals = vi.fn()
vi.mock('../lib/skillGoals', () => ({ listSkillGoals: (...args) => listSkillGoals(...args) }))
const suggestNextStep = vi.fn()
vi.mock('../lib/nextStepSuggestions', () => ({ suggestNextStep: (...args) => suggestNextStep(...args) }))

const { default: NextStepSuggestions } = await import('./NextStepSuggestions')

afterEach(cleanup)

const suggestions = {
  goals: [{ text: 'Run a little further', reason: 'You beat your last goal.' }],
  activities: [{ title: 'Try an interval run', reason: 'Builds speed.' }],
}
const activeGoal = { id: 'g1', title: 'Run weekly', status: 'active' }
const target = { target_level: 3, target_date: null }

function renderCard() {
  const handlers = { onUseGoal: vi.fn(), onLogActivity: vi.fn() }
  render(
    <NextStepSuggestions
      skill={{ id: 'skill-1', name: 'Running' }}
      statements={[]}
      practicalLevel={2}
      knowledgeLevel={1}
      target={target}
      {...handlers}
    />,
  )
  return handlers
}

beforeEach(() => {
  listSkillGoals.mockReset()
  suggestNextStep.mockReset()
  suggestNextStep.mockResolvedValue(suggestions)
})

describe('NextStepSuggestions', () => {
  it('asks only on request, and suggests a goal to set while the skill has none', async () => {
    listSkillGoals.mockResolvedValue([{ ...activeGoal, status: 'achieved' }])
    const handlers = renderCard()
    expect(suggestNextStep).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Suggest a next step/ }))
    expect(await screen.findByText('Run a little further')).toBeInTheDocument()
    expect(screen.queryByText('Try an interval run')).not.toBeInTheDocument()
    expect(suggestNextStep).toHaveBeenCalledWith(expect.objectContaining({ practicalLevel: 2, knowledgeLevel: 1, target, language: 'en' }))
    fireEvent.click(screen.getByRole('button', { name: /Set this goal/ }))
    expect(handlers.onUseGoal).toHaveBeenCalledWith('Run a little further', [{ ...activeGoal, status: 'achieved' }])
  })

  it('suggests something to try once the skill has a current goal', async () => {
    listSkillGoals.mockResolvedValue([activeGoal])
    const handlers = renderCard()
    fireEvent.click(screen.getByRole('button', { name: /Suggest a next step/ }))
    expect(await screen.findByText('Try an interval run')).toBeInTheDocument()
    expect(screen.queryByText('Run a little further')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Log it once done/ }))
    expect(handlers.onLogActivity).toHaveBeenCalledWith('Try an interval run')
  })

  it('falls back to the other kind when only one came back', async () => {
    listSkillGoals.mockResolvedValue([])
    suggestNextStep.mockResolvedValue({ goals: [], activities: suggestions.activities })
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: /Suggest a next step/ }))
    expect(await screen.findByText('Try an interval run')).toBeInTheDocument()
  })

  it('shows an error with a way to try again', async () => {
    listSkillGoals.mockResolvedValue([])
    suggestNextStep.mockRejectedValue(new Error('Failed to suggest a next step.'))
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: /Suggest a next step/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to suggest a next step.')
    expect(screen.getByRole('button', { name: /Suggest again/ })).toBeInTheDocument()
  })

  it('shows the other suggestion on Next, then asks for new ones not yet shown', async () => {
    listSkillGoals.mockResolvedValue([])
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: /Suggest a next step/ }))
    expect(await screen.findByText('Run a little further')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Next/ }))
    expect(screen.getByText('Try an interval run')).toBeInTheDocument()
    expect(suggestNextStep).toHaveBeenCalledTimes(1)

    suggestNextStep.mockResolvedValue({
      goals: [{ text: 'Run on hills', reason: 'Builds strength.' }],
      activities: [{ title: 'Try a trail run', reason: 'Something new.' }],
    })
    fireEvent.click(screen.getByRole('button', { name: /Next/ }))
    expect(await screen.findByText('Run on hills')).toBeInTheDocument()
    expect(suggestNextStep).toHaveBeenLastCalledWith(expect.objectContaining({ shown: ['Run a little further', 'Try an interval run'] }))
  })

  it('closes back to the prompt', async () => {
    listSkillGoals.mockResolvedValue([])
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: /Suggest a next step/ }))
    expect(await screen.findByText('Run a little further')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Close/ }))
    expect(screen.queryByText('Run a little further')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Suggest a next step/ })).toBeInTheDocument()
  })
})
