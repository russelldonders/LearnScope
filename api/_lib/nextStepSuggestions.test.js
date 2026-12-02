import { describe, expect, it } from 'vitest'
import { buildNextStepRequest, normalizeNextStep } from './nextStepSuggestions.js'

const body = {
  language: 'en',
  today: '2026-11-29',
  skill: {
    name: 'Running',
    practicalLevel: 2,
    knowledgeLevel: 3,
    targetLevel: 3,
    targetDate: '2027-03-01',
    practicalGuide: ['a', 'b', 'c', 'd', 'e'],
  },
  goals: [
    { title: 'Run 5 km in under 30 minutes', status: 'achieved', progress: 'best so far 28:40; target 30:00', closed_on: '2026-11-01' },
    { title: 'Run 3 times a week', status: 'active', progress: 'this week 2 of 3' },
    { title: 'No status', status: 'nonsense' },
  ],
  activities: [{ title: 'Morning run', date: '2026-11-28', detail: '5 km' }, { title: 'No date' }],
}

describe('buildNextStepRequest', () => {
  it('needs a skill name', () => {
    expect(buildNextStepRequest({ skill: {} }).error).toBeTruthy()
  })

  it('tells the model where the learner is, their goals and recent activity', () => {
    const request = buildNextStepRequest(body, '2026-11-29')
    expect(request.prompt).toContain('"Running"')
    expect(request.prompt).toContain('Practical ability: level 2 of 5 (Developing)')
    expect(request.prompt).toContain('Knowledge: level 3 of 5 (Familiar)')
    expect(request.prompt).toContain('practical level 3 (Capable) by 2027-03-01')
    expect(request.prompt).toContain('  2 (current). b')
    expect(request.prompt).toContain('"Run 5 km in under 30 minutes" (achieved, ended 2026-11-01) -- best so far 28:40')
    expect(request.prompt).toContain('- 2026-11-28: Morning run (5 km)')
    // Malformed goals and activities are left out.
    expect(request.prompt).not.toContain('No status')
    expect(request.prompt).not.toContain('No date')
    expect(request.activeTitles).toEqual(['Run 3 times a week'])
  })

  it('asks for something different from suggestions already shown', () => {
    expect(buildNextStepRequest(body, '2026-11-29').prompt).not.toContain('already seen')
    const request = buildNextStepRequest({ ...body, shown: ['Run on hills', 42, ''] }, '2026-11-29')
    expect(request.prompt).toContain('clearly different from each of them: "Run on hills".')
  })

  it('names the next level when there is no target', () => {
    const request = buildNextStepRequest({ ...body, skill: { name: 'Running', practicalLevel: 4 } }, '2026-11-29')
    expect(request.prompt).toContain('the next stage is practical level 5 (Expert)')
    expect(request.prompt).toContain('Knowledge: not assessed yet')
  })
})

describe('normalizeNextStep', () => {
  const request = { activeTitles: ['Run 3 times a week'] }

  it('keeps one goal and one activity with reasons, skipping repeats of current goals', () => {
    const result = normalizeNextStep({
      goals: [
        { text: 'run 3 times a week', reason: 'Already a goal' },
        { text: 'Run 10 km', reason: '' },
        { text: 'Run 5 km in under 27 minutes', reason: 'You beat 30 minutes.' },
        { text: 'Run 8 km', reason: 'One too many.' },
      ],
      activities: [
        { title: 'Do a 20-minute interval run', reason: 'Speed.' },
        { title: 'Try a hill run', reason: 'One too many.' },
      ],
    }, request)
    expect(result).toEqual({
      goals: [{ text: 'Run 5 km in under 27 minutes', reason: 'You beat 30 minutes.' }],
      activities: [{ title: 'Do a 20-minute interval run', reason: 'Speed.' }],
    })
  })

  it('asks for one short, broad goal and activity, without exact numbers', () => {
    const { prompt } = buildNextStepRequest(body, '2026-11-29')
    expect(prompt).toContain('one new goal, at most 6 words')
    expect(prompt).toContain('one kind of practice to try this week, at most 5 words')
    expect(prompt).toContain('no exact numbers, times, distances or dates')
  })

  it('is null when nothing usable came back', () => {
    expect(normalizeNextStep({ goals: [], activities: [] }, request)).toBeNull()
  })
})
