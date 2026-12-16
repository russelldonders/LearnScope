import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const inserts = []
vi.mock('../lib/supabaseClient', () => {
  const from = (table) => {
    const chain = {
      insert: (values) => {
        inserts.push({ table, values })
        return chain
      },
      update: () => chain,
      select: () => chain,
      eq: () => Promise.resolve({ error: null }),
      single: () => Promise.resolve({ data: { id: 'assessment-1' }, error: null }),
    }
    return chain
  }
  return { supabase: { from } }
})
vi.mock('../context/LanguageContext', () => import('../test/languageMock'))
vi.mock('../lib/knowledgeLevelGuide', () => ({ ensureKnowledgeLevelGuide: () => Promise.resolve([]) }))
vi.mock('../lib/practicalLevelGuide', () => ({ ensurePracticalLevelGuide: () => Promise.resolve([]) }))

const { default: SelfAssessSection } = await import('./SelfAssessSection')

const SKILL = { id: 'skill-1', name: 'UX Design', lifecycle_stage: 'identified' }

afterEach(() => {
  cleanup()
  inserts.length = 0
})

describe('SelfAssessSection', () => {
  it('starts with no level chosen and saves nothing until one is picked', async () => {
    const onAssessed = vi.fn()
    render(<SelfAssessSection skill={SKILL} user={{ id: 'me' }} axis="practical" onAssessed={onAssessed} submitLabel="Save & Close" />)

    const save = screen.getByRole('button', { name: 'Save & Close' })
    expect(save).toBeDisabled()
    expect(screen.getByText('Choose a level to save it.')).toBeInTheDocument()
    fireEvent.submit(save.closest('form'))
    expect(inserts).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: /Capable/ }))
    expect(save).toBeEnabled()
    expect(screen.queryByText('Choose a level to save it.')).not.toBeInTheDocument()
    fireEvent.click(save)
    await waitFor(() => expect(onAssessed).toHaveBeenCalled())
    expect(inserts[0]).toMatchObject({ table: 'skill_assessments', values: { level: 3, axis: 'practical' } })
  })

  it('opens on the existing self-assessment when there is one', () => {
    render(<SelfAssessSection skill={SKILL} user={{ id: 'me' }} axis="knowledge" currentLevel={4} onAssessed={vi.fn()} submitLabel="Save" />)
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(screen.queryByText('Choose a level to save it.')).not.toBeInTheDocument()
  })
})
