/** Optional conformance check against the pinned DSH API, without launching DSH. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { registerStudioTools } from '../src/host/tools.mjs'
import { resolveHumanScope } from '../src/host/scope.mjs'

const rc4 = process.argv.includes('--04')
const modern = rc4 || process.argv.includes('--03')
const folder = rc4 ? 'dsh-04' : modern ? 'dsh-03' : 'dsh-api'
const requireApi = createRequire(new URL('../.verification/' + folder + '/package.json', import.meta.url))
const api = name => import(pathToFileURL(requireApi.resolve('@deepseek-ai/' + name)).href)
const { defineTool } = await import(pathToFileURL(requireApi.resolve('@deepseek-ai/dsh-tools')).href)
const id = 'browser-studio-api-check'
let session, ctx
if (modern) {
  const { Context } = await api('cordis')
  const { Session } = await api('dsh-session-store')
  const { buildSessionHeader, checkSessionLog } = await api('dsh-session')
  const { ArraySessionData, SessionDataService } = await api('dsh-session-data')
  ctx = new Context()
  const data = new ArraySessionData(checkSessionLog(id, buildSessionHeader(id), undefined, undefined, 'snapshot'), new SessionDataService(ctx))
  session = Session.fromData(data, { mode: 'create' })
} else {
  const { Session } = await api('dsh-session')
  session = Session.create(id)
}
const version = requireApi('@deepseek-ai/dsh-tools/package.json').version
assert.equal(version, rc4 ? '0.3.0-rc.4' : modern ? '0.3.0-rc.3' : '0.2.1-rc.5')
const registered = [], calls = []
const workbench = {
  async execute(action, input, scope) {
    calls.push({ action, input, scope })
    return action === 'observe'
      ? { task: { id: 't1' }, observation: { snapshotId: 's1', text: 'source', screenshotDataUrl: 'data:image/png;base64,test' } }
      : { task: { id: 't1' } }
  },
}
registerStudioTools({ effect: fn => fn(), tools: { register(tool) { registered.push(tool); return () => {} } } }, workbench, defineTool)
assert.equal(registered.length, 16)
assert.equal(new Set(registered.map(x => x.name)).size, 16)
const execution = { agent: { session }, signal: new AbortController().signal }
const create = registered.find(x => x.name === 'studio_task_create')
const result = await create.execute({ title: 'Check', goal: 'Verify DSH API', sessionId: 'attacker-session', workspaceId: 'attacker-workspace' }, execution)
assert.deepEqual(calls[0].scope, { sessionId: session.id, workspaceId: `session:${session.id}`, actor: 'agent' })
assert.equal(create.output.render({}, result)[0].type, 'text')
assert.equal(create.presentCall({ title: 'Check', goal: 'Verify DSH API' }).card, 'generic')
await assert.rejects(create.execute({ title: 'Missing goal' }, execution), /invalid arguments/)
await assert.rejects(create.execute({ title: 'Check', goal: 'Verify' }, { signal: execution.signal }), /owning DSH agent session/)
const aborted = new AbortController(); aborted.abort(new Error('cancelled'))
await assert.rejects(create.execute({ title: 'Check', goal: 'Verify' }, { ...execution, signal: aborted.signal }), /cancelled/)
const observe = registered.find(x => x.name === 'studio_browser_observe')
const observed = await observe.execute({ taskId: 't1' }, execution)
assert.equal(observed.observation.text, 'source')
assert.equal('screenshotDataUrl' in observed.observation, false)
const sessions = { get: id => id === session.id ? session : undefined }
assert.equal(resolveHumanScope(sessions, { sessionId: session.id }).actor, 'human')
assert.throws(() => resolveHumanScope(sessions, { sessionId: session.id, workspaceId: 'other' }), /Workspace does not match/)
assert.throws(() => resolveHumanScope(sessions, { sessionId: 'missing' }), /not active/)
await ctx?.fiber.dispose()
console.log(JSON.stringify({ apiVersion: version, schemasCompiled: registered.length, checks: ['genuine Session binding', 'schema required fields', 'presentation', 'missing agent rejected', 'cancellation', 'model image omission', 'human scope validation'], browserLaunched: false, dshStarted: false }, null, 2))
