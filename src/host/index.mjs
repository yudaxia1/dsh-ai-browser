/** Host owns every task binding. Only the DSH owner connection drives the panel. */
import { isAbsolute, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createWorkbench } from '../core/index.mjs'
import { resolveHumanScope, scopeForSession } from './scope.mjs'
import { registerStudioTools, TOOL_SPECS } from './tools.mjs'
import { hostInject, registerRemote } from './remote-host.mjs'

export const name = 'browser-studio'
export const inject = [...hostInject, 'sessions', 'tools']

export async function apply(ctx, config = {}) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('browser-studio config must be an object')
  for (const key of ['dataDirectory', 'browserPath']) {
    if (config[key] !== undefined && (typeof config[key] !== 'string' || !config[key].trim())) throw new Error(key + ' must be a nonempty string')
  }
  if (config.browserPath && !isAbsolute(config.browserPath)) throw new Error('browserPath must be an absolute path')
  if (config.headless !== undefined && typeof config.headless !== 'boolean') throw new Error('headless must be boolean')
  if (config.allowLocalhost !== undefined && typeof config.allowLocalhost !== 'boolean') throw new Error('allowLocalhost must be boolean')
  const workbench = await createWorkbench({
    dataDir: resolve(config.dataDirectory ?? '.browser-studio'),
    browserOptions: { executablePath: config.browserPath, headless: config.headless !== false, allowLocalhost: config.allowLocalhost === true },
  })
  ctx.effect(() => () => workbench.dispose(), 'browser-studio.runtime')
  const host = {
    async execute(action, input, scope) {
      const result = await workbench.execute(action, input, scope)
      if (action !== 'diagnostics') return result
      const registeredTools = TOOL_SPECS.filter(spec => ctx.tools.get(spec.name) !== undefined).map(spec => spec.name)
      return { ...result, dsh: { registeredTools } }
    },
  }
  registerRemote(ctx, async (sessionId, action, input) => {
    const scope = resolveHumanScope(ctx.sessions, { sessionId })
    return host.execute(action, input, scope)
  })
  registerStudioTools(ctx, host, defineTool)
  ctx.on('agent/disposed', async ({ agent }) => { await workbench.disposeScope(scopeForSession(agent.session)) })
}
