import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/supabaseClient', () => {
  const chain = { select: () => chain, eq: () => Promise.resolve({ data: [] }) }
  return { supabase: { from: () => chain } }
})
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }))
vi.mock('../../context/LanguageContext', () => import('../../test/languageMock'))
vi.mock('../../lib/skillLibrary', () => ({
  listLibrarySkills: () => Promise.resolve([{ id: 'lib-1', name: 'Public Speaking' }]),
  listLibrarySkillIdsForTags: () => Promise.resolve([]),
}))
vi.mock('../../lib/skillTags', () => ({ listTags: () => Promise.resolve([]) }))

const { default: SkillsToLearnStep } = await import('./SkillsToLearnStep')

afterEach(cleanup)

describe('SkillsToLearnStep', () => {
  it('offers Finish only once a skill is ticked; Skip is the way on without one', async () => {
    const onDone = vi.fn()
    render(<SkillsToLearnStep onDone={onDone} />)
    const skill = await screen.findByRole('checkbox', { name: 'Public Speaking' })
    expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled()

    fireEvent.click(skill)
    expect(screen.getByRole('button', { name: /Add 1 skill/ })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onDone).toHaveBeenCalled()
  })
})
