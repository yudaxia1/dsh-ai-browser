/** Standalone local workbench for development and real browser smoke checks. */
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWorkbench } from '../core/index.mjs'
import { createCsrfToken, createHttpHandler, localRequestRejection } from './http.mjs'

export async function startServer({ port = 4318, dataDir, browserOptions, publicDir } = {}) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const workbench = await createWorkbench({ dataDir: dataDir ?? resolve(root, '.data'), browserOptions })
  const csrfToken = createCsrfToken()
  let origin
  const handler = createHttpHandler({
    workbench, publicDir: publicDir ?? resolve(root, 'src/client'), csrfToken, health: true,
    resolveScope: () => ({ sessionId: 'local-session', workspaceId: 'local-workspace', actor: 'human' }),
    requestRejection: req => localRequestRejection(req, origin),
  })
  const server = createServer((req, res) => { void handler(req, res) })
  try {
    await new Promise((resolveListen, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', resolveListen)
    })
  } catch (error) {
    await workbench.dispose()
    throw error
  }
  origin = `http://127.0.0.1:${server.address().port}`
  return { server, workbench, origin, async close() { try { await new Promise((done, reject) => server.close(error => error ? reject(error) : done())) } finally { await workbench.dispose() } } }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.STUDIO_PORT ?? '4318')
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('STUDIO_PORT must be a valid port')
  const app = await startServer({ port, dataDir: process.env.STUDIO_DATA_DIR, browserOptions: {
    ...(process.env.STUDIO_BROWSER_PATH ? { executablePath: process.env.STUDIO_BROWSER_PATH } : {}),
    allowLocalhost: process.env.STUDIO_ALLOW_LOCALHOST === '1',
    headless: process.env.STUDIO_HEADLESS !== '0',
  } })
  console.log(`航迹 Browser Studio: ${app.origin}/browser-studio/`)
  let stopping = false
  const stop = async () => { if (stopping) return; stopping = true; await app.close(); process.exit(0) }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
