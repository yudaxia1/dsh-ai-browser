import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createWorkbench } from '../src/core/index.mjs';
import { createFixtureSite } from './fixtures/site.mjs';

const executablePath = [
  process.env.STUDIO_TEST_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean).find(candidate => existsSync(candidate));

const human = { workspaceId: 'fixture-workspace', sessionId: 'fixture-session', actor: 'human' };
const agent = { ...human, actor: 'agent' };
const stranger = { ...human, sessionId: 'other-fixture-session' };
const hasCode = code => error => error?.code === code;
const getElement = (observation, name) => {
  const element = observation.elements.find(item => item.name === name);
  assert.ok(element, `Expected page element: ${name}. Found: ${observation.elements.map(item => item.name).join(', ')}`);
  return element;
};

async function removeTestDirectory(directory) {
  const resolved = path.resolve(directory);
  assert.ok(resolved.startsWith(path.resolve(tmpdir()) + path.sep));
  assert.ok(path.basename(resolved).startsWith('dsh-studio-e2e-'));
  await rm(resolved, { recursive: true, force: true });
}

test('real Chromium research workflow preserves evidence, isolation, and human control', {
  timeout: 90000,
  skip: executablePath ? false : 'Set STUDIO_TEST_BROWSER to a Chrome/Edge executable for the real browser suite.',
}, async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'dsh-studio-e2e-'));
  const site = await createFixtureSite();
  const config = { dataDir, browserOptions: { executablePath, headless: true, allowLocalhost: true } };
  let workbench = await createWorkbench(config);
  t.after(async () => {
    const cleanup = await Promise.allSettled([workbench.dispose(), site.close()]);
    await removeTestDirectory(dataDir);
    const failed = cleanup.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  });
  let task;
  let initialObservation;
  const quote = 'Alpha Studio stores research evidence with source links and capture times.';

  await t.test('open and observe the actual local page, then capture verified evidence and export notes', async () => {
    ({ task } = await workbench.execute('create', { title: '比较 Alpha 与 Beta', goal: '核对两项虚构产品的资料并保存来源。' }, human));
    assert.equal(task.controller, 'human');
    ({ task } = await workbench.execute('navigate', { taskId: task.id, url: site.url, controlEpoch: task.controlEpoch }, human));
    const observed = await workbench.execute('observe', { taskId: task.id }, human);
    initialObservation = observed.observation;
    assert.equal(new URL(initialObservation.url).origin, site.url);
    assert.match(initialObservation.text, /Alpha Studio stores research evidence/);
    assert.match(initialObservation.screenshotDataUrl, /^data:image\/png;base64,iVBOR/);
    await assert.rejects(workbench.execute('addEvidence', { taskId: task.id, quote: 'This quote does not occur on this fixture page.' }, human), hasCode('INVALID_QUOTE'));
    ({ task } = await workbench.execute('addEvidence', { taskId: task.id, quote, note: '用于核对来源引用。' }, human));
    assert.equal(task.evidence.length, 1);
    assert.equal(task.evidence[0].quote, quote);
    assert.equal(new URL(task.evidence[0].url).origin, site.url);
    assert.ok(Number.isFinite(Date.parse(task.evidence[0].capturedAt)));
    const report = await workbench.execute('report', { taskId: task.id }, human);
    assert.ok(report.markdown.includes(quote.slice(0, -1)));
    assert.ok(report.markdown.includes(site.url));
    assert.match(report.filename, /\.md$/);
  });

  await t.test('session scope is enforced and each task gets isolated site storage', async () => {
    await assert.rejects(workbench.execute('get', { taskId: task.id }, stranger), hasCode('TASK_NOT_FOUND'));
    assert.deepEqual((await workbench.execute('list', {}, stranger)).tasks, []);
    ({ task } = await workbench.execute('navigate', { taskId: task.id, url: `${site.url}/write-cookie?value=task-one`, controlEpoch: task.controlEpoch }, human));
    const { task: separateTask } = await workbench.execute('create', { title: '隔离任务', goal: '验证新任务不继承另一任务的站点状态。' }, human);
    await workbench.execute('navigate', { taskId: separateTask.id, url: `${site.url}/read-cookie`, controlEpoch: separateTask.controlEpoch }, human);
    const separateObservation = await workbench.execute('observe', { taskId: separateTask.id }, human);
    assert.match(separateObservation.observation.text, /No fixture account/);
    await workbench.execute('stop', { taskId: separateTask.id }, human);
  });

  await t.test('handoff revokes agent input and resume requires a fresh page observation', async () => {
    ({ task } = await workbench.execute('navigate', { taskId: task.id, url: site.url, controlEpoch: task.controlEpoch }, human));
    const beforeResume = await workbench.execute('observe', { taskId: task.id }, human);
    ({ task } = await workbench.execute('resume', { taskId: task.id, controlEpoch: task.controlEpoch }, human));
    assert.equal(task.controller, 'agent');
    await assert.rejects(workbench.execute('click', {
      taskId: task.id, controlEpoch: task.controlEpoch, snapshotId: beforeResume.observation.snapshotId,
      ref: getElement(beforeResume.observation, '查看 Beta 资料').ref,
    }, agent), hasCode('FRESH_OBSERVATION_REQUIRED'));
    const current = await workbench.execute('observe', { taskId: task.id }, agent);
    const oldEpoch = task.controlEpoch;
    ({ task } = await workbench.execute('click', {
      taskId: task.id, controlEpoch: oldEpoch, snapshotId: current.observation.snapshotId,
      ref: getElement(current.observation, '查看 Beta 资料').ref,
    }, agent));
    const detail = await workbench.execute('observe', { taskId: task.id }, agent);
    assert.match(detail.observation.text, /Beta Studio exports Markdown evidence notes/);
    await assert.rejects(workbench.execute('click', {
      taskId: task.id, controlEpoch: task.controlEpoch, snapshotId: initialObservation.snapshotId,
      ref: getElement(initialObservation, '查看 Beta 资料').ref,
    }, agent), hasCode('STALE_SNAPSHOT'));
    ({ task } = await workbench.execute('handoff', { taskId: task.id }, human));
    assert.equal(task.controller, 'human');
    await assert.rejects(workbench.execute('navigate', { taskId: task.id, url: site.url, controlEpoch: oldEpoch }, agent), hasCode('CONTROL_LOST'));
  });

  await t.test('manual form editing follows fresh references and submits the fixture once', async () => {
    ({ task } = await workbench.execute('navigate', { taskId: task.id, url: site.url, controlEpoch: task.controlEpoch }, human));
    let { observation } = await workbench.execute('observe', { taskId: task.id }, human);
    ({ task } = await workbench.execute('fill', { taskId: task.id, controlEpoch: task.controlEpoch, snapshotId: observation.snapshotId, ref: getElement(observation, '研究员').ref, value: '测试研究员' }, human));
    ({ observation } = await workbench.execute('observe', { taskId: task.id }, human));
    ({ task } = await workbench.execute('fill', { taskId: task.id, controlEpoch: task.controlEpoch, snapshotId: observation.snapshotId, ref: getElement(observation, '研究备注').ref, value: '这是完全本地的测试备注。' }, human));
    ({ observation } = await workbench.execute('observe', { taskId: task.id }, human));
    ({ task } = await workbench.execute('click', { taskId: task.id, controlEpoch: task.controlEpoch, snapshotId: observation.snapshotId, ref: getElement(observation, '提交测试备注').ref }, human));
    ({ observation } = await workbench.execute('observe', { taskId: task.id }, human));
    assert.match(observation.text, /Research submission was accepted exactly once/);
    assert.deepEqual(site.submissions, [{ researcher: '测试研究员', notes: '这是完全本地的测试备注。' }]);
  });

  await t.test('stopping releases live contexts and restart preserves notes without pretending to restore pages', async () => {
    ({ task } = await workbench.execute('stop', { taskId: task.id }, human));
    assert.equal(task.status, 'stopped');
    await assert.rejects(workbench.execute('observe', { taskId: task.id }, human), hasCode('TASK_STOPPED'));
    const diagnostics = await workbench.execute('diagnostics', {}, human);
    assert.equal(diagnostics.activeContexts, 0);
    await workbench.dispose();
    workbench = await createWorkbench(config);
    const restored = await workbench.execute('get', { taskId: task.id }, human);
    assert.equal(restored.task.status, 'stopped');
    assert.equal(restored.task.evidence[0].quote, quote);
    await assert.rejects(workbench.execute('observe', { taskId: task.id }, human), hasCode('TASK_STOPPED'));
    const report = await workbench.execute('report', { taskId: task.id }, human);
    assert.ok(report.markdown.includes(quote.slice(0, -1)));
  });
});

test('real in-flight navigation drains while handoff revokes queued input and stop retains final stopped status', {
  timeout: 30000,
  skip: executablePath ? false : 'Set STUDIO_TEST_BROWSER to a Chrome/Edge executable for the real browser suite.',
}, async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'dsh-studio-e2e-'));
  const site = await createFixtureSite();
  const workbench = await createWorkbench({ dataDir, browserOptions: { executablePath, headless: true, allowLocalhost: true } });
  t.after(async () => {
    site.releaseSlowResponses();
    await Promise.allSettled([workbench.dispose(), site.close()]);
    await removeTestDirectory(dataDir);
  });
  async function waitForSlowRequest(previousCount) {
    const deadline = Date.now() + 10000;
    while (site.requests.filter(item => item.pathname === '/slow').length <= previousCount) {
      if (Date.now() >= deadline) throw new Error('The browser did not reach the slow fixture.');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }

  const { task } = await workbench.execute('create', { title: '接管排队输入', goal: '旧租约的排队导航不能在接管后执行。' }, agent);
  const firstNavigation = workbench.execute('navigate', { taskId: task.id, url: `${site.url}/slow`, controlEpoch: task.controlEpoch }, agent);
  await waitForSlowRequest(0);
  const queuedNavigation = workbench.execute('navigate', { taskId: task.id, url: `${site.url}/details`, controlEpoch: task.controlEpoch }, agent).then(result => ({ result }), error => ({ error }));
  const handoff = workbench.execute('handoff', { taskId: task.id }, human);
  site.releaseSlowResponses();
  await firstNavigation;
  assert.equal((await queuedNavigation).error?.code, 'CONTROL_LOST');
  const transferred = await handoff;
  assert.equal(transferred.task.controller, 'human');
  assert.equal(site.requests.some(item => item.pathname === '/details'), false, 'The revoked queued operation never reached the site.');

  const beforeSecondSlow = site.requests.filter(item => item.pathname === '/slow').length;
  const secondNavigation = workbench.execute('navigate', { taskId: task.id, url: `${site.url}/slow?second=1`, controlEpoch: transferred.task.controlEpoch }, human);
  await waitForSlowRequest(beforeSecondSlow);
  const stop = workbench.execute('stop', { taskId: task.id }, human);
  site.releaseSlowResponses();
  await secondNavigation;
  const stopped = await stop;
  assert.equal(stopped.task.status, 'stopped');
  assert.equal(stopped.task.page.live, false);
  assert.equal((await workbench.execute('diagnostics', {}, human)).activeContexts, 0);
});
