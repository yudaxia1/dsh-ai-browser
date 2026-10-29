import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorkbench } from '../src/core/index.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const human = { workspaceId: 'workspace-a', sessionId: 'session-a', actor: 'human' };
const agent = { ...human, actor: 'agent' };
const outsider = { workspaceId: human.workspaceId, sessionId: 'session-b', actor: 'human' };
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j/2QAAAAASUVORK5CYII=';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

class FakeRuntime {
  constructor({ gate, started } = {}) {
    this.gate = gate;
    this.started = started;
    this.url = 'https://example.org/';
    this.revision = 0;
    this.snapshots = new Set();
    this.navigationCount = 0;
    this.closed = false;
    this.value = null;
  }
  metadata() { return { id: 'page-a', url: this.url, title: 'Observed source', revision: this.revision, live: true }; }
  async navigate(url) {
    this.navigationCount += 1;
    this.started?.resolve();
    if (this.gate) await this.gate.promise;
    this.url = url; this.revision += 1; this.snapshots.clear();
    return this.metadata();
  }
  async observe() {
    const snapshotId = `snapshot-${this.snapshots.size + 1}-${this.revision}`;
    this.snapshots.add(snapshotId);
    return { ...this.metadata(), snapshotId, text: 'Alpha research finding. Beta verified detail.', elements: [{ ref: 'e1', role: 'textbox', name: 'Query' }], screenshotDataUrl: png };
  }
  async click(ref, snapshotId) {
    if (this.failNextClick) { this.failNextClick = false; throw new Error('Protocol did not return an outcome'); }
    if (!this.snapshots.has(snapshotId)) throw Object.assign(new Error('Stale page'), { code: 'STALE_SNAPSHOT' });
    this.revision += 1; this.snapshots.clear();
    return this.metadata();
  }
  async fill(ref, value, snapshotId) { this.value = value; return this.click(ref, snapshotId); }
  async invalidateSnapshot() { this.snapshots.clear(); }
  async close() { this.closed = true; }
}

async function setup(t, runtimeFactory = () => new FakeRuntime()) {
  const dataDir = await mkdtemp(path.join(root, '.core-test-'));
  const workbench = await createWorkbench({ dataDir, runtimeFactory });
  t.after(async () => {
    await workbench.dispose();
    assert.ok(dataDir.startsWith(path.join(root, '.core-test-')));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { workbench, dataDir };
}

async function create(workbench, scope = human) {
  return (await workbench.execute('create', { title: 'Research task', goal: 'Compare the recorded sources' }, scope)).task;
}

test('task reads, mutation and evidence stay bound to their workspace and session', async t => {
  const { workbench } = await setup(t);
  const task = await create(workbench);
  assert.equal((await workbench.execute('list', {}, human)).tasks.length, 1);
  assert.equal((await workbench.execute('list', {}, outsider)).tasks.length, 0);
  for (const action of ['get', 'update', 'delete', 'navigate', 'addEvidence', 'report']) {
    await assert.rejects(workbench.execute(action, { taskId: task.id, title: 'Intrusion', url: 'https://example.org/' }, outsider), { code: 'TASK_NOT_FOUND' });
  }
  await assert.rejects(workbench.execute('resume', { taskId: task.id }, agent), { code: 'HUMAN_ACTION_REQUIRED' });
  assert.equal((await workbench.execute('get', { taskId: task.id }, human)).task.title, 'Research task');
});

test('source notes derive attribution from the page, reject invented quotes and escape source markup', async t => {
  const { workbench, dataDir } = await setup(t);
  const task = await create(workbench);
  await workbench.execute('navigate', { taskId: task.id, url: 'https://example.org/research', controlEpoch: task.controlEpoch }, human);
  await assert.rejects(workbench.execute('addEvidence', { taskId: task.id, quote: 'Invented source claim' }, human), { code: 'INVALID_QUOTE' });
  const saved = (await workbench.execute('addEvidence', { taskId: task.id, quote: 'Alpha research finding.', note: '![external](https://tracker.invalid/pixel)', title: 'Fake title', url: 'https://fake.invalid/' }, human)).task;
  const evidence = saved.evidence[0];
  assert.equal(evidence.title, 'Observed source');
  assert.equal(evidence.url, 'https://example.org/research');
  assert.equal(evidence.quote, 'Alpha research finding.');
  assert.ok((await readFile(path.join(dataDir, evidence.screenshotPath))).length > 0);
  const exported = await workbench.execute('report', { taskId: task.id }, human);
  assert.match(exported.markdown, /https:\/\/example.org\/research/);
  assert.ok(exported.markdown.includes('\\!\\[external\\]'));
  assert.ok(!exported.markdown.includes('![external]'));
  assert.match(exported.markdown, /未生成未经核实/);
});

test('handoff revokes queued agent input while a different task remains executable', { timeout: 10000 }, async t => {
  const gate = deferred();
  const started = deferred();
  const blockedRuntime = new FakeRuntime({ gate, started });
  const independentRuntime = new FakeRuntime();
  let created = 0;
  const { workbench } = await setup(t, () => created++ === 0 ? blockedRuntime : independentRuntime);
  const firstTask = await create(workbench, agent);
  const otherTask = await create(workbench, agent);
  const navigating = workbench.execute('navigate', { taskId: firstTask.id, url: 'https://example.org/first', controlEpoch: firstTask.controlEpoch }, agent);
  await started.promise;
  const queued = workbench.execute('navigate', { taskId: firstTask.id, url: 'https://example.org/second', controlEpoch: firstTask.controlEpoch }, agent);
  const rejected = assert.rejects(queued, { code: 'CONTROL_LOST' });
  const handoff = workbench.execute('handoff', { taskId: firstTask.id }, human);
  const independent = await workbench.execute('navigate', { taskId: otherTask.id, url: 'https://example.org/independent', controlEpoch: otherTask.controlEpoch }, agent);
  assert.equal(independent.task.page.url, 'https://example.org/independent');
  gate.resolve();
  await navigating;
  const handed = await handoff;
  await rejected;
  assert.equal(handed.task.controller, 'human');
  assert.equal(blockedRuntime.navigationCount, 1);
});

test('a stop requested during navigation reaches a stopped state after in-flight work drains', async t => {
  const gate = deferred();
  const started = deferred();
  const runtime = new FakeRuntime({ gate, started });
  const { workbench } = await setup(t, () => runtime);
  const task = await create(workbench, agent);
  const navigating = workbench.execute('navigate', { taskId: task.id, url: 'https://example.org/', controlEpoch: task.controlEpoch }, agent);
  await started.promise;
  const stopping = workbench.execute('stop', { taskId: task.id }, human);
  gate.resolve();
  await navigating;
  const stopped = (await stopping).task;
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.page.live, false);
  assert.equal(runtime.closed, true);
  await assert.rejects(workbench.execute('observe', { taskId: task.id }, human), { code: 'TASK_STOPPED' });
});

test('resuming requires a new agent observation and fill preserves exact user input', async t => {
  const runtime = new FakeRuntime();
  const { workbench } = await setup(t, () => runtime);
  const task = await create(workbench);
  await workbench.execute('navigate', { taskId: task.id, url: 'https://example.org/', controlEpoch: task.controlEpoch }, human);
  const old = await workbench.execute('observe', { taskId: task.id }, human);
  const resumed = (await workbench.execute('resume', { taskId: task.id }, human)).task;
  const input = { taskId: task.id, controlEpoch: resumed.controlEpoch, snapshotId: old.observation.snapshotId, ref: 'e1', value: '  exact text  ' };
  await assert.rejects(workbench.execute('fill', input, agent), { code: 'FRESH_OBSERVATION_REQUIRED' });
  await workbench.execute('observe', { taskId: task.id }, human);
  await assert.rejects(workbench.execute('fill', input, agent), { code: 'FRESH_OBSERVATION_REQUIRED' });
  const fresh = await workbench.execute('observe', { taskId: task.id }, agent);
  await workbench.execute('fill', { ...input, snapshotId: fresh.observation.snapshotId }, agent);
  assert.equal(runtime.value, '  exact text  ');
  const clearing = await workbench.execute('observe', { taskId: task.id }, agent);
  await workbench.execute('fill', { ...input, snapshotId: clearing.observation.snapshotId, value: '' }, agent);
  assert.equal(runtime.value, '');
});

test('restart restores evidence but cannot pretend to restore a live browser; scope teardown leaves others running', async t => {
  const { workbench, dataDir } = await setup(t);
  const first = await create(workbench);
  const other = await create(workbench, outsider);
  await workbench.execute('navigate', { taskId: first.id, url: 'https://example.org/', controlEpoch: first.controlEpoch }, human);
  await workbench.execute('addEvidence', { taskId: first.id, quote: 'Beta verified detail.' }, human);
  await workbench.execute('navigate', { taskId: other.id, url: 'https://example.org/other', controlEpoch: other.controlEpoch }, outsider);
  await workbench.disposeScope(human);
  assert.equal((await workbench.execute('get', { taskId: first.id }, human)).task.status, 'stopped');
  assert.equal((await workbench.execute('get', { taskId: other.id }, outsider)).task.status, 'running');
  await workbench.dispose();
  const reopened = await createWorkbench({ dataDir, runtimeFactory: () => new FakeRuntime() });
  try {
    const restored = (await reopened.execute('get', { taskId: first.id }, human)).task;
    assert.equal(restored.status, 'stopped');
    assert.equal(restored.page.live, false);
    assert.equal(restored.evidence[0].quote, 'Beta verified detail.');
    await assert.rejects(reopened.execute('resume', { taskId: first.id }, human), { code: 'TASK_STOPPED' });
  } finally { await reopened.dispose(); }
});

test('a second writer is rejected and an unreadable store is preserved', async t => {
  const { workbench, dataDir } = await setup(t);
  await create(workbench);
  await assert.rejects(createWorkbench({ dataDir }), { code: 'STORE_BUSY' });
  await workbench.dispose();
  const broken = '{"do not overwrite this incomplete store"';
  await writeFile(path.join(dataDir, 'tasks.json'), broken, 'utf8');
  await assert.rejects(createWorkbench({ dataDir }), { code: 'STORE_UNREADABLE' });
  assert.equal(await readFile(path.join(dataDir, 'tasks.json'), 'utf8'), broken);
});

test('an uncertain input error requires observation before any retry', async t => {
  const runtime = new FakeRuntime();
  const { workbench } = await setup(t, () => runtime);
  const task = await create(workbench);
  await workbench.execute('navigate', { taskId: task.id, url: 'https://example.org/', controlEpoch: task.controlEpoch }, human);
  const observed = await workbench.execute('observe', { taskId: task.id }, human);
  const input = { taskId: task.id, controlEpoch: task.controlEpoch, snapshotId: observed.observation.snapshotId, ref: 'e1' };
  runtime.failNextClick = true;
  await assert.rejects(workbench.execute('click', input, human), { code: 'BROWSER_OPERATION_FAILED' });
  await assert.rejects(workbench.execute('click', input, human), { code: 'FRESH_OBSERVATION_REQUIRED' });
  const fresh = await workbench.execute('observe', { taskId: task.id }, human);
  await workbench.execute('click', { ...input, snapshotId: fresh.observation.snapshotId }, human);
});
