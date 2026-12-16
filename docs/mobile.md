# LearnScope mobile engineering guide

## Assessment and implementation order

Baseline is origin/staging, four commits ahead of master at inspection. Staging drives Vercel Preview and master drives production. This review covers repository configuration, not deployed settings. React 19 JSX, BrowserRouter lazy pages, Tailwind 4 theme tokens and translated AppHeader already support narrow screens. Playwright uses TypeScript. Capacitor 8 keeps these DOM components and the Vite bundle. Expo could reuse JS data helpers but requires rewriting routing, forms, Tailwind layouts and browser course players or embedding another WebView.

1. Isolate local native assets and project generation. Keep Vercel, migrations and web build independent.
2. Use the same Supabase client, AuthContext, workspace selection and protected routes. Add device storage and PKCE before enabling OAuth.
3. Adapt the existing filtered navigation and evidence form. Test learner and manager journeys first.
4. Validate generated native projects, sign staging only in a restricted cloud environment, then verify on hardware before distribution.

Profiles, experience, qualifications, skills, confidence, learning and assessment pages remain shared. Manager contexts and employer/provider memberships drive workspace access. Coaches, administrators and learners must still pass existing server checks. Navigation visibility is not authorization. SQL migrations and storage policies govern sharing, evidence and validation. No checked-in supabase/functions directory. Vercel api/ handles privileged operations including email, AI and LTI. vercel.json also proxies course content with CSP sandboxing. A local WebView has neither those routes nor those response headers. Do not load arbitrary remote pages into the bridge or relax RLS to compensate. Existing quality, Playwright and platform release workflows remain separate.
