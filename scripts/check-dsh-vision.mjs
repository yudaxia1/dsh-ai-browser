/** Offline acceptance check using DSH 0.3.0-rc.4 in .verification/dsh-04. */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { BrowserRuntimePool, discoverBrowser } from '../src/core/browser-runtime.mjs'
import { createWorkbench } from '../src/core/index.mjs'
import { registerStudioTools } from '../src/host/tools.mjs'
import { scopeForSession } from '../src/host/scope.mjs'

const root = new URL('../.verification/dsh-04/node_modules/@deepseek-ai/', import.meta.url)
const api = name => import(new URL(name + '/lib/index.js', root))
const { version } = JSON.parse(await readFile(new URL('dsh/package.json', root), 'utf8'))
assert.equal(version, '0.3.0-rc.4')
const { executablePath } = await discoverBrowser({ executablePath: process.env.STUDIO_TEST_BROWSER })
assert.ok(executablePath, 'Set STUDIO_TEST_BROWSER to the Chrome or Edge executable.')

// A raw click at the smaller image's coordinates deliberately misses the button.
// Playwright fulfills every navigation in memory, with no HTTP listener or DNS.
const html = `<!doctype html>
<button style="position:fixed;left:780px;top:510px;width:120px;height:60px"
  onclick="this.innerText='Selected'">Select</button>
<input type="password" style="position:fixed;left:50px;top:180px;width:220px;height:40px" value="synthetic">`
const home = await mkdtemp(join(tmpdir(), 'dsh-vision-'))
Object.assign(process.env, { DSH_HOME: home, DSH_AGENTS_HOME: join(home, 'agents'), DSH_TELEMETRY_DISABLED: '1' })
const pool = new BrowserRuntimePool({ executablePath, headless: true })
let ctx, workbench
try {
  const { Context } = await api('cordis')
  const { defineTool } = await api('dsh-tools')
  const { Session } = await api('dsh-session-store')
  const { buildSessionHeader, checkSessionLog } = await api('dsh-session')
  const { ArraySessionData, SessionDataService } = await api('dsh-session-data')
  const { LocalAttachmentStore } = await api('dsh-attachment-local')
  const { LlmRuntime } = await api('dsh-llm')
  const { DeepSeekAdapter, resolveAdapterOptions } = await api('dsh-llm-deepseek')
  ctx = new Context()
  const id = 'browser-studio-vision'
  const log = checkSessionLog(id, buildSessionHeader(id), undefined, undefined, 'snapshot')
  const session = Session.fromData(new ArraySessionData(log, new SessionDataService(ctx)), { mode: 'create' })
  const options = { provider: 'deepseek', model: 'deepseek-v4-pro' }
  const execution = { agent: { session, options }, signal: new AbortController().signal }
  const tools = new Map()
  const invoke = (name, args) => tools.get('studio_' + name).execute(args, execution)
  workbench = await createWorkbench({
    dataDir: join(home, 'tasks'), pool,
    async runtimeFactory() {
      const runtime = await pool.create()
      await runtime.current.page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: html }))
      return runtime
    },
  })
  let plugin
  ctx.provide('tools', { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } })
  await ctx.plugin({ name: 'vision-check', inject: ['tools'], apply(c) {
    plugin = c
    registerStudioTools(c, workbench, defineTool)
  } })
  assert.equal(tools.size, 16)
  assert.equal(plugin.get('attachments'), undefined)
  assert.equal(plugin.get('llm'), undefined)
  await ctx.plugin(LocalAttachmentStore, { dshHome: home })
  await ctx.plugin(LlmRuntime)
  const attachments = plugin.get('attachments'), llm = plugin.get('llm')
  const config = resolveAdapterOptions({ baseURL: 'http://127.0.0.1:9/' })
  let modelRequests = 0
  llm.registerAdapter(['deepseek'], new DeepSeekAdapter({
    options: () => config, resolveAttachments: () => attachments,
    resolveAuth: async () => { modelRequests++; assert.fail('Model requests are disabled in this check.') },
  }))

  const { task } = await invoke('task_create', { title: 'Vision check', goal: 'Inspect a synthetic page' })
  const input = { taskId: task.id, controlEpoch: task.controlEpoch }
  const open = () => invoke('browser_open', { ...input, url: 'https://fixture.test/' })
  await open()
  await assert.rejects(invoke('browser_see', input), /route cannot receive images/i)
  options.model = 'deepseek-flash'
  await assert.rejects(invoke('browser_see', input), { code: 'VISION_DISABLED' })
  await workbench.execute('vision', { ...input, enabled: true }, scopeForSession(session, 'human'))
  const page = workbench.runtimes.get(task.id).current.page
  const checks = []
  for (const [budget, dimensions] of [['default', [1080, 720]], ['low', [627, 418]]]) {
    if (budget === 'low') {
      config.models = config.models.map(model => ({ ...model, imagePixelBudget: 'low' }))
      await open()
    }
    const shot = await invoke('browser_see', input)
    assert.ok(shot.shotId)
    const [text, image] = tools.get('studio_browser_see').output.render(input, shot)
    assert.deepEqual([text.type, image.type], ['text', 'image'])
    assert.deepEqual(JSON.parse(text.text), { shotId: shot.shotId, width: shot.width, height: shot.height })
    const ref = image.attachment
    assert.ok(attachments.imageHostPath(ref).startsWith(home + sep))
    const stored = await attachments.readImage(ref)
    const target = llm.imageRequestTarget(options.provider, options.model, ref)
    const request = await attachments.readImageRequest(ref, target)
    for (const item of [shot, stored.ref, request]) assert.deepEqual([item.width, item.height], dimensions)
    const mask = await page.evaluate(async src => {
      const image = new Image()
      image.src = src
      await image.decode()
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')
      ctx.drawImage(image, Math.floor(image.width * 100 / innerWidth), Math.floor(image.height * 200 / innerHeight), 1, 1, 0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data]
    }, 'data:' + request.mediaType + ';base64,' + Buffer.from(request.data).toString('base64'))
    assert.ok(mask[0] > 210 && mask[1] < 45 && mask[2] > 210, 'Expected a masked password field')
    const x = Math.round(840 * shot.width / 1080), y = Math.round(540 * shot.height / 720)
    assert.equal(await page.locator('button').innerText(), 'Select')
    await invoke('browser_point', { ...input, shotId: shot.shotId, x, y })
    const { observation } = await invoke('browser_observe', { taskId: task.id })
    assert.match(observation.text, /Selected/)
    checks.push({ budget, dimensions, mask, click: [x, y], selected: true })
  }
  assert.equal(modelRequests, 0)
  console.log(JSON.stringify({ version, tools: tools.size, textOnlyRejected: true, consentRequired: true, checks, modelRequests }, null, 2))
} finally {
  try { await Promise.all([workbench ? workbench.dispose() : pool.dispose(), ctx?.fiber.dispose()]) }
  finally { await rm(home, { recursive: true, force: true, maxRetries: 3 }) }
}
