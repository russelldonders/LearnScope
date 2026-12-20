import { google, mobile, nativeAuth, redirect } from '../mobile/auth'
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { getPendingInviteCode } from '../lib/connections'
import { getPendingEnrolCourseId } from '../lib/courseCatalogue'
import { chooseActiveWorkspace, listAvailableWorkspaces } from '../lib/workspaces'
import { listMyEmployerManagementContexts } from '../lib/employerManagement'
import { invalidateHeaderCache } from '../lib/headerCache'
import {
  supabase,
  activateImpersonationState,
  clearImpersonationState,
  readImpersonationBootstrap,
  readImpersonationState,
} from '../lib/supabaseClient'

const AuthContext = createContext(undefined)

// One read of the signed-in learner's own profile settings, shared by the
// onboarding/name gates here and by ThemeContext/LanguageContext -- rather
// than each provider fetching its own column on every sign-in.
const PROFILE_SETTINGS_COLUMNS = 'onboarding_completed_at, first_name, last_name, theme_preference, language_preference'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  // A cached identity may only select an encrypted vault. It is never
  // installed as a Supabase session or used to grant access to routes.
  const [localOwner, setLocalOwner] = useState(null)
  const [restoreFailed, setRestoreFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  // null = not yet known, true/false = known. Only re-checked when the
  // signed-in user actually changes, not on every token refresh.
  const [needsOnboarding, setNeedsOnboarding] = useState(null)
  // Same null-until-known pattern -- catches the one gap left by making
  // Signup.jsx's name fields required: an account created through an
  // admin/provider invite never goes through Signup at all, so first_name/
  // last_name can still land null (see api/admin/actions.js's inviteUser/
  // inviteOrgStaff, which call inviteUserByEmail with no name metadata).
  const [needsName, setNeedsName] = useState(null)
  // The saved theme/language preferences from that same read; null until
  // known (or signed out), so those providers keep their local choice.
  const [profileSettings, setProfileSettings] = useState(null)
  // Same null-until-known pattern as needsOnboarding -- PlatformAdminRoute
  // needs to distinguish "not yet checked" from "checked, not an admin" so
  // it doesn't redirect an actual admin away before the check resolves.
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(null)
  // Same null-until-known pattern as isPlatformAdmin -- the organisation
  // workspace guard must tell "not yet checked" from "no memberships",
  // since an empty array would otherwise look identical to both.
  const [organisationMemberships, setOrganisationMemberships] = useState(null)
  // Employer membership remains a separate workforce-data grant -- employer_members
  // (20260902090000) is a separate membership concept from
  // organisation_members: it's an employer's own managed-learner roster, not
  // provider staff, so it's tracked independently rather than folded into
  // organisationMemberships above.
  const [employerMemberships, setEmployerMemberships] = useState(null)
  // Active employer-scoped management contexts. This is derived from live
  // management relationships in Postgres, never from an employer role or a
  // global is_manager flag. An empty array is a resolved non-manager state.
  const [managerContexts, setManagerContexts] = useState(null)
  const [managerContextsError, setManagerContextsError] = useState(null)
  // Workspaces are an additive context layer. Existing learner pages continue
  // to use user.id until their domains are migrated deliberately; exposing the
  // resolved personal workspace here lets new UI integrate without changing
  // the ownership of any existing record.
  const [workspaces, setWorkspaces] = useState(null)
  const [activeWorkspace, setActiveWorkspace] = useState(null)
  const [workspaceError, setWorkspaceError] = useState(null)
  const [impersonation, setImpersonation] = useState(() => readImpersonationState())

  useEffect(() => {
    let cancelled = false
    async function initialiseSession() {
      const bootstrap = readImpersonationBootstrap()
      if (bootstrap) {
        const { data, error } = await supabase.auth.setSession({
          access_token: bootstrap.accessToken,
          refresh_token: bootstrap.refreshToken,
        })
        if (!error && data.session) {
          const state = {
            sessionId: bootstrap.sessionId,
            targetName: bootstrap.targetName,
            targetEmail: bootstrap.targetEmail,
            expiresAt: bootstrap.expiresAt,
          }
          activateImpersonationState(state)
          if (!cancelled) {
            setImpersonation(state)
            setSession(data.session)
            setLoading(false)
          }
          return
        }
        clearImpersonationState()
      }

      const { data, error } = await supabase.auth.getSession()
      if (mobile && error) throw error
      if (!cancelled) {
        setSession(data.session)
        setLoading(false)
      }
    }
    if (mobile) {
      async function lookupOwner() {
        const { Network } = await import('@capacitor/network')
        if ((await Network.getStatus()).connected) return
        const raw = await nativeAuth.storage.getItem(nativeAuth.storageKey)
        const id = JSON.parse(raw || 'null')?.user?.id
        if (!cancelled && id) setLocalOwner(id)
      }
      if (import.meta.env.VITE_MOBILE_OFFLINE !== 'disabled') lookupOwner().catch(() => {})
      initialiseSession().catch(() => {
        if (!cancelled) setRestoreFailed(true)
      })
    } else initialiseSession()

    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (newSession || event === 'SIGNED_OUT') setLocalOwner(null)
      setSession(newSession)
    })

    return () => {
      cancelled = true
      listener.subscription.unsubscribe()
    }
  }, [])

  const userId = session?.user?.id ?? null

  useEffect(() => {
    if (!userId) {
      setNeedsOnboarding(null)
      setNeedsName(null)
      setProfileSettings(null)
      return
    }
    supabase
      .rpc('get_my_profile')
      .select(PROFILE_SETTINGS_COLUMNS)
      .single()
      .then(({ data, error }) => {
        setNeedsOnboarding(!error && data ? !data.onboarding_completed_at : false)
        setNeedsName(!error && data ? !data.first_name?.trim() || !data.last_name?.trim() : false)
        setProfileSettings(!error && data
          ? { themePreference: data.theme_preference, languagePreference: data.language_preference }
          : null)
      })
  }, [userId])

  // Called by Profile.jsx after a successful save -- without this, fixing a
  // blank name wouldn't clear needsName until the next full page load/re-
  // auth, so ProtectedRoute would keep redirecting back to /profile even
  // though the account no longer needs it.
  const refreshNeedsName = useCallback(() => {
    if (!userId) return
    supabase
      .rpc('get_my_profile')
      .select('first_name, last_name')
      .single()
      .then(({ data, error }) => {
        setNeedsName(!error && data ? !data.first_name?.trim() || !data.last_name?.trim() : false)
      })
  }, [userId])

  const refreshOrganisationMemberships = useCallback(() => {
    if (!userId) return
    supabase
      .from('organisation_members')
      .select('organisation_id, role')
      .eq('user_id', userId)
      .eq('status', 'active')
      .then(({ data, error }) => setOrganisationMemberships(!error && data ? data : []))
  }, [userId])

  const refreshEmployerMemberships = useCallback(() => {
    if (!userId) return
    supabase
      .from('employer_members')
      .select('employer_id, role')
      .eq('user_id', userId)
      .eq('status', 'active')
      .then(({ data, error }) => setEmployerMemberships(!error && data ? data : []))
  }, [userId])

  const refreshManagerContexts = useCallback(async () => {
    if (!userId) return []
    try {
      const contexts = await listMyEmployerManagementContexts()
      setManagerContexts(contexts)
      setManagerContextsError(null)
      return contexts
    } catch (error) {
      setManagerContexts([])
      setManagerContextsError(error)
      return []
    }
  }, [userId])

  const refreshWorkspaces = useCallback(async () => {
    if (!userId) return []
    try {
      const available = await listAvailableWorkspaces()
      setWorkspaces(available)
      setWorkspaceError(null)
      setActiveWorkspace((current) => chooseActiveWorkspace(available, current?.id))
      return available
    } catch (error) {
      setWorkspaces([])
      setActiveWorkspace(null)
      setWorkspaceError(error)
      return []
    }
  }, [userId])

  const selectWorkspace = useCallback((workspaceId) => {
    const selected = chooseActiveWorkspace(workspaces, workspaceId)
    if (!selected || selected.id !== workspaceId) return false
    setActiveWorkspace(selected)
    return true
  }, [workspaces])

  useEffect(() => {
    if (!userId) {
      setIsPlatformAdmin(null)
      setOrganisationMemberships(null)
      setEmployerMemberships(null)
      setManagerContexts(null)
      setManagerContextsError(null)
      setWorkspaces(null)
      setActiveWorkspace(null)
      setWorkspaceError(null)
      return
    }
    supabase
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => setIsPlatformAdmin(!error && Boolean(data)))
    refreshOrganisationMemberships()
    refreshEmployerMemberships()
    refreshManagerContexts()
    refreshWorkspaces()
  }, [userId, refreshOrganisationMemberships, refreshEmployerMemberships, refreshManagerContexts, refreshWorkspaces])

  async function markOnboardingComplete() {
    if (!userId) return { error: null }
    const { error } = await supabase
      .from('profiles')
      .update({ onboarding_completed_at: new Date().toISOString() })
      .eq('id', userId)
    if (!error) setNeedsOnboarding(false)
    return { error }
  }

  const endImpersonation = useCallback(async ({ closeWindow = true } = {}) => {
    if (!impersonation) return
    try {
      await fetch('/api/admin/actions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ action: 'endUserImpersonation', sessionId: impersonation.sessionId }),
        keepalive: true,
      })
    } finally {
      clearImpersonationState()
      if (closeWindow) window.close()
    }
  }, [impersonation, session?.access_token])

  const value = {
    session,
    user: session?.user ?? null,
    localOwner,
    loading,
    needsOnboarding,
    needsName,
    profileSettings,
    isPlatformAdmin,
    organisationMemberships,
    refreshOrganisationMemberships,
    employerMemberships,
    refreshEmployerMemberships,
    managerContexts,
    managerContextsError,
    refreshManagerContexts,
    workspaces,
    activeWorkspace,
    workspaceError,
    refreshWorkspaces,
    selectWorkspace,
    refreshNeedsName,
    markOnboardingComplete,
    impersonation,
    endImpersonation,
    // Carries a pending rate-invite code (and/or a pending course
    // enrolment) through as a query param on the confirmation-email
    // redirect, rather than relying solely on localStorage -- the
    // confirmation link is often opened on a different device/browser than
    // the one signup was started on, where localStorage wouldn't be there
    // either. Welcome.jsx reads these from the URL first.
    signUp: (email, password, { firstName, lastName } = {}) => {
      const pendingCode = getPendingInviteCode()
      const pendingEnrolId = getPendingEnrolCourseId()
      const params = new URLSearchParams()
      if (pendingCode) params.set('invite', pendingCode)
      if (pendingEnrolId) params.set('enrol', pendingEnrolId)
      const redirectPath = params.toString() ? `/welcome?${params.toString()}` : '/welcome'
      return supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: redirect(redirectPath),
          data: { first_name: firstName?.trim() || null, last_name: lastName?.trim() || null },
        },
      })
    },
    signIn: (email, password) => supabase.auth.signInWithPassword({ email, password }),
    // Also doubles as signup -- Supabase creates the account on first Google
    // login automatically, already-verified since Google owns the email.
    signInWithGoogle: (redirectTo) =>
      mobile ? google(supabase.auth, redirectTo) : supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: redirectTo ?? `${window.location.origin}/dashboard` },
      }),
    signOut: async () => {
      if (mobile && userId && import.meta.env.VITE_MOBILE_OFFLINE !== 'disabled') {
        const { beforeLogout } = await import('../mobile/offline/vault')
        if (!(await beforeLogout(userId))) return { error: new Error('Sign out cancelled') }
      }
      if (userId && import.meta.env.MODE === 'mobile' && import.meta.env.VITE_MOBILE_SCHEME === 'app.learnscope.mobile.staging') {
        await import('../mobile/goalPush').then(m => m.disconnectPush(userId)).catch(() => {})
      }
      invalidateHeaderCache()
      return supabase.auth.signOut()
    },
    resetPasswordForEmail: (email) =>
      supabase.auth.resetPasswordForEmail(email, {
        redirectTo: redirect('/reset-password'),
      }),
    updatePassword: (password) => supabase.auth.updateUser({ password }),
    updateEmail: (email) =>
      supabase.auth.updateUser(
        { email },
        { emailRedirectTo: redirect('/profile') }
      ),
  }

  if (restoreFailed && !localOwner) {
    return (
      <main className="min-h-screen bg-paper text-ink p-8 flex flex-col justify-center gap-4">
        <p role="alert">LearnScope could not restore your session. Unlock your device and check your connection.</p>
        <button className="bg-moss text-paper rounded-lg p-3" onClick={() => window.location.reload()}>Try again</button>
      </main>
    )
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (ctx === undefined) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
