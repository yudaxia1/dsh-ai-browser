/** Preloaded only in the isolated test host. Decline remote fetches, including redirects. */
const fetchLocal = globalThis.fetch
globalThis.fetch = (input, options) => {
  const url = new URL(input?.url ?? input)
  if (url.hostname !== '127.0.0.1') return Promise.reject(new Error('Loopback only in this test'))
  return fetchLocal(input, { ...options, redirect: 'error' })
}
