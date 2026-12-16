// Only first-party Vercel JSON calls need a native transport. Supabase,
// signed uploads, third-party URLs and local assets keep browser fetch.
export function mobileFetch(original, request, origin) {
  return async (input, init = {}) => {
    if (typeof input !== 'string' || !input.startsWith('/api/')) return original(input, init)
    const url = new URL(input, origin)
    if (url.origin !== origin || !url.pathname.startsWith('/api/')) throw Error('Invalid API path')
    if (init.signal?.aborted) throw init.signal.reason
    const headers = Object.fromEntries(new Headers(init.headers))
    if (init.body && !headers['content-type']?.includes('application/json')) {
      throw Error('This upload requires the web app.')
    }
    const result = await request({
      url: url.href, method: init.method || 'GET', headers,
      data: init.body ? JSON.parse(init.body) : undefined,
      disableRedirects: true, responseType: 'text',
    })
    if (init.signal?.aborted) throw init.signal.reason
    const body = typeof result.data === 'string' ? result.data : JSON.stringify(result.data)
    return new Response([204, 205, 304].includes(result.status) ? null : body, {
      status: result.status, headers: result.headers,
    })
  }
}
