export const mobile = import.meta.env.MODE === 'mobile'
const scheme = import.meta.env.VITE_MOBILE_SCHEME

export function redirect(path) {
  return mobile ? scheme + '://auth/callback' + path : window.location.origin + path
}

export function callback(raw, expected = import.meta.env.VITE_MOBILE_SCHEME) {
  try {
    const url = new URL(raw)
    const path = url.pathname.slice('/callback'.length)
    const code = url.searchParams.get('code')
    if (!expected || url.username || url.password || !raw.startsWith(expected + '://auth/callback/') || url.host !== 'auth' ||
        url.hash || !code || url.searchParams.getAll('code').length !== 1 ||
        !/^\/callback\/(dashboard|profile|welcome|reset-password|(connect|rate|recommend|plan-invite)\/[\w-]+)$/.test(url.pathname)) return null
    const params = new URLSearchParams()
    if (path === '/welcome') {
      for (const key of ['invite', 'enrol']) {
        if (url.searchParams.has(key)) params.set(key, url.searchParams.get(key))
      }
    }
    return { code, path: path + (params.size ? '?' + params : '') }
  } catch {
    return null
  }
}

async function vault() {
  const { Capacitor } = await import('@capacitor/core')
  if (!Capacitor.isNativePlatform()) throw Error('Device storage unavailable')
  return import('@aparajita/capacitor-secure-storage')
}

export const nativeAuth = {
  // Supabase uses this key for the session and derives its PKCE verifier key from it.
  storageKey: import.meta.env.VITE_MOBILE_STORAGE_KEY,
  flowType: 'pkce',
  detectSessionInUrl: false,
  persistSession: true,
  autoRefreshToken: true,
  storage: {
    async getItem(key) {
      return (await vault()).SecureStorage.get(key, false, false)
    },
    async setItem(key, value) {
      const { SecureStorage, KeychainAccess } = await vault()
      await SecureStorage.set(key, value, false, false, KeychainAccess.whenUnlockedThisDeviceOnly)
    },
    async removeItem(key) {
      await (await vault()).SecureStorage.remove(key, false)
    },
  },
}

export async function google(auth, target) {
  try {
    const url = new URL(target || '/dashboard', window.location.href)
    const result = await auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: redirect(url.pathname + url.search), skipBrowserRedirect: true },
    })
    if (!result.error) {
      const { Browser } = await import('@capacitor/browser')
      await Browser.open({ url: result.data.url })
    }
    return result
  } catch {
    return { error: new Error('Unable to open sign-in. Please try again.') }
  }
}
