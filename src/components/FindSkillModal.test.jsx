import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const inserts = []
vi.mock('../lib/supabaseClient', () => {
  const from = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      insert: (values) => {
        inserts.push({ table, values })
        return chain
      },
      single: () => Promise.resolve({ data: table === 'skill_library' ? { id: 'lib-new' } : { id: 'skill-new', name: 'Python', library_skill_id: 'lib-new' }, error: null }),
      then: (resolve) => resolve({ data: [], error: null }),
    }
    return chain
  }
  return { supabase: { from } }
})
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }))
vi.mock('../context/LanguageContext', () => import('../test/languageMock'))
vi.mock('../lib/skillLibrary', () => ({
  listLibrarySkills: () => Promise.resolve([]),
  isDuplicateLibrarySkillError: () => false,
  duplicateLibrarySkillMessage: () => '',
}))
vi.mock('../lib/skillTags', () => ({ listTags: () => Promise.resolve([]), addTagToSkill: vi.fn(), suggestTags: () => Promise.resolve([]) }))
vi.mock('../lib/knowledgeLevelGuide', () => ({ ensureKnowledgeLevelGuide: () => Promise.resolve([]) }))
vi.mock('../lib/practicalLevelGuide', () => ({ ensurePracticalLevelGuide: () => Promise.resolve([]) }))
vi.mock('./SelfAssessSection', () => ({ default: () => <p>Rate it</p> }))
const suggestSkillMeaning = vi.fn()
vi.mock('../lib/skillMeaning', async (original) => ({ ...(await original()), suggestSkillMeaning: (...args) => suggestSkillMeaning(...args) }))

Element.prototype.scrollTo ??= () => {}

const { default: FindSkillModal } = await import('./FindSkillModal')

afterEach(() => {
  cleanup()
  inserts.length = 0
  suggestSkillMeaning.mockReset()
})

async function startCreating(name) {
  render(<FindSkillModal onClose={vi.fn()} onCreated={vi.fn()} />)
  fireEvent.change(screen.getByPlaceholderText(/./), { target: { value: name } })
  fireEvent.click(await screen.findByRole('button', { name: `+ Create "${name}"` }))
  fireEvent.click(screen.getByRole('button', { name: 'Personal Interest' }))
}

describe('adding a new skill', () => {
  it('asks which meaning an ambiguous name has, and stores the answer with the skill', async () => {
    suggestSkillMeaning.mockResolvedValue({
      meaning: 'Python programming.',
      ambiguous: true,
      options: ['Python programming.', 'Keeping pet pythons.'],
    })
    await startCreating('Python')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('What do you mean by "Python"?')).toBeInTheDocument()
    expect(inserts).toEqual([])

    // Not chosen yet: asks again rather than guessing.
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose what you mean by "Python".')

    fireEvent.click(screen.getByLabelText('Keeping pet pythons.'))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(inserts[0]).toEqual({
      table: 'skill_library',
      values: { name: 'Python', created_by: 'me', is_private: false, description: 'Keeping pet pythons.' },
    }))
    expect(suggestSkillMeaning).toHaveBeenCalledTimes(1)
  })

  it('stores the meaning without asking when the name is clear', async () => {
    suggestSkillMeaning.mockResolvedValue({ meaning: 'The Dutch language.', ambiguous: false, options: [] })
    await startCreating('Dutch')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(inserts[0]?.values.description).toBe('The Dutch language.'))
    expect(screen.queryByText('What do you mean by "Dutch"?')).not.toBeInTheDocument()
  })
})
