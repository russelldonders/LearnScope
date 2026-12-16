import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { assertIsolatedSupabaseTarget, isolatedSupabaseConfig } from './isolatedTarget';

// Tests that change learner data run as a learner of their own: created for
// the test through the Supabase admin API, given only the records the test
// seeds, and deleted again afterwards. Deleting the auth user cascades to
// everything the learner owns; the seeded provider organisation and its draft
// catalogue course are deleted explicitly. Parallel runs therefore never
// touch the shared Staging learner or one another.
//
// Every record carries the E2E_ISOLATED_PREFIX, and anything older than
// STALE_AFTER_MS that a crashed run left behind is swept before each test.

export const E2E_ISOLATED_PREFIX = 'e2e-isolated';
const EMAIL_DOMAIN = 'example.com';
const STALE_AFTER_MS = 60 * 60 * 1000;
function adminClient(): SupabaseClient {
  const config = isolatedSupabaseConfig();
  if (!config) throw new Error('E2E_SUPABASE_URL and E2E_SUPABASE_SERVICE_ROLE_KEY are required for isolated tests.');
  assertIsolatedSupabaseTarget(config.url);
  return createClient(config.url, config.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
}

export type IsolatedLearner = {
  id: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  runId: string;
};

export type SeededCourse = {
  courseId: string;
  catalogueCourseId: string;
  name: string;
  items: { id: string; title: string }[];
};

async function createLearner(admin: SupabaseClient): Promise<IsolatedLearner> {
  const runId = randomUUID().slice(0, 8);
  const email = `${E2E_ISOLATED_PREFIX}-${runId}@${EMAIL_DOMAIN}`;
  const password = `${randomUUID()}Aa1!`;
  const { user } = check(
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { e2e_isolated: true },
    }),
    'Create isolated learner',
  );
  const learner = { id: user!.id, email, password, firstName: 'E2E', lastName: `Learner ${runId}`, runId };

  // A brand-new account is sent to /profile and /onboarding first; this
  // learner starts as if they had already been through both.
  check(
    await admin
      .from('profiles')
      .update({
        first_name: learner.firstName,
        last_name: learner.lastName,
        onboarding_completed_at: new Date().toISOString(),
      })
      .eq('id', learner.id),
    'Complete isolated learner profile',
  );
  return learner;
}

async function deleteSeededOrganisations(admin: SupabaseClient, names: string[]) {
  if (names.length === 0) return;
  const organisations = check(
    await admin.from('organisations').select('id').in('name', names),
    'Find seeded organisations',
  ) ?? [];
  const ids = organisations.map((row: { id: string }) => row.id);
  if (ids.length === 0) return;
  // The catalogue course only loses its organisation when the organisation
  // goes (on delete set null), so it is removed first; its content links and
  // sections cascade with it, and the resources with the organisation.
  check(await admin.from('course_catalogue').delete().in('organisation_id', ids), 'Delete seeded catalogue courses');
  check(await admin.from('organisations').delete().in('id', ids), 'Delete seeded organisations');
}

async function deleteLearner(admin: SupabaseClient, learner: IsolatedLearner) {
  await deleteSeededOrganisations(admin, [organisationName(learner.runId)]);
  check(await admin.auth.admin.deleteUser(learner.id), 'Delete isolated learner');
}

// Removes learners and organisations a crashed or interrupted run left
// behind. Only records with the isolated prefix that are older than
// STALE_AFTER_MS are touched, so another run that is still going keeps its own.
export async function sweepStaleIsolatedRecords(admin = adminClient()) {
  const cutoff = Date.now() - STALE_AFTER_MS;
  for (let page = 1; ; page += 1) {
    const { users } = check(await admin.auth.admin.listUsers({ page, perPage: 1000 }), 'List users');
    const stale = users.filter((user) =>
      user.email?.startsWith(`${E2E_ISOLATED_PREFIX}-`)
      && user.email.endsWith(`@${EMAIL_DOMAIN}`)
      && user.user_metadata?.e2e_isolated === true
      && new Date(user.created_at).getTime() < cutoff);
    for (const user of stale) {
      const runId = user.email!.slice(E2E_ISOLATED_PREFIX.length + 1).split('@')[0];
      await deleteSeededOrganisations(admin, [organisationName(runId)]);
      check(await admin.auth.admin.deleteUser(user.id), 'Delete stale isolated learner');
    }
    if (users.length < 1000) break;
  }
}

function organisationName(runId: string) {
  return `${E2E_ISOLATED_PREFIX} provider ${runId}`;
}

// A draft catalogue course from a provider organisation of the learner's own,
// with web-link content items, and the learner's enrolment in it. A draft is
// never listed in the catalogue: only this learner, through the enrolment,
// can see it.
async function seedCourse(
  admin: SupabaseClient,
  learner: IsolatedLearner,
  itemTitles: string[],
): Promise<SeededCourse> {
  const organisation = check(
    await admin
      .from('organisations')
      .insert({ name: organisationName(learner.runId), org_code: `E2E-${learner.runId.toUpperCase()}` })
      .select('id')
      .single(),
    'Seed provider organisation',
  );
  const name = `${E2E_ISOLATED_PREFIX} course ${learner.runId}`;
  const catalogueCourse = check(
    await admin
      .from('course_catalogue')
      .insert({
        name,
        organisation_id: organisation.id,
        status: 'draft',
        completion_policy: 'all_content',
      })
      .select('id')
      .single(),
    'Seed catalogue course',
  );

  const items = [];
  for (const [position, title] of itemTitles.entries()) {
    const resource = check(
      await admin
        .from('content_resources')
        .insert({
          type: 'web_url',
          title,
          external_url: `https://example.com/${learner.runId}/${position + 1}`,
          organisation_id: organisation.id,
          version_group_id: randomUUID(),
          status: 'published',
          is_current_published: true,
        })
        .select('id')
        .single(),
      'Seed content item',
    );
    check(
      await admin
        .from('course_content_links')
        .insert({ course_id: catalogueCourse.id, resource_id: resource.id, position }),
      'Link content item',
    );
    items.push({ id: resource.id, title });
  }

  const course = check(
    await admin
      .from('courses')
      .insert({ user_id: learner.id, name, catalogue_course_id: catalogueCourse.id })
      .select('id')
      .single(),
    'Enrol learner',
  );
  return { courseId: course.id, catalogueCourseId: catalogueCourse.id, name, items };
}

export async function logIn(page: Page, learner: IsolatedLearner) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(learner.email);
  await page.getByLabel('Password').fill(learner.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
}

type IsolatedFixtures = {
  admin: SupabaseClient;
  learner: IsolatedLearner;
  seedCourse: (itemTitles: string[]) => Promise<SeededCourse>;
};

export const test = base.extend<IsolatedFixtures>({
  // eslint-disable-next-line no-empty-pattern
  admin: async ({}, provide) => {
    const admin = adminClient();
    await sweepStaleIsolatedRecords(admin);
    await provide(admin);
  },
  learner: async ({ admin, page }, provide) => {
    const learner = await createLearner(admin);
    try {
      await logIn(page, learner);
      await provide(learner);
    } finally {
      await deleteLearner(admin, learner);
    }
  },
  seedCourse: async ({ admin, learner }, provide) => {
    await provide((itemTitles) => seedCourse(admin, learner, itemTitles));
  },
});

export { expect };
