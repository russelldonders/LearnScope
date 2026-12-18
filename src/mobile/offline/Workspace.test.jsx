import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import Workspace from './Workspace'

vi.mock('../../lib/supabaseClient', () => ({ supabase: {} }))
vi.mock('../../context/LanguageContext', () => ({ useLanguage: () => ({ t: key => key }) }))
afterEach(cleanup)

function setup() {
  const vault = {
    state: {
      tasks: [], lessons: [], people: [{ member: 'm', skill: 's', label: 'Learner · Skill', version: 'v1' }],
      snapshot: {
        verified: Date.now(), name: 'Test', skills: [{ id: 's', name: 'My skill' }],
        goals: [{ id: 'g', skill_id: 's', measure_kind: 'count', title: 'Reps', unit: 'times', skills: { name: 'My skill' } }],
      },
    },
    attach: vi.fn(async file => ({ id: 'f', name: file.name })),
  }
  const sync = vi.fn()
  render(<Workspace state={vault.state} offline sync={sync} run={async fn => { await fn(vault); return true }} />)
  return { vault, sync }
}

it('saves an activity with evidence locally without trying to send offline', async () => {
  vi.stubEnv('MODE', 'mobile')
  try {
    const { vault, sync } = setup()
    fireEvent.change(screen.getByLabelText('Skill'), { target: { value: 's' } })
    fireEvent.change(screen.getByLabelText('What did you do?'), { target: { value: 'Fitted carpet' } })
    fireEvent.click(screen.getByText('+ Add evidence'))
    fireEvent.change(screen.getByLabelText('Take photo'), { target: { files: [new File(['test'], 'floor.jpg')] } })
    fireEvent.click(screen.getByText('Save for sync'))
    await waitFor(() => expect(vault.state.tasks).toHaveLength(1))
    expect(vault.state.tasks[0]).toMatchObject({ kind: 'activity', skill: 's', files: [{ name: 'floor.jpg' }] })
    expect(sync).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(/Pending/))
    expect(screen.getByText('Fitted carpet')).toBeVisible()
  } finally { vi.unstubAllEnvs() }
})

it('stores a prepared observation against its exact membership and skill', async () => {
  const { vault } = setup()
  fireEvent.change(screen.getByLabelText('Record'), { target: { value: 'observation' } })
  fireEvent.change(screen.getByLabelText('Learner and skill'), { target: { value: 'm/s' } })
  fireEvent.change(screen.getByLabelText('Observed level'), { target: { value: '3' } })
  fireEvent.click(screen.getByText('Save for sync'))
  await waitFor(() => expect(vault.state.tasks[0]).toMatchObject({ kind: 'observation', member: 'm', skill: 's', level: 3, version: 'v1' }))
})

it('validates a count measurement using the selected goal', async () => {
  const { vault } = setup()
  fireEvent.change(screen.getByLabelText('Record'), { target: { value: 'goal' } })
  fireEvent.change(screen.getByLabelText('Goal'), { target: { value: 'g' } })
  fireEvent.change(screen.getByLabelText('Value (times)'), { target: { value: '5' } })
  fireEvent.click(screen.getByText('Save for sync'))
  await waitFor(() => expect(vault.state.tasks[0]).toMatchObject({ kind: 'goal', skill: 's', reading: { value: '5' } }))
})
