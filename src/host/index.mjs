/** Independent DSH plugin. It does not replace or fork a browser provider. */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createWorkbench } from '../core/index.mjs'
import { createCsrfToken, createHttpHandler } from '../dev/http.mjs'
import { resolveHumanScope, scopeForSession } from './scope.mjs'
import { registerStudioTools, TOOL_SPECS } from './tools.mjs'

export const name = 'browser-studio'
export const inject = ['webServer', 'connection', 'sessions', 'tools']

export async function apply(ctx, config = {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) throw new Error('browser-studio config must be an object')
  for (const key of ['dataDirectory', 'browserPath']) {
    if (config[key] !== undefined && (typeof config[key] !== 'string' || !config[key].trim())) throw new Error(`browser-studio ${key} must be a nonempty string`)
  }
  for (const key of ['headless', 'allowLocalhost']) {
    if (config[key] !== undefined && typeof config[key] !== 'boolean') throw new Error(`browser-studio ${key} must be boolean`)
  }
  const dataDir = resolve(config.dataDirectory ?? '.browser-studio')
  const browserOptions = {
    ...(config.browserPath ? { executablePath: config.browserPath } : {}),
    headless: config.headless !== false,
    allowLocalhost: config.allowLocalhost === true,
  }
  const workbench = await createWorkbench({ dataDir, browserOptions })
  ctx.effect(() => () => workbench.dispose(), 'browser-studio.runtime')
  const hostWorkbench = {
    async execute(action, input, scope) {
      const result = await workbench.execute(action, input, scope)
      if (action !== 'diagnostics') return result
      return { ...result, dsh: { registeredTools: TOOL_SPECS.filter(spec => ctx.tools.get(spec.name) !== undefined).map(spec => spec.name) } }
    },
  }
  const csrfToken = createCsrfToken()
  const handler = createHttpHandler({
    workbench: hostWorkbench, publicDir: fileURLToPath(new URL('./public/', import.meta.url)), csrfToken, embedded: true,
    resolveScope: body => resolveHumanScope(ctx.sessions, body),
    requestRejection: req => ctx.connection.requestRejection(req),
  })
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/browser-studio', handler }), 'browser-studio.assets')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/api/browser-studio', handler }), 'browser-studio.api')
  registerStudioTools(ctx, hostWorkbench, defineTool)
  ctx.on('agent/disposed', async ({ agent }) => { await workbench.disposeScope(scopeForSession(agent.session, 'agent')) })
}
