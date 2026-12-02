import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../context/LanguageContext', () => import('../test/languageMock'))
const suggestSkillMeaning = vi.fn()
const saveSkillMeaning = vi.fn(() => Promise.resolve())
const rewriteLevelGuides = vi.fn(() => Promise.resolve({ practical_level_guide: ['1', '2', '3', '4', '5'] }))
vi.mock('../lib/skillMeaning', async (original) => ({
  ...(await original()),
  suggestSkillMeaning: (...args) => suggestSkillMeaning(...args),
  saveSkillMeaning: (...args) => saveSkillMeaning(...args),
  rewriteLevelGuides: (...args) => rewriteLevelGuides(...args),
}))

const { default: SkillMeaning } = await import('./SkillMeaning')

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const guide = ['a', 'b', 'c', 'd', 'e']

describe('SkillMeaning', () => {
  it('shows a library skill’s shared description, with nothing to edit', () => {
    render(<SkillMeaning skill={{ id: 's1', name: 'Dutch', meaning: 'The Dutch language.', meaning_is_shared: true }} onChange={vi.fn()} />)
    expect(screen.getByText('The Dutch language.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('lets the learner pick a meaning for an ambiguous name, save it, and rewrite the level descriptions', async () => {
    suggestSkillMeaning.mockResolvedValue({
      meaning: 'Python programming.',
      ambiguous: true,
      options: ['Python programming.', 'Keeping pet pythons.'],
    })
    const onChange = vi.fn()
    const skill = { id: 's1', name: 'Python', meaning: null, meaning_is_shared: false, practical_level_guide: guide }
    render(<SkillMeaning skill={skill} onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: 'Say what this skill means' }))
    fireEvent.click(screen.getByRole('button', { name: 'Suggest with AI' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Keeping pet pythons.' }))
    expect(screen.getByLabelText('What "Python" means')).toHaveValue('Keeping pet pythons.')

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveSkillMeaning).toHaveBeenCalledWith('s1', 'Keeping pet pythons.'))
    expect(onChange).toHaveBeenCalledWith({ meaning: 'Keeping pet pythons.', description: 'Keeping pet pythons.' })

    fireEvent.click(await screen.findByRole('button', { name: 'Rewrite them' }))
    await waitFor(() => expect(rewriteLevelGuides).toHaveBeenCalledWith(skill))
    expect(onChange).toHaveBeenLastCalledWith({ practical_level_guide: ['1', '2', '3', '4', '5'] })
  })

  it('doesn’t offer a rewrite when there are no level descriptions yet', async () => {
    render(<SkillMeaning skill={{ id: 's1', name: 'Dutch', meaning: null, meaning_is_shared: false }} onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Say what this skill means' }))
    fireEvent.change(screen.getByLabelText('What "Dutch" means'), { target: { value: 'The Dutch language.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveSkillMeaning).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Rewrite them' })).not.toBeInTheDocument()
  })

  it('can rewrite level descriptions written before the skill had its meaning', async () => {
    const onChange = vi.fn()
    const skill = { id: 's1', name: 'Dutch', meaning: 'The Dutch language.', meaning_is_shared: false, practical_level_guide: guide }
    render(<SkillMeaning skill={skill} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rewrite level descriptions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Rewrite them' }))
    await waitFor(() => expect(rewriteLevelGuides).toHaveBeenCalledWith(skill))
    expect(onChange).toHaveBeenLastCalledWith({ practical_level_guide: ['1', '2', '3', '4', '5'] })
  })
})
