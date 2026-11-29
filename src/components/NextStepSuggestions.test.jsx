import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../context/LanguageContext', () => import('../test/languageMock'))

const { default: NextStepSuggestions } = await import('./NextStepSuggestions')

afterEach(cleanup)

const suggestions = {
  summary: 'You are close to Capable.',
  goals: [{ text: 'Run 5 km in under 27 minutes', reason: 'You beat 30 minutes.' }],
  activities: [{ title: 'Do a 20-minute interval run', reason: 'Builds speed.' }],
}

function renderPanel(props = {}) {
  const handlers = { onUseGoal: vi.fn(), onLogActivity: vi.fn(), onRetry: vi.fn(), onClose: vi.fn() }
  render(<NextStepSuggestions suggestions={suggestions} loading={false} error={null} {...handlers} {...props} />)
  return handlers
}

describe('NextStepSuggestions', () => {
  it('shows each suggestion with why, and hands a chosen one on', () => {
    const handlers = renderPanel()
    expect(screen.getByText('You are close to Capable.')).toBeInTheDocument()
    expect(screen.getByText('You beat 30 minutes.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set this goal: Run 5 km in under 27 minutes' }))
    expect(handlers.onUseGoal).toHaveBeenCalledWith('Run 5 km in under 27 minutes')
    fireEvent.click(screen.getByRole('button', { name: 'Log it once done: Do a 20-minute interval run' }))
    expect(handlers.onLogActivity).toHaveBeenCalledWith('Do a 20-minute interval run')
    fireEvent.click(screen.getByRole('button', { name: 'Suggest again' }))
    expect(handlers.onRetry).toHaveBeenCalled()
  })

  it('says it is working, then shows an error if it failed', () => {
    renderPanel({ suggestions: null, loading: true })
    expect(screen.getByRole('status')).toHaveTextContent('Looking at your levels')
    cleanup()
    renderPanel({ suggestions: null, error: 'Failed to suggest a next step.' })
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to suggest a next step.')
  })
})
