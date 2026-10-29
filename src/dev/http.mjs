/** Shared, bounded HTTP transport. Browser sessions are authorized by the caller. */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const ACTIONS = new Set(['list', 'create', 'get', 'update', 'delete', 'navigate', 'observe', 'click', 'fill', 'handoff', 'resume', 'stop', 'addEvidence', 'removeEvidence', 'report', 'diagnostics'])
const MAX_BODY = 128 * 1024
const ASSETS = new Map([['/browser-studio/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']], ['/browser-studio/styles.css', ['styles.css', 'text/css; charset=utf-8']]])

/** Create a random per-process token for same-origin mutation requests. */
export function createCsrfToken() { return randomBytes(32).toString('base64url') }

export function validToken(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false
  const a = Buffer.from(actual), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(JSON.stringify(body))
}

/** Host must be this exact local listener; cross-site requests receive no data. */
export function localRequestRejection(req, origin) {
  if (req.headers.host !== new URL(origin).host) return 403
  if (req.headers.origin !== undefined && req.headers.origin !== origin) return 403
  const fetchSite = req.headers['sec-fetch-site']
  if (fetchSite !== undefined && !['same-origin', 'none'].includes(fetchSite)) return 403
  return undefined
}

async function parseRequest(req) {
  if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
    throw Object.assign(new Error('Expected application/json'), { status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' })
  }
  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > MAX_BODY) throw Object.assign(new Error('Request too large'), { status: 413, code: 'BODY_TOO_LARGE' })
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > MAX_BODY) throw Object.assign(new Error('Request too large'), { status: 413, code: 'BODY_TOO_LARGE' })
    chunks.push(chunk)
  }
  let body
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch (error) { throw Object.assign(new Error('Invalid JSON', { cause: error }), { status: 400, code: 'INVALID_JSON' }) }
  if (body === null || Array.isArray(body) || typeof body !== 'object' || !ACTIONS.has(body.action)) {
    throw Object.assign(new Error('Unknown action'), { status: 400, code: 'INVALID_ACTION' })
  }
  if (body.input !== undefined && (body.input === null || Array.isArray(body.input) || typeof body.input !== 'object')) {
    throw Object.assign(new Error('input must be an object'), { status: 400, code: 'INVALID_INPUT' })
  }
  return body
}

/** Fixed asset allowlist; scope is resolved server-side for both HTML and API. */
export function createHttpHandler({ workbench, publicDir, csrfToken, resolveScope, requestRejection, embedded = false, health = false }) {
  return async function handle(req, res) {
    try {
      const rejected = requestRejection(req)
      if (rejected !== undefined) { sendJson(res, rejected, { error: { code: 'REQUEST_REJECTED', message: 'Request rejected' } }); return }
      const url = new URL(req.url, 'http://localhost')
      if (health && url.pathname === '/health' && req.method === 'GET') { sendJson(res, 200, { ok: true, product: 'dsh-browser-studio' }); return }
      if (url.pathname === '/api/browser-studio') {
        if (req.method !== 'POST') { res.setHeader('allow', 'POST'); sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST' } }); return }
        if (!validToken(req.headers['x-studio-csrf'], csrfToken)) { sendJson(res, 403, { error: { code: 'CSRF_REJECTED', message: 'Reload the workbench before continuing' } }); return }
        const body = await parseRequest(req)
        const scope = await resolveScope(body, req)
        const result = await workbench.execute(body.action, body.input ?? {}, scope)
        sendJson(res, 200, result)
        return
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') { sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET' } }); return }
      if (url.pathname === '/browser-studio/' || url.pathname === '/browser-studio' || url.pathname === '/') {
        const scope = await resolveScope(Object.fromEntries(url.searchParams), req)
        const config = { apiUrl: '/api/browser-studio', scope, csrfToken, embedded }
        const configJson = JSON.stringify(config).replaceAll('<', '\\u003c')
        let html = await readFile(join(publicDir, 'index.html'), 'utf8')
        const tag = `<script type="application/json" id="studio-config">${configJson}</script>`
        if (/<script\b[^>]*id=["']studio-config["'][^>]*>[\s\S]*?<\/script>/i.test(html)) html = html.replace(/<script\b[^>]*id=["']studio-config["'][^>]*>[\s\S]*?<\/script>/i, tag)
        else html = html.replace('</head>', `${tag}</head>`)
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
          'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
          'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
        })
        res.end(req.method === 'HEAD' ? undefined : html)
        return
      }
      const asset = ASSETS.get(url.pathname)
      if (asset === undefined) { sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found' } }); return }
      const data = await readFile(join(publicDir, asset[0]))
      res.writeHead(200, { 'content-type': asset[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch (error) {
      if (res.headersSent) { res.end(); return }
      const candidate = error.statusCode ?? error.status
      const status = Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : 500
      sendJson(res, status, { error: { code: error.code ?? 'ACTION_FAILED', message: error.message ?? 'Action failed' } })
    }
  }
}
