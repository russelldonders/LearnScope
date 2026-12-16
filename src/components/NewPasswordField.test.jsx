import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NewPasswordField from './NewPasswordField'

vi.mock('../context/LanguageContext', () => import('../test/languageMock'))

afterEach(cleanup)

describe('NewPasswordField', () => {
  it('states the rule up front and can show what was typed', () => {
    render(<NewPasswordField label="Password" value="secret-phrase" onChange={() => {}} />)
    const input = screen.getByLabelText('Password')
    expect(input).toHaveAttribute('type', 'password')
    expect(input).toHaveAttribute('minLength', '6')
    expect(input).toHaveAccessibleDescription('At least 6 characters. A longer phrase is safer.')

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true')
  })
})
