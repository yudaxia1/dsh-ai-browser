/** Run only local tool calls through DSH's real native registry and batch pipeline. */
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorkbench } from '../src/core/index.mjs'
import { createFixtureSite } from '../test/fixtures/site.mjs'
import { registerStudioTools } from '../src/host/tools.mjs'

const folder = process.argv.includes('--03') ? 'dsh-03' : 'dsh-04'
const from = createRequire(new URL('../.verification/' + folder + '/package.json', import.meta.url))
const api = name => import(pathToFileURL(from.resolve('@deepseek-ai/' + name)).href)
const { Context } = await api('cordis')
const { ToolsService, defineTool } = await api('dsh-tools')
const { NativeToolRegistry } = await api('dsh-tools/pipeline')
const { Session } = await api('dsh-session-store')
const { buildSessionHeader, checkSessionLog } = await api('dsh-session')
const { ArraySessionData, SessionDataService } = await api('dsh-session-data')
const ctx = new Context()
const id = 'studio-local-tool-batch'
const data = new ArraySessionData(checkSessionLog(id, buildSessionHeader(id), undefined, undefined, 'snapshot'), new SessionDataService(ctx))
const agent = { session: Session.fromData(data, { mode: 'create' }) }
const site = await createFixtureSite()
const dataDir = await mkdtemp(join(tmpdir(), 'dsh-batch-'))
const bench = await createWorkbench({ dataDir, browserOptions: { executablePath: process.env.STUDIO_TEST_BROWSER, allowLocalhost: true } })
const controller = new AbortController()
let next = 0
async function batch(...items) {
  const calls = items.map(([name, args]) => ({ type: 'toolCall', id: 'step' + ++next, name: 'studio_' + name, arguments: JSON.stringify(args) }))
  const { results, concluded } = await ctx.tools.execute({ agent, calls, signal: controller.signal })
  assert.equal(concluded, calls.some(call => call.name === 'studio_handoff'))
  assert.deepEqual(results.map(row => row.callId), calls.map(call => call.id))
  return results.map(({ result }) => {
    assert.equal(result.isError, false, JSON.stringify(result.error))
    assert.deepEqual(JSON.parse(result.content[0].text), result.value)
    return result.value
  })
}
try {
  // No prompt or provider is needed. The real tools service expects a schema sink.
  ctx.provide('systemPrompt', { tools() {} })
  await ctx.plugin(ToolsService)
  ctx.tools.setRoot(new NativeToolRegistry())
  registerStudioTools(ctx, bench, defineTool)
  const tasks = await batch(...['Alpha', 'Beta'].map(title => ['task_create', { title, goal: 'Check the local test page' }]))
  const [one, two] = tasks.map(({ task }) => ({ taskId: task.id, controlEpoch: task.controlEpoch }))
  // A serialized batch would hang until the watchdog releases the first URL.
  let timer, stalled = false
  const watchdog = setTimeout(() => { stalled = true; site.releaseSlowResponses() }, 10000)
  timer = setInterval(() => {
    if (['/slow', '/'].every(path => site.requests.some(req => req.pathname === path))) site.releaseSlowResponses()
  }, 15)
  let opened
  try {
    opened = await batch(['browser_open', { ...one, url: site.url + '/slow' }], ['browser_open', { ...two, url: site.url }])
  } finally { clearInterval(timer); clearTimeout(watchdog) }
  assert.equal(stalled, false, 'Expected independent opens to overlap')
  const [{ observation: alpha }, { observation: beta }] = opened
  assert.match(alpha.text, /Slow navigation/)
  const ref = beta.elements.find(item => item.name === '显示补充资料').ref
  const [clicked] = await batch(['browser_click', { ...two, snapshotId: beta.snapshotId, ref }])
  assert.match(clicked.observation.text, /补充资料已经更新/)
  const [passage] = await batch(['evidence_capture', { taskId: two.taskId, quote: 'Alpha Studio' }])
  assert.equal(passage.evidence.quote, 'Alpha Studio')
  const [report] = await batch(['report', { taskId: two.taskId }])
  assert.match(report.markdown, /Alpha Studio/)
  const [paused] = await batch(['handoff', { ...two, reason: '核对资料' }])
  assert.equal(paused.task.controller, 'human')
  await batch(['tasks', {}], ['task_get', { taskId: two.taskId }], ['diagnostics', {}])
  console.log(from('@deepseek-ai/dsh-tools/package.json').version, 'native DSH tool pipeline passed:', next, 'calls, overlapping tabs in independent tasks, structured results, evidence and handoff')
} finally {
  controller.abort()
  site.releaseSlowResponses()
  await Promise.all([bench.dispose(), site.close(), ctx.fiber.dispose()])
  await rm(dataDir, { recursive: true, force: true, maxRetries: 3 })
}
