# LearnScope · Internal iPhone beta 1.0.0

Draft for App Store Connect. Use only after a signed build has passed staging sign-in and upload checks. Use the build number Apple processed.

## Beta app description

LearnScope helps you track professional skills, record learning and share progress with people you choose. Use your staging account to practise recording evidence and reviewing a skill on your phone. Managers can record an observation for skills a team member has shared with them.

## What to test

Use fictional data and sample documents. Keep real certificates, customer details and identifiable workplace footage out of this test.

1. Sign in. Check Home, Skills, Learning and More. Try larger text, dark mode and VoiceOver.
2. If you already have a skill, tap Log activity on Home. Add an example of something you practised.
3. Open a practical assessment. Choose a level and attach a sample photo or a short video under 10 MB. Check the file name and size. Remove it, choose another and save. Reopen the assessment history to check the result.
4. Try turning on Airplane Mode before saving. Keep the form open, reconnect and save once. If a rating was recorded but an upload failed, check the history before taking another action.
5. Managers can open My team and rate a shared skill. Record what happened and the outcome. Check that unrelated learners and unshared evidence remain private.
6. Sign out and reopen the app. Confirm that the previous account is no longer visible.

Send feedback through TestFlight. Include your iPhone model, iOS version, build number, role and the steps that led to the problem. Crop or redact personal information. Never include passwords, authentication links or private evidence.

## Known limitations

Changes are not queued offline. Closing the form or app can lose unsaved work. Files are limited to 10 MB each. Some course packages require signing in through the browser. Platform administrator previews use the web console. Face ID and push notifications are unavailable in this beta.

## Release owner checklist

- Verify bundle app.learnscope.mobile, callback scheme app.learnscope.staging, the staging account banner and the moss LearnScope mark. The beta replaces any installed App Store version.
- Confirm that staged accounts have only the required roles, consent and test data. Verify recovery on the same iPhone, app switcher privacy and interrupted uploads before inviting anyone.
- Use internal testers only. Check export compliance and feedback contact details. Obtain explicit approval for upload and distribution.
