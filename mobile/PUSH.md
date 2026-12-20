# First TestFlight push

Enable Push Notifications on Apple identifier app.learnscope.mobile.staging. Create a new App Store Connect distribution profile for that identifier with the existing distribution certificate. Replace BETA_PROFILE_BASE64 in the ios-staging GitHub environment with the base64 profile. Keep the old profile for rollback. Run the staging TestFlight workflow only after approval.

Install the update, open the bell and tap Enable test notifications. Allow the prompt. Copy the current token only to Apple's Push Notifications Console. This staging-only test displays it temporarily and does not store it on the backend.

In https://developer.apple.com/notifications/push-console/ select the app and production APNs (TestFlight uses production Apple transport even with staging Supabase). Create an alert for the token. Use only generic text such as "LearnScope test". Background the app and send once. Check the lock screen and tap to open. If missing, check Focus and notification settings. Test denial via Settings and retry. Disable alerts in Settings after testing.

No automatic sends or account association. Before automating, implement authenticated device ownership, logout and account switch revocation, per-user preferences, invalid-token cleanup and server-only APNs signing. Never send learner details on the lock screen.

## Scheduled goal reminders in Beta

The manual test above is independent. Automatic delivery requires the [staging database and worker](reminders/README.md) plus an updated Beta app. Production builds exclude the preference RPC and listener. The bell remains the in-app notification centre.
