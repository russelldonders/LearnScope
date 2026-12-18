export function showOffline(person = null) {
  window.dispatchEvent(new CustomEvent('learnscope-offline', { detail: person }))
}
