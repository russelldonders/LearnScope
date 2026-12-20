import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { useLanguage } from '../context/LanguageContext'
import { INTERFACE_LANGUAGES } from '../lib/i18n/translations'
import AppHeader from '../components/AppHeader'
import ProfilePhoto from '../components/ProfilePhoto'
import { COUNTRIES } from '../lib/countries'
import { LANGUAGES } from '../lib/languages'
import { getMyAccountOwnership } from '../lib/accountOwnership'
import { formatAbsoluteDate } from '../lib/dates'
import { invalidateHeaderCache } from '../lib/headerCache'

const GoalSettings = import.meta.env.MODE === 'mobile' && import.meta.env.VITE_MOBILE_SCHEME === 'app.learnscope.mobile.staging'
  ? lazy(() => import('../mobile/GoalReminders').then(m => ({ default: m.GoalSettings }))) : null

const THEME_OPTIONS = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

export default function Profile() {
  const { user, updateEmail, signOut, refreshNeedsName } = useAuth()
  const { preference: themePreference, setPreference: setThemePreference } = useTheme()
  const { language: interfaceLanguage, setLanguage: setInterfaceLanguage, t } = useLanguage()
  const navigate = useNavigate()
  // Where ProtectedRoute bounced in from (see its own comment) -- only set
  // when this page was reached via the needsName/needsOnboarding redirect,
  // never for a learner who opened Profile from the menu themselves.
  const routerLocation = useLocation()
  const redirectFrom = routerLocation.state?.from
  const mobile = import.meta.env.MODE === 'mobile'
  const [settings, setSettings] = useState(Boolean(redirectFrom))
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [country, setCountry] = useState('')
  const [location, setLocation] = useState('')
  const [language, setLanguage] = useState('')
  const [avatarUrl, setAvatarUrl] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [savedMessage, setSavedMessage] = useState(null)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState(null)
  const [accountOwnership, setAccountOwnership] = useState(null)

  useEffect(() => {
    loadProfile()
    getMyAccountOwnership().then(setAccountOwnership).catch(() => setAccountOwnership(null))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed values change; the loaders are recreated every render
  }, [])

  async function loadProfile() {
    setLoading(true)
    setEmail(user.email)
    const { data, error } = await supabase
      .rpc('get_my_profile')
      .select('first_name, last_name, country, location, language, avatar_url')
      .single()
    if (!error && data) {
      setFirstName(data.first_name ?? '')
      setLastName(data.last_name ?? '')
      setCountry(data.country ?? '')
      setLocation(data.location ?? '')
      setLanguage(data.language ?? '')
      setAvatarUrl(data.avatar_url ?? null)
    }
    setLoading(false)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setSavedMessage(null)

    if (!firstName.trim() || !lastName.trim()) {
      setError('Please enter your first and last name.')
      return
    }
    setError(null)
    setSaving(true)

    const { error: profileError } = await supabase
      .from('profiles')
      .update({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        country: country || null,
        location: location.trim() || null,
        language: language || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)

    if (profileError) {
      setError(profileError.message)
      setSaving(false)
      return
    }
    refreshNeedsName()
    invalidateHeaderCache()

    if (email.trim() !== user.email) {
      const { error: emailError } = await updateEmail(email.trim())
      if (emailError) {
        setError(emailError.message)
        setSaving(false)
        return
      }
      setSavedMessage(
        'Profile saved. Check your new email address for a link to confirm the change.'
      )
    } else {
      setSavedMessage('Profile saved.')
      // Only once there's nothing further to show them here (an email change
      // still needs the confirmation-link message above to stay visible) --
      // sends a learner who was bounced here by ProtectedRoute's needsName
      // gate on to wherever they were originally headed, rather than
      // stranding them on this page now that the gap is closed.
      if (redirectFrom) {
        navigate(redirectFrom, { replace: true })
      }
    }

    setSaving(false)
  }

  async function handleDeleteAccount() {
    setDeleteError(null)
    setDeleting(true)
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const res = await fetch('/api/delete-account', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to delete account.')

      await signOut()
      navigate('/')
    } catch (err) {
      setDeleteError(err.message)
      setDeleting(false)
    }
  }

  return (
    <div className="min-h-screen bg-paper">
      <AppHeader />

      <main id="main-content" tabIndex={-1} className="max-w-2xl mx-auto px-4 py-8">
        <h1 className="font-display text-xl text-ink mb-6">Your profile</h1>

        {loading ? (
          <p className="text-secondary">Loading…</p>
        ) : (
          <>
          {mobile && !redirectFrom && (
            <div className="mb-5 grid grid-cols-2 rounded-xl border border-hairline bg-card p-1">
              {[false, true].map(value => (
                <button key={String(value)} type="button" aria-pressed={settings === value}
                  className={settings === value ? 'rounded-lg bg-moss text-paper' : 'text-ink'}
                  onClick={() => setSettings(value)}>
                  {value ? 'Settings' : t('menu.profile')}
                </button>
              ))}
            </div>
          )}
          {mobile && !settings && (
            <section className="rounded-2xl border border-hairline bg-card p-4 text-ink">
              <ProfilePhoto avatarUrl={avatarUrl} onUploaded={setAvatarUrl} />
              <h2 className="mt-4 break-words font-display text-2xl">{firstName} {lastName}</h2>
              <p className="text-secondary">{[location, country].filter(Boolean).join(', ')}</p>
              <div className="mt-5 divide-y divide-hairline border-t border-hairline">
                {[[`/skills-profile/${user.id}`, 'Skills profile'], ['/experience', t('nav.experience')],
                  ['/learning', t('nav.learning')], ['/profile/privacy', t('menu.privacySettings')]].map(([path, label]) => (
                  <Link key={path} to={path} className="flex justify-between py-4">{label}<span aria-hidden="true">›</span></Link>
                ))}
              </div>
            </section>
          )}
          <div hidden={mobile && !settings} className="device-settings space-y-6">
            {!mobile && <div className="bg-card border border-hairline rounded-lg p-6">
              <ProfilePhoto avatarUrl={avatarUrl} onUploaded={setAvatarUrl} />
            </div>}

            {accountOwnership && (
              <div className="bg-card border border-gold rounded-lg p-6">
                <div className="flex items-center gap-2 mb-1">
                  <h3 className="font-display text-lg text-ink">Account ownership</h3>
                  <span className="shrink-0 font-mono text-[10px] uppercase tracking-wide text-gold border border-gold rounded-full px-2 py-0.5">
                    Employer owned
                  </span>
                </div>
                <p className="text-sm text-secondary mb-3">
                  {accountOwnership.originEmployerName
                    ? `This account was created by ${accountOwnership.originEmployerName} using your work details.`
                    : 'This account was created by an employer using your work details.'}
                  {accountOwnership.activeEmployerNames.length > 0 && (
                    <> Currently linked to {accountOwnership.activeEmployerNames.join(', ')}.</>
                  )}
                </p>
                {accountOwnership.personalOwnershipClaimedAt ? (
                  <p className="text-sm text-moss">
                    You verified a personal login on {formatAbsoluteDate(accountOwnership.personalOwnershipClaimedAt)}.
                    You can sign in there and choose what to carry over, regardless of your employer relationship.
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-secondary mb-4">
                      If you end your relationship with this employer, you may lose access to this account.
                      Add personal ownership to verify a personal login and choose what carries over to it, so
                      you keep access no matter what happens.
                    </p>
                    <Link
                      to="/profile/connected-accounts?tab=accounts"
                      className="rounded-md border border-hairline text-ink py-1.5 px-3 text-sm font-medium hover:bg-paper inline-block"
                    >
                      Add personal ownership
                    </Link>
                  </>
                )}
              </div>
            )}

            {GoalSettings && <Suspense fallback={null}><GoalSettings /></Suspense>}
            <div className="bg-card border border-hairline rounded-lg p-6">
              <h3 className="font-display text-lg text-ink mb-1">Appearance</h3>
              <p className="text-sm text-secondary mb-4">
                Choose how LearnScope looks. This follows your account to any device you sign in on.
              </p>
              <div className="max-w-full inline-flex rounded-md border border-hairline overflow-x-auto scrollbar-hide" role="group" aria-label="Appearance">
                {THEME_OPTIONS.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setThemePreference(value)}
                    aria-pressed={themePreference === value}
                    className={`shrink-0 whitespace-nowrap py-1.5 px-3 text-sm font-medium border-r border-hairline last:border-r-0 ${
                      themePreference === value
                        ? 'bg-moss text-paper'
                        : 'text-ink hover:bg-paper'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-card border border-hairline rounded-lg p-6">
              <h3 className="font-display text-lg text-ink mb-1">{t('profile.language.title')}</h3>
              <p className="text-sm text-secondary mb-4">{t('profile.language.description')}</p>
              {mobile ? (
                <select className="w-full rounded-lg bg-paper text-ink border border-hairline px-3"
                  aria-label={t('profile.language.title')} value={interfaceLanguage}
                  onChange={event => setInterfaceLanguage(event.target.value)}>
                  {INTERFACE_LANGUAGES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              ) : <div
                className="max-w-full inline-flex rounded-md border border-hairline overflow-x-auto scrollbar-hide"
                role="group"
                aria-label={t('profile.language.title')}
              >
                {INTERFACE_LANGUAGES.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setInterfaceLanguage(value)}
                    aria-pressed={interfaceLanguage === value}
                    className={`shrink-0 whitespace-nowrap py-1.5 px-3 text-sm font-medium border-r border-hairline last:border-r-0 ${
                      interfaceLanguage === value
                        ? 'bg-moss text-paper'
                        : 'text-ink hover:bg-paper'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>}
            </div>

            <form
              onSubmit={handleSubmit}
              className="bg-card border border-hairline rounded-lg p-6 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-secondary mb-1" htmlFor="firstName">
                    First name
                  </label>
                  <input
                    id="firstName"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
                  />
                </div>
                <div>
                  <label className="block text-sm text-secondary mb-1" htmlFor="lastName">
                    Last name
                  </label>
                  <input
                    id="lastName"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm text-secondary mb-1" htmlFor="email">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
                />
                <p className="text-xs text-secondary mt-1">
                  Changing this sends a confirmation link to the new address.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-secondary mb-1" htmlFor="country">
                    Country
                  </label>
                  <select
                    id="country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
                  >
                    <option value="">Select a country…</option>
                    {country && !COUNTRIES.includes(country) && (
                      <option value={country}>{country}</option>
                    )}
                    {COUNTRIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm text-secondary mb-1" htmlFor="location">
                    Location
                  </label>
                  <input
                    id="location"
                    placeholder="City, region…"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm text-secondary mb-1" htmlFor="language">
                  Language
                </label>
                <select
                  id="language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-paper px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-moss"
                >
                  <option value="">Select a language…</option>
                  {language && !LANGUAGES.includes(language) && (
                    <option value={language}>{language}</option>
                  )}
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>

              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              {savedMessage && <p className="text-sm text-moss">{savedMessage}</p>}

              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-moss text-paper py-2 px-4 font-medium hover:opacity-90 disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </form>

            <div className="bg-card border border-hairline rounded-lg p-6">
              <h3 className="font-display text-lg text-ink mb-1">Your data</h3>
              <p className="text-sm text-secondary mb-4">
                Download a copy of everything in your LearnScope record.
              </p>
              <Link
                to="/profile/export"
                className="rounded-md border border-hairline text-ink py-1.5 px-3 text-sm font-medium hover:bg-paper inline-block"
              >
                Download my data
              </Link>
            </div>

            <div className="bg-card border border-red-200 rounded-lg p-6">
              <h3 className="font-display text-lg text-ink mb-1">Delete account</h3>
              <p className="text-sm text-secondary mb-4">
                Permanently deletes your account and everything in it — skills, courses,
                experience, connections, and evidence files. Peer ratings and validations you gave
                to other learners stay as their evidence, with your identity removed. This can't be
                undone.
              </p>
              <label className="block text-sm text-ink mb-2">
                Type <span className="font-mono font-semibold">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                disabled={deleting}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                className="w-full max-w-xs rounded-md border border-hairline px-3 py-1.5 text-sm mb-3"
              />
              <div>
                <button
                  type="button"
                  disabled={deleteConfirmText !== 'DELETE' || deleting}
                  onClick={handleDeleteAccount}
                  className="rounded-md bg-red-700 text-white py-1.5 px-3 text-sm font-medium hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {deleting ? 'Deleting…' : 'Permanently delete my account'}
                </button>
              </div>
              {deleteError && <p className="text-sm text-red-700 mt-3">{deleteError}</p>}
            </div>
          </div>
          </>
        )}
      </main>
    </div>
  )
}
