# Backlog

Running list of ideas, gaps, and improvements. Add new work under **Open**;
move active work to **In progress** and completed work to **Done**.

## Open

- Browser tests for the video editor (`VideoEditorModal`). It is reached
  only from the provider and employer consoles' resource library and needs an
  uploaded video in Storage, so it needs a provider/employer-admin fixture and
  a seeded video on top of the isolated-learner fixture below.

- Translation scope note (learner-facing translation is complete): admin,
  provider and employer-admin consoles, TableControls' admin-only
  selection/bulk/column controls, staff page titles, level labels,
  experience-type labels, duplicate-skill messages, and generated AI content
  stay English unless that product decision changes.

- Organisation plans and workspace panels (0328-0332), follow-ups:
  - Browser-check the organisation console's Plans section (steps, sections,
    order and prerequisites, assigning, progress), a member starting an
    assigned plan from the workspace and from Actions, and the panels against
    Staging; only unit, pgTAP and the existing e2e suites cover them so far.

- Browser-check the employer People panel (`/organisation?section=users`)
  after its split: list, search, add staff, member details and the assign
  training/skill/role profile dialogs. `env.test` has no employer-admin
  account (its provider admin is redirected to the learner dashboard), so
  only `EmployerLearnersPanel.test.jsx` covers it so far. The same account
  would also allow browser-checking the provider catalogue and training
  sections (`ProviderConsole.test.jsx`) after their split. Needs an
  employer-admin test account adding to `env.test`.

- Splitting any further large page file (largest now: `SkillDetail.jsx`
  at 970 lines, which has grown back since its split, and
  `CourseLearn.jsx` at 868): use the method below, one commit
  per step, with no change to what users see:
  1. Page tests first. Render the whole page against mocked data and pin down
     what it shows and what it saves (`SkillDetail.test.jsx` and
     `ExperienceDetail.page.test.jsx` are the models; `src/test/supabaseFake.js`
     is an in-memory supabase for pages that query tables directly).
  2. Move helper components and pure functions into their own files,
     unchanged. Pure functions go to `src/lib/` (this also clears the
     `only-export-components` lint warning), components next to the page.
  3. Move data loading and its state into a `use<Page>Data` hook next to the
     page, unchanged (`useSkillDetailData.js`, `useExperienceDetailData.js`
     and `usePlanDetail.js` are the models). Dialog and edit-mode state stays
     in the page.
  4. After each step run `npm run lint` (which also catches a missing import
     in a moved file), `npm run build` and `npm run test:run`.

## In progress

## Done

- Split `provider/ProviderCourseEditor.jsx` (1,064 to 383 lines, 2026-12-16):
  the publish, Global-submit and push-to-catalogue dialogs
  (`CourseCatalogueDialogs.jsx`), `CourseHeader`, `CourseTrainers`,
  `CourseImageUpload`, `src/lib/providerCourseForm.js` and
  `useProviderCourseEditorData.js`, with page tests added first (10 new
  cases). Not yet checked in a browser.

- Isolated-learner Playwright tests (2026-12-16): `*.isolated.spec.ts` run as
  a learner created for each test through the Supabase admin API
  (`e2e/helpers/isolatedLearner.ts`), with only that learner's seeded records,
  all deleted afterwards; records a killed run leaves are swept after an hour.
  Only a local Supabase or Staging is accepted. Covers profile edits (saved,
  kept after reload, blank name refused) and course progress (items marked
  complete, kept after reload, course completed). Run against a local
  `npx supabase start`; needs `E2E_SUPABASE_*` in `env.test` for Staging.

- Fixed flaky unit-test runs (2026-11-21). Files failed to load now and then
  ("React.createContext is not a function", a missing source-map-js export)
  under Vitest's worker-thread pool: 5 in 20 runs of
  `ExperienceDetail.test.jsx` + `Plans.test.jsx`. The suite now runs in child
  processes (`pool: 'forks'`): 0 in 20, three clean full runs, no slower. Also
  fixed `useRowSelection` clearing a selection made as soon as a table's rows
  appeared (it reset in an effect after the render, now during it).

- Lint catches missing imports (`no-undef` with browser, node and ES2024
  globals) and has no remaining warnings (2026-11-21).

- Split `Actions.jsx` (1,108 to 580 lines: section components under
  `src/pages/actions/` and `useActionsData.js`) and `provider/ProviderConsole.jsx`
  (1,353 lines into `ProviderCataloguesSection`, `ProviderTrainingSection`,
  `CourseRow`, the version-history and participants dialogs,
  `providerCourseColumns.jsx` and `src/lib/providerTraining.js`;
  `ProviderConsole.jsx` re-exports the two sections), with page tests added
  first (2026-11-21). The Actions tests found the summary line reading "Nothing
  needs a response right now1 new rating received"; fixed.

- Split the largest page files into focused files (2026-11-17 to
  2026-11-21): `SkillDetail.jsx` (now 865 lines, with
  `SkillKnowledgeTab`/`SkillApplicationTab`/`SkillNetworkTab`/
  `SkillDetailDialogs`), `ExperienceDetail.jsx`, `PlanDetail.jsx`,
  `provider/CourseSections.jsx` and `employer/EmployerLearnersPanel.jsx`
  (1,487 to 538 lines, with `AssignTrainingModal`, `AssignSkillModal`,
  `AssignRoleModal`, `employerLearnerColumns.jsx` and
  `useEmployerLearnersData.js`). Page tests were added first for each.
  `npm run test:e2e` passes, including the authenticated suites run
  against a local dev server on Staging data; the skill (all three tabs,
  settings and quick-log dialogs), experience and plan pages were checked
  in a browser with no console errors.

- Organisation plans follow-ups: assigned plans in the Actions inbox and
  notification bell; Plans panel set to particular plans; member names when
  assigning; team-manager goals and ratings from the organisation's teams in
  the Goals and Latest skills panels (0331); sections, order and
  prerequisites for organisation plans in the console (0332).

- Fixed the course outline's down arrow on a section's or content item's
  drag handle, which did nothing; covered by `CourseSections.test.jsx`.

- Added short-lived, read-only platform-admin user previews in a separate
  browser session, with database-enforced write blocking, start/end audit
  events, a required access reason, and privileged-account exclusion.

- Added optional authenticated Playwright infrastructure for a seeded staging
  learner. It reuses ignored storage state and covers dashboard, profile,
  connections, learning, and actions without mutating shared data.

- Completed the seven-language learner-interface pass across the main learner
  routes, shared learner components, token-link pages, connected accounts,
  course/catalogue/profile pages, and member-facing team sharing. Coverage is
  enforced by the i18n key and learner-interface tests.

- Extended translation to the team leader's panels (skills matrix, members,
  invites, rating/targets, learning, collaboration, member profile),
  `EvidenceFields`, TableControls' sorting/pagination, and the member's
  employer home including the role-alignment cluster.
