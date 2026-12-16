import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import NewPasswordField from '../components/NewPasswordField'

export default function ResetPassword() {
  const { user, loading, updatePassword } = useAuth()
  const navigate = useNavigate()
  const { t } = useLanguage()
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const { error } = await updatePassword(password)
    setSubmitting(false)
    if (error) {
      setError(error.message)
      return
    }
    setDone(true)
    setTimeout(() => navigate('/dashboard'), 1500)
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-paper px-4">
      <div className="w-full max-w-sm bg-card border border-hairline rounded-lg p-8">
        <Link to="/" className="flex items-center gap-2 font-display text-3xl text-ink mb-1">
          <img src="/favicon.svg" alt="" className="w-8 h-8" />
          LearnScope
        </Link>
        <p className="text-secondary text-sm mb-6">{t('resetPassword.tagline')}</p>

        {loading ? (
          <p className="text-sm text-secondary">{t('common.loading')}</p>
        ) : !user ? (
          <p className="text-sm text-ink">
            {t('resetPassword.invalidLink')}{' '}
            <Link to="/forgot-password" className="text-moss font-medium">
              {t('resetPassword.requestNew')}
            </Link>
            .
          </p>
        ) : done ? (
          <p className="text-sm text-ink">{t('resetPassword.updated')}</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <NewPasswordField
              label={t('resetPassword.newPassword')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            {error && <p className="text-sm text-red-700">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-md bg-moss text-paper py-2 font-medium hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? t('resetPassword.saving') : t('resetPassword.submit')}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
