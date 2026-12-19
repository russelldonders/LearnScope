# Sourced by the disposable macOS signing job. Validate the exact app ID
# independently of the generated bundle, before granting access to signing.
case "${MOBILE_TARGET:-staging}" in
  staging)
    bundle=app.learnscope.mobile.staging
    base=1 ;;
  production)
    [[ "${GITHUB_REF:-}" == refs/tags/ios-live-internal-* ]] || return 1
    bundle=app.learnscope.mobile
    # Prior builds on this record use 1.x.y from the original workflow.
    base=2 ;;
  *) return 1 ;;
esac

verify_profile() {
  [[ "$1" == "$TEAM_ID.$bundle" ]] || { echo "Profile does not match this team and app." >&2; return 1; }
  if [[ "$bundle" == app.learnscope.mobile.staging && "$2" != production ]]; then
    echo "Refresh BETA_PROFILE_BASE64 with a distribution profile supporting Push Notifications." >&2
    return 1
  fi
}
