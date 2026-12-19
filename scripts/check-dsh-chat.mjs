/**
 * Offline DSH chat acceptance test. Run with Node 24.22.3+ after packing the current release.
 * Requires @deepseek-ai/dsh@0.3.0-rc.4 in .verification/dsh-04 and a local Chrome or Edge.
 * The conversation and tools use the actual web host. Only the model and example site are local fixtures.
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { discoverBrowser } from '../src/core/browser-runtime.mjs'
import { install, launch } from './chat-check/host.mjs'
import { answer, prompt, startFixture } from './chat-check/messages.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = join(root, '.verification/dsh-04/studio-chat')
await mkdir(output, { recursive: true })
const run = await mkdtemp(join(output, 'web-'))
const report = {
  model: 'Synthetic local Messages responses', node: process.version, tools: [], responses: [],
  prompts: 0, clicks: 0, pageErrors: 0, httpErrors: 0, consoleErrors: 0, ok: false,
}
let fixture, web, browser
let stage = 'discover Chrome or Edge (set STUDIO_TEST_BROWSER if necessary)'
async function waitFor(condition) {
  for (let i = 0; i < 120; i++) {
    if (report.failedAt) break
    if (await condition()) return
    await delay(200)
  }
  throw new Error('Check timed out')
}

async function openPanel(page) {
  const preview = page.getByRole('dialog', { name: '预览版说明' })
  const close = page.getByRole('dialog').getByRole('button', { name: /关闭|稍后|跳过|暂不/ }).first()
  const toggle = page.getByRole('button', { name: '打开右侧边栏' }).first()
  const workspace = page.getByRole('treeitem', { name: '默认工作区' }).first()
  const create = page.getByRole('button', { name: '新建会话', exact: true }).first()
  await waitFor(async () => {
    if (await preview.isVisible()) await preview.getByRole('button', { name: '继续' }).click()
    else if (await close.isVisible()) await close.click()
    else if (await toggle.isVisible()) return true
    else if (await workspace.isVisible()) {
      await workspace.hover()
      const button = workspace.getByRole('button', { name: /新建会话/ }).first()
      if (await button.isVisible()) await button.click()
      else await workspace.click()
    } else if (await create.isVisible()) await create.click()
    await delay(600)
  })
  // Account setup can arrive just after the first render of the chat.
  await close.waitFor({ timeout: 1200 }).catch(() => {})
  if (await close.isVisible()) await close.click()
  await toggle.click()
  const panel = page.locator('.studio-panel').first()
  const entry = page.getByRole('button', { name: /航迹/ }).last()
  const more = page.getByRole('button', { name: '更多工具' })
  await waitFor(async () => await panel.isVisible() || await entry.isVisible() || await more.isVisible())
  if (!await panel.isVisible()) {
    if (!await entry.isVisible()) await more.click()
    await page.getByText(/航迹/).last().click()
  }
  await panel.waitFor()
  return panel
}

try {
  const { executablePath } = await discoverBrowser({ executablePath: process.env.STUDIO_TEST_BROWSER })
  assert.ok(executablePath)
  stage = 'install the release tarball in an offline DSH 0.3.0-rc.4 profile'
  const host = await install(root, run, report)
  stage = 'launch the isolated DSH web host'
  fixture = await startFixture(report)
  web = await launch(host, run, executablePath, fixture.origin)
  const url = await web.ready()
  const origin = new URL(url).origin
  stage = 'open the web client in a temporary browser context'
  browser = await chromium.launch({ executablePath, headless: true, env: host.env })
  report.browser = browser.version()
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1600, height: 960 }, serviceWorkers: 'block' })
  await context.route('**/*', route => {
    const target = new URL(route.request().url())
    if (target.origin !== origin) return route.abort()
    if (target.pathname === '/api/session/prompt') report.prompts++
    return route.continue()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', () => report.pageErrors++)
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors++ })
  page.on('response', response => { if (response.status() >= 400) report.httpErrors++ })
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 })
  stage = 'open the 航迹 sidebar in a new DSH conversation'
  const panel = await openPanel(page)
  stage = 'send the native DSH prompt'
  const composer = page.getByRole('textbox', { name: /描述你想要构建|调用指令/ }).first()
  await composer.click()
  await page.keyboard.insertText(prompt)
  await page.keyboard.press('Enter')

  stage = 'wait for the real tool loop to hand off'
  const image = panel.locator('.studio-live img')
  const resume = panel.getByRole('button', { name: '交还并继续', exact: true })
  await waitFor(async () => report.responses.length === 3 && await resume.isVisible() && await image.isVisible())
  await delay(1400)
  assert.equal(report.prompts, 1)
  assert.equal(report.clicks, 1)
  assert.equal(report.tools.length, 4)
  const capture = async label => {
    const steps = page.getByText(/^已完成，用时/).last()
    if (await steps.isVisible()) await steps.click()
    await page.mouse.move(100, 900)
    await delay(500)
    await page.screenshot({ path: join(run, label + '.png') })
  }
  await capture('chat-handoff')

  stage = 'confirm the selected book in the live sidebar'
  const box = await image.boundingBox()
  // Footer button centre in the 1080×720 library fixture.
  await page.mouse.click(box.x + box.width * 932 / 1080, box.y + box.height * 637 / 720)
  await waitFor(() => report.reviewed)
  stage = 'return control, receive the second prompt and observe the manual change'
  await resume.click()
  await waitFor(() => report.completed)
  await page.getByText(answer, { exact: false }).first().waitFor()
  await capture('chat-finish')
  assert.equal(report.responses.length, 7)
  assert.equal(report.prompts, 2)
  assert.equal(report.pageErrors + report.httpErrors + report.consoleErrors, 0)
  report.ok = true
} catch {
  // Never dump stack traces, conversation bodies, request headers, credentials or tokenized URLs.
  report.failedAt ??= stage
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  await web?.close()
  fixture?.close()
  await writeFile(join(run, 'chat-results.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(relative(root, run), JSON.stringify(report))
}
