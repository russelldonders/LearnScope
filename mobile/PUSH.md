# Beta iPhone notifications

Enable Push Notifications on the Apple identifier app.learnscope.mobile.staging and use a push-enabled distribution profile in BETA_PROFILE_BASE64. TestFlight uses production APNs transport with the staging Supabase project.

Use Profile → Settings → Goal reminders to opt in. The bell shows in-app actions only. Registration happens in the background and the app does not display the Apple device token.

See [scheduled reminders](reminders/README.md) for deployment, testing and troubleshooting. Production reminder builds require a separate live deployment and push-enabled signing profile. See the production pilot section of the guide.
