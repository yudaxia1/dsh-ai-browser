import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

const manifest = async dir => JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))

/** Use a fresh test home and install the actual release archive through DSH's normal web-profile command. */
export async function install(root, run, report) {
  const dsh = join(root, '.verification/dsh-04/node_modules/@deepseek-ai/dsh')
  const cli = join(dsh, 'lib/bin.js')
  report.hostVersion = (await manifest(dsh)).version
  assert.equal(report.hostVersion, '0.3.0-rc.4')
  const plugin = await manifest(root)
  const file = plugin.name + '-' + plugin.version + '.tgz'
  const archive = await readFile(join(root, 'release', file))
  report.sha256 = createHash('sha256').update(archive).digest('hex')
  const staging = join(run, file)
  await writeFile(staging, archive)
  const workspace = join(run, 'workspace')
  const home = join(run, 'home')
  const profile = join(run, 'profile')
  const tmp = join(run, 'tmp')
  for (const dir of [workspace, profile, tmp, join(run, 'agents')]) await mkdir(dir)

  // No inherited credentials, proxies, package-manager configuration or user profile.
  const keys = ['SystemRoot', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'ProgramW6432',
    'COMSPEC', 'PATHEXT', 'OS', 'WINDIR', 'PROCESSOR_ARCHITECTURE']
  const env = {
    ...Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]])),
    PATH: dirname(process.execPath) + delimiter + process.env.PATH,
    USERPROFILE: profile, HOME: profile, TEMP: tmp, TMP: tmp, TMPDIR: tmp,
    LOCALAPPDATA: join(profile, 'AppData/Local'), APPDATA: join(profile, 'AppData/Roaming'),
    XDG_CONFIG_HOME: join(profile, '.config'), XDG_CACHE_HOME: join(profile, '.cache'),
    DSH_HOME: home, DSH_AGENTS_HOME: join(run, 'agents'), DSH_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1',
    NO_COLOR: '1', CI: 'true',
  }
  for (const prefix of ['npm_config_', 'pnpm_config_']) {
    env[prefix + 'offline'] = 'true'
    env[prefix + 'ignore_scripts'] = 'true'
    env[prefix + 'registry'] = 'http://127.0.0.1:9/'
    env[prefix + 'store_dir'] = join(run, 'store')
  }
  execFileSync(process.execPath, [cli, 'plugin', '--profile', 'web', 'add', staging],
    { cwd: workspace, env, stdio: 'pipe', windowsHide: true, timeout: 60000 })
  const installed = join(home, 'profiles/web')
  assert.ok((await manifest(installed)).dsh.profile.bundles.includes(plugin.name))
  const pkg = join(installed, 'node_modules', plugin.name)
  for (const name of ['lib/index.mjs', 'lib/client.js', 'cordis.patch.yml']) {
    assert.ok((await readFile(join(pkg, name))).equals(await readFile(join(root, name))))
  }
  report.playwright = (await manifest(join(pkg, 'node_modules/playwright-core'))).version
  assert.equal(report.playwright, plugin.dependencies['playwright-core'])
  return { cli, env, workspace, installed }
}

export async function launch(host, run, executablePath, origin) {
  const { cli, env, workspace, installed } = host
  const patch = [
    '- id: ui-settings-general', '  config:', '    welcomeNoticeVersion: 2026-09-28.1',
    '- id: workspace-controller', '  config:', '    documentsDirectory: ' + JSON.stringify(workspace),
    '- id: browser-studio', '  config:', '    browserPath: ' + JSON.stringify(executablePath),
    '    headless: true', '    allowLocalhost: true', '    dataDirectory: ' + JSON.stringify(join(run, 'tasks')),
    '- id: llm-deepseek', '  config:', '    baseURL: ' + JSON.stringify(origin),
    '    models:', '      - id: deepseek-flash', '        name: 本地模拟模型',
    '        inputModalities: [text, image]', '        contextWindow: 1048576', '',
  ].join('\n')
  await writeFile(join(installed, 'cordis.patch.yml'), patch)
  const child = spawn(process.execPath, [cli, 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
    cwd: workspace, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...env, DEEPSEEK_BASE_URL: origin, DEEPSEEK_SEARCH_BASE_URL: origin, DEEPSEEK_API_KEY: 'fixture-' + randomUUID(),
      NODE_OPTIONS: '--import=' + new URL('./loopback.mjs', import.meta.url).href,
    },
  })
  const exit = once(child, 'exit').catch(() => {})
  // Neither the host token nor any DSH log output belongs in captured evidence.
  let tail = '', url
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', chunk => {
      if (url) return
      tail = (tail + chunk).slice(-8192)
      url = tail.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+(?=\s)/)?.[0]
    })
  }
  return {
    async ready() {
      for (let i = 0; i < 180 && !url && child.exitCode === null; i++) await delay(250)
      assert.ok(url)
      return url
    },
    async close() {
      if (child.exitCode === null) {
        child.stdin.end()
        await Promise.race([exit, delay(1000)])
        if (child.exitCode === null) child.kill()
      }
      await exit
    },
  }
}
