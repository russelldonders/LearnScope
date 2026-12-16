// Kept apart from isolatedLearner.ts so playwright.config.ts can check the
// target without loading the test fixtures.

const STAGING_PROJECT_REF = 'ussqcmfxbbtncjvepuyn';

export function isolatedSupabaseConfig() {
  const url = process.env.E2E_SUPABASE_URL?.replace(/\/$/, '');
  const serviceRoleKey = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}

// The service-role key bypasses RLS, so it is only ever used against a local
// Supabase or the Staging project: never anything else, whatever
// E2E_ALLOW_PRODUCTION says.
export function assertIsolatedSupabaseTarget(url: string) {
  const { hostname } = new URL(url);
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  const isStaging = hostname === `${STAGING_PROJECT_REF}.supabase.co`;
  if (!isLocal && !isStaging) {
    throw new Error(
      `Refusing isolated E2E tests against Supabase host "${hostname}": ` +
      `only a local Supabase or the Staging project (${STAGING_PROJECT_REF}) may be used.`,
    );
  }
}
