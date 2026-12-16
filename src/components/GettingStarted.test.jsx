import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GettingStarted from './GettingStarted'

vi.mock('../context/LanguageContext', () => import('../test/languageMock'))

afterEach(cleanup)

const steps = (overrides = {}) => [
  { key: 'skill', title: 'Add a skill you already have', done: true, actionLabel: 'Add a skill', onAction: vi.fn() },
  { key: 'role', title: 'Record your current role', done: false, actionLabel: 'Add your role', onAction: vi.fn() },
  { key: 'activity', title: 'Log something you did', done: false, actionLabel: 'Log it', onAction: vi.fn(), blockedReason: overrides.activityBlocked },
]

describe('GettingStarted', () => {
  it('shows progress, marks done steps and offers an action for each one left', () => {
    const list = steps()
    render(<GettingStarted steps={list} onHide={vi.fn()} />)
    expect(screen.getByText('1 of 3 done')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Getting started' })).toHaveAttribute('aria-valuenow', '1')

    const items = screen.getAllByRole('listitem')
    expect(within(items[0]).getByText('(Done)')).toBeInTheDocument()
    expect(within(items[0]).queryByRole('button')).not.toBeInTheDocument()

    fireEvent.click(within(items[1]).getByRole('button', { name: 'Add your role' }))
    expect(list[1].onAction).toHaveBeenCalled()
  })

  it('says why a step cannot be taken yet', () => {
    render(<GettingStarted steps={steps({ activityBlocked: 'Add a skill first.' })} onHide={vi.fn()} />)
    const item = screen.getAllByRole('listitem')[2]
    expect(within(item).getByText('Add a skill first.')).toBeInTheDocument()
    expect(within(item).getByRole('button', { name: 'Log it' })).toBeDisabled()
  })

  it('can be hidden', () => {
    const onHide = vi.fn()
    render(<GettingStarted steps={steps()} onHide={onHide} />)
    fireEvent.click(screen.getByRole('button', { name: 'Hide this list' }))
    expect(onHide).toHaveBeenCalled()
  })
})
