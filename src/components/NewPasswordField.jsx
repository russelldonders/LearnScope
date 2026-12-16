import { useState } from 'react'
import { useLanguage } from '../context/LanguageContext'

export const MIN_PASSWORD_LENGTH = 6

// A password being chosen (sign-up, reset): the rule is shown before
// anyone gets it wrong, rather than only as the browser's own tooltip once
// the form is refused, and the password can be shown to check for typos.
export default function NewPasswordField({ id = 'password', label, value, onChange }) {
  const { t } = useLanguage()
  const [visible, setVisible] = useState(false)
  const hintId = `${id}-hint`
  return (
    <div>
      <label className="block text-sm text-secondary mb-1" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          required
          minLength={MIN_PASSWORD_LENGTH}
          autoComplete="new-password"
          aria-describedby={hintId}
          value={value}
          onChange={onChange}
          className="w-full rounded-md border border-hairline bg-paper py-2 pl-3 pr-20 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-controls={id}
          className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-secondary hover:text-ink"
        >
          {visible ? t('auth.hidePassword') : t('auth.showPassword')}
        </button>
      </div>
      <p id={hintId} className="mt-1 text-xs text-secondary">{t('auth.passwordHint')}</p>
    </div>
  )
}
