import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import ImportProfileDataButton from '../components/ImportProfileDataButton'
import SkillsToLearnStep from '../components/onboarding/SkillsToLearnStep'
import { invalidateHeaderCache } from '../lib/headerCache'
import { useLanguage } from '../context/LanguageContext'

// Fallback if onboarding_steps can't be read for some reason -- keeps the
// wizard working (both steps, current order) rather than stranding a new
// user on a blank screen.
const DEFAULT_STEP_KEYS = ['import', 'skills']

export default function Onboarding() {
  const { user, markOnboardingComplete } = useAuth()
  const navigate = useNavigate()
  const { t } = useLanguage()
  // Where ProtectedRoute bounced in from, if this wizard was reached via its
  // needsOnboarding redirect (see ProtectedRoute.jsx) -- falls through to
  // /dashboard for the normal case where nothing set it.
  const redirectFrom = useLocation().state?.from
  // null = not yet loaded from onboarding_steps. Platform-admin-configurable
  // (see /admin/settings#first-login-journey) -- only the steps an admin has enabled, in
  // order, ever get shown; an empty list finishes onboarding immediately.
  const [stepKeys, setStepKeys] = useState(null)
  const [stepIndex, setStepIndex] = useState(0)
  const [error, setError] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState(null)
  const [profileFields, setProfileFields] = useState(null)
  const [finishing, setFinishing] = useState(false)

  useEffect(() => {
    supabase
      .rpc('get_my_profile')
      .select('avatar_url, first_name, last_name, country, location, language')
      .single()
      .then(({ data }) => {
        setAvatarUrl(data?.avatar_url ?? null)
        setProfileFields(data ?? {})
      })
  }, [])

  useEffect(() => {
    supabase
      .from('onboarding_steps')
      .select('key')
      .eq('enabled', true)
      .order('order_index')
      .then(({ data, error }) => {
        setStepKeys(!error && data ? data.map((s) => s.key) : DEFAULT_STEP_KEYS)
      })
  }, [])

  async function persistProfileFields(fields) {
    // Only fills fields that are still blank -- never overwrites what the
    // learner already has (e.g. the name they gave at signup).
    const current = profileFields ?? {}
    const updates = {}
    for (const key of ['first_name', 'last_name', 'country', 'location', 'language']) {
      if (fields[key] && !current[key]) updates[key] = fields[key]
    }
    if (Object.keys(updates).length === 0) return
    updates.updated_at = new Date().toISOString()
    // Best-effort -- if this fails, the learner can still fill these in
    // from the profile page, so it shouldn't block the wizard.
    const { error } = await supabase.from('profiles').update(updates).eq('id', user.id)
    if (!error) {
      setProfileFields((prev) => ({ ...prev, ...updates }))
      invalidateHeaderCache()
    }
  }

  async function finish() {
    setFinishing(true)
    const { error } = await markOnboardingComplete()
    if (error) {
      setFinishing(false)
      setError(t('onboarding.finishError'))
      return
    }
    navigate(redirectFrom ?? '/dashboard', { replace: true })
  }

  // Shared by every step's "done" action -- moves to whatever's next in the
  // admin-enabled list, or finishes onboarding once there's nothing left.
  function handleStepComplete() {
    if (stepIndex + 1 < stepKeys.length) setStepIndex((i) => i + 1)
    else finish()
  }

  // Every step disabled: nothing to show, so finish immediately rather than
  // rendering an empty wizard shell.
  useEffect(() => {
    if (stepKeys && stepKeys.length === 0 && !finishing) finish()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads its inputs once when opened, by design
  }, [stepKeys])

  if (stepKeys === null || (stepKeys.length === 0 && !error)) {
    return (
      <div className="min-h-screen bg-paper px-4 py-10 flex items-center justify-center">
        <p className="text-secondary">{t('common.loading')}</p>
      </div>
    )
  }

  const currentStep = stepKeys[stepIndex]

  return (
    <div className="min-h-screen bg-paper px-4 py-10">
      <div className="w-full max-w-xl mx-auto bg-card border border-hairline rounded-lg p-8">
        {stepKeys.length > 1 && (
          <p className="font-mono text-[10px] uppercase tracking-wide text-secondary mb-1">
            {t('onboarding.stepCounter', { current: stepIndex + 1, total: stepKeys.length })}
          </p>
        )}
        {/* Once, on the first step: later steps lead with their own heading. */}
        {stepIndex === 0 && <h1 className="font-display text-2xl text-ink mb-1">{t('onboarding.welcome')}</h1>}

        {currentStep === 'import' && (
          <>
            <p className="text-sm text-secondary mb-6">
              {t('onboarding.importIntro')}
            </p>

            <ImportProfileDataButton
              autoOpen
              hasAvatar={Boolean(avatarUrl)}
              onAvatarSet={setAvatarUrl}
              onProfileFieldsFilled={persistProfileFields}
              onImported={handleStepComplete}
            />

            <div className="pt-6 mt-6 border-t border-hairline">
              <button
                type="button"
                onClick={handleStepComplete}
                className="text-sm text-secondary hover:text-ink"
              >
                {t('onboarding.skipStep')}
              </button>
            </div>
          </>
        )}

        {currentStep === 'skills' && <SkillsToLearnStep onDone={handleStepComplete} />}

        {error && <p className="text-sm text-red-700 mt-4">{error}</p>}
        {finishing && !error && (
          <p className="text-sm text-secondary mt-4">{t('onboarding.finishing')}</p>
        )}
      </div>
    </div>
  )
}
