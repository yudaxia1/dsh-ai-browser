import { mkdir, readFile, writeFile, rename, rm, open } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { BrowserRuntimePool, validateBrowserUrl } from './browser-runtime.mjs';
import { WorkbenchError, requireText } from './errors.mjs';

const ACTIONS = new Set(['list', 'create', 'get', 'update', 'delete', 'navigate', 'observe', 'click', 'fill', 'handoff', 'resume', 'stop', 'addEvidence', 'removeEvidence', 'report', 'diagnostics']);
const HUMAN_ONLY = new Set(['handoff', 'resume', 'stop', 'delete']);
const WRITE_ACTIONS = new Set(['navigate', 'click', 'fill']);
const SCHEMA_VERSION = 1;

function copy(value) { return structuredClone(value); }
function now() { return new Date().toISOString(); }
function isObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function scopeKey(scope) { return JSON.stringify([scope.workspaceId, scope.sessionId]); }
function normalizedText(value) { return value.replace(/\s+/gu, ' ').trim(); }
function line(value) { return value.replace(/[\r\n]+/gu, ' ').trim(); }

/** Open the independent task store. No browser starts until navigate is called. */
export async function createWorkbench(options) {
  const workbench = new Workbench(options);
  try { await workbench.initialize(); }
  catch (error) { await workbench.releaseLock(); throw error; }
  return workbench;
}

/** Persist tasks/evidence while owning browser contexts only for live tasks. */
export class Workbench {
  constructor({ dataDir, browserOptions = {}, runtimeFactory } = {}) {
    if (typeof dataDir !== 'string' || !dataDir.trim()) throw new WorkbenchError('INVALID_CONFIG', 'dataDir is required.');
    this.dataDir = path.resolve(dataDir);
    this.browserOptions = browserOptions;
    this.storePath = path.join(this.dataDir, 'tasks.json');
    this.lockPath = path.join(this.dataDir, '.workbench.lock');
    this.lockToken = randomUUID();
    this.ownsLock = false;
    this.tasks = new Map();
    this.runtimes = new Map();
    this.queues = new Map();
    this.needsObservation = new Set();
    this.persisting = Promise.resolve();
    this.pool = new BrowserRuntimePool(browserOptions);
    // Tests can inject a deterministic browser without mocking persistence or ownership.
    this.runtimeFactory = runtimeFactory ?? (() => this.pool.create());
    this.closed = false;
    this.disposePromise = null;
  }

  async initialize() {
    await mkdir(this.dataDir, { recursive: true });
    await this.acquireLock();
    let persisted;
    try { persisted = JSON.parse(await readFile(this.storePath, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return;
      throw new WorkbenchError('STORE_UNREADABLE', 'The task store cannot be read. Preserve tasks.json and inspect it before retrying.', 500);
    }
    if (persisted?.schemaVersion !== SCHEMA_VERSION || !Array.isArray(persisted.tasks)) throw new WorkbenchError('STORE_VERSION_UNSUPPORTED', 'This task store uses an unsupported format.', 500);
    for (const stored of persisted.tasks) {
      validateStoredTask(stored);
      const task = copy(stored);
      if (task.page || task.status === 'running') {
        task.status = 'stopped';
        task.controller = 'human';
        task.controlEpoch += 1;
        if (task.page) task.page.live = false;
        task.lastError = 'The previous browser session ended. Saved evidence is available; create a new task to continue browsing.';
        task.updatedAt = now();
        this.addEvent(task, 'recovered', 'Saved notes restored. A live browser page was not restored.');
      }
      this.tasks.set(task.id, task);
    }
    await this.persist();
  }

  async acquireLock() {
    try {
      await writeFile(this.lockPath, JSON.stringify({ pid: process.pid, token: this.lockToken }), { flag: 'wx', mode: 0o600 });
      this.ownsLock = true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // Only one process may reclaim a dead owner. Without this guard, two stale
      // readers could remove a fresh lock acquired by the other process.
      const reclaimPath = `${this.lockPath}.reclaim`;
      let reclaim;
      try { reclaim = await open(reclaimPath, 'wx', 0o600); }
      catch (reclaimError) {
        if (reclaimError.code === 'EEXIST') throw new WorkbenchError('STORE_BUSY', 'Storage lock recovery is in progress or was interrupted. Inspect .workbench.lock.reclaim before retrying.', 409);
        throw reclaimError;
      }
      try {
        let owner;
        try { owner = JSON.parse(await readFile(this.lockPath, 'utf8')); }
        catch (readError) { if (readError.code !== 'ENOENT') throw new WorkbenchError('STORE_BUSY', 'The storage lock cannot be verified. Inspect .workbench.lock before starting another writer.', 409); }
        if (owner) {
          if (!Number.isSafeInteger(owner.pid) || owner.pid < 1) throw new WorkbenchError('STORE_BUSY', 'The storage lock is invalid. Inspect it before starting another writer.', 409);
          let alive = true;
          try { process.kill(owner.pid, 0); }
          catch (probeError) { if (probeError.code === 'ESRCH') alive = false; }
          if (alive) throw new WorkbenchError('STORE_BUSY', 'Another workbench is using this data directory. Use a separate data directory.', 409);
          await rm(this.lockPath);
        }
      } finally { await reclaim.close(); await rm(reclaimPath, { force: true }); }
      return this.acquireLock();
    }
  }

  async releaseLock() {
    if (!this.ownsLock) return;
    let owner;
    try { owner = JSON.parse(await readFile(this.lockPath, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    if (owner.token === this.lockToken) await rm(this.lockPath, { force: true });
    this.ownsLock = false;
  }

  validateScope(scope) {
    if (!isObject(scope) || !['human', 'agent'].includes(scope.actor)) throw new WorkbenchError('INVALID_SCOPE', 'A trusted human or agent scope is required.', 403);
    requireText(scope.workspaceId, 'workspaceId', 2000);
    requireText(scope.sessionId, 'sessionId', 2000);
    return scopeKey(scope);
  }

  taskFor(input, scope) {
    const task = this.tasks.get(input.taskId);
    if (!task || task.scope !== scopeKey(scope)) throw new WorkbenchError('TASK_NOT_FOUND', 'This task is unavailable in the current workspace/session.', 404);
    return task;
  }

  addEvent(task, type, message) {
    task.timeline.push({ id: randomUUID(), type, message, at: now() });
    if (task.timeline.length > 250) task.timeline.splice(0, task.timeline.length - 250);
    task.updatedAt = now();
  }

  publicTask(task) {
    const { scope, ...visible } = task;
    return copy(visible);
  }

  persist() {
    const operation = this.persisting.catch(() => {}).then(async () => {
      const temporary = path.join(this.dataDir, `.tasks-${randomUUID()}.tmp`);
      const body = JSON.stringify({ schemaVersion: SCHEMA_VERSION, tasks: [...this.tasks.values()] }, null, 2) + '\n';
      await writeFile(temporary, body, { encoding: 'utf8', mode: 0o600 });
      try { await rename(temporary, this.storePath); }
      catch (error) { await rm(temporary, { force: true }); throw error; }
    });
    this.persisting = operation;
    return operation;
  }

  enqueue(task, work) {
    const previous = this.queues.get(task.id) ?? Promise.resolve();
    const queued = previous.catch(() => {}).then(work);
    this.queues.set(task.id, queued);
    void queued.finally(() => { if (this.queues.get(task.id) === queued) this.queues.delete(task.id); }).catch(() => {});
    return queued;
  }

  assertControl(task, input, scope) {
    if (task.status === 'stopped') throw new WorkbenchError('TASK_STOPPED', 'This task has stopped. Create a new task to browse again.', 409);
    if (task.controller !== scope.actor || !Number.isInteger(input.controlEpoch) || input.controlEpoch !== task.controlEpoch) throw new WorkbenchError('CONTROL_LOST', 'Control changed. Refresh task state before acting.', 409);
  }

  async runtimeFor(task) {
    if (task.status === 'stopped') throw new WorkbenchError('TASK_STOPPED', 'This task has stopped. Create a new task to browse again.', 409);
    const runtime = this.runtimes.get(task.id);
    if (!runtime) throw new WorkbenchError('PAGE_NOT_OPEN', 'Open a page in this task first.', 409);
    return runtime;
  }

  /** Dispatch a validated operation. The caller supplies authenticated scope. */
  async execute(action, input = {}, scope) {
    if (this.closed) throw new WorkbenchError('WORKBENCH_CLOSED', 'The workbench has stopped.', 503);
    this.validateScope(scope);
    if (!ACTIONS.has(action) || !isObject(input)) throw new WorkbenchError('INVALID_ACTION', 'Unknown action or malformed input.');
    if (HUMAN_ONLY.has(action) && scope.actor !== 'human') throw new WorkbenchError('HUMAN_ACTION_REQUIRED', 'This control action must come from the human workbench UI.', 403);
    if (action === 'list') return { tasks: [...this.tasks.values()].filter(task => task.scope === scopeKey(scope)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(task => this.publicTask(task)) };
    if (action === 'diagnostics') return { ...(await this.pool.diagnostics()), activeTasks: this.runtimes.size, savedTasks: [...this.tasks.values()].filter(task => task.scope === scopeKey(scope)).length, storageFormat: SCHEMA_VERSION };
    if (action === 'create') {
      const task = {
        id: randomUUID(), scope: scopeKey(scope), title: requireText(input.title, 'title', 200), goal: requireText(input.goal, 'goal', 5000, { optional: true }),
        status: 'ready', controller: scope.actor, controlEpoch: 1, createdAt: now(), updatedAt: now(), page: null, evidence: [], timeline: [], lastError: null,
      };
      this.addEvent(task, 'created', `Task created with ${scope.actor} control.`);
      this.tasks.set(task.id, task);
      await this.persist();
      return { task: this.publicTask(task) };
    }
    requireText(input.taskId, 'taskId', 100);
    const task = this.taskFor(input, scope);
    if (action === 'get') return { task: this.publicTask(task) };

    if (['handoff', 'resume', 'stop', 'delete'].includes(action)) {
      if (action === 'resume' && task.status === 'stopped') throw new WorkbenchError('TASK_STOPPED', 'A stopped task cannot regain control. Create a new task.', 409);
      // Revoke queued input before waiting for any operation already in progress.
      task.controlEpoch += 1;
      task.controller = action === 'resume' ? 'agent' : 'human';
      if (action === 'stop' || action === 'delete') task.status = 'stopped';
      this.needsObservation.add(task.id);
      this.addEvent(task, action, action === 'handoff' ? 'Human control requested; old queued inputs revoked.' : action === 'resume' ? 'Agent control granted; a fresh observation is required.' : 'Task input stopped.');
      await this.persist();
      return this.enqueue(task, async () => {
        this.taskFor(input, scope);
        const runtime = this.runtimes.get(task.id);
        if (action === 'stop' || action === 'delete') {
          if (runtime) await runtime.close();
          this.runtimes.delete(task.id);
          this.needsObservation.delete(task.id);
          task.status = 'stopped';
          if (task.page) task.page.live = false;
        } else if (runtime) await runtime.invalidateSnapshot();
        if (action === 'delete') {
          this.tasks.delete(task.id);
          await rm(path.join(this.dataDir, 'evidence', task.id), { recursive: true, force: true });
          await rm(path.join(this.dataDir, 'reports', `${task.id}.md`), { force: true });
        }
        await this.persist();
        return { task: this.publicTask(task), ...(action === 'delete' ? { deleted: true } : {}) };
      });
    }

    return this.enqueue(task, async () => {
      // A queued operation must not survive a delete or a changed controller.
      this.taskFor(input, scope);
      if (WRITE_ACTIONS.has(action)) this.assertControl(task, input, scope);
      if (action === 'update') {
        if (input.title !== undefined) task.title = requireText(input.title, 'title', 200);
        if (input.goal !== undefined) task.goal = requireText(input.goal, 'goal', 5000, { optional: true });
        this.addEvent(task, 'updated', 'Task details updated.');
      } else if (action === 'navigate') {
        const url = validateBrowserUrl(requireText(input.url, 'url', 8000), this.browserOptions);
        let runtime = this.runtimes.get(task.id);
        if (!runtime) {
          runtime = await this.runtimeFactory();
          this.runtimes.set(task.id, runtime);
        }
        // Launch can take time, so a handoff during launch must be checked again.
        this.assertControl(task, input, scope);
        try {
          task.page = await runtime.navigate(url);
          task.status = 'running';
          task.lastError = null;
          this.needsObservation.add(task.id);
          this.addEvent(task, 'navigated', `Opened ${task.page.url}`);
        } catch (error) {
          task.status = 'failed'; task.lastError = safeErrorMessage(error);
          this.addEvent(task, 'error', task.lastError);
          await this.persist();
          throw wrapRuntimeError(error);
        }
      } else if (action === 'observe') {
        const runtime = await this.runtimeFor(task);
        let observation;
        try { observation = await runtime.observe(); }
        catch (error) {
          const wrapped = wrapRuntimeError(error);
          task.lastError = wrapped.message;
          if (wrapped.code === 'RUNTIME_DISCONNECTED') {
            task.status = 'failed';
            if (task.page) task.page.live = false;
          }
          this.needsObservation.add(task.id);
          this.addEvent(task, 'error', wrapped.message);
          await this.persist();
          throw wrapped;
        }
        task.page = pageFromObservation(observation, task.page);
        // Agent writes after resume require an observation made by that agent.
        if (scope.actor === task.controller) this.needsObservation.delete(task.id);
        task.lastError = null;
        await this.persist();
        return { task: this.publicTask(task), observation };
      } else if (action === 'click' || action === 'fill') {
        if (this.needsObservation.has(task.id)) throw new WorkbenchError('FRESH_OBSERVATION_REQUIRED', 'Observe this page with the current controller before acting.', 409);
        const runtime = await this.runtimeFor(task);
        const ref = requireText(input.ref, 'ref', 100);
        const snapshotId = requireText(input.snapshotId, 'snapshotId', 100);
        if (action === 'fill' && (typeof input.value !== 'string' || input.value.length > 20000)) throw new WorkbenchError('INVALID_INPUT', 'value must be a string of at most 20000 characters.');
        const value = action === 'fill' ? input.value : undefined;
        try { task.page = action === 'click' ? await runtime.click(ref, snapshotId) : await runtime.fill(ref, value, snapshotId); }
        catch (error) {
          const wrapped = wrapRuntimeError(error);
          this.needsObservation.add(task.id);
          task.lastError = wrapped.message;
          this.addEvent(task, 'error', wrapped.message);
          await this.persist();
          throw wrapped;
        }
        this.needsObservation.add(task.id);
        this.addEvent(task, action, action === 'click' ? `Clicked reference ${ref}. Observe again to verify the outcome.` : `Filled reference ${ref}.`);
      } else if (action === 'addEvidence') {
        const runtime = await this.runtimeFor(task);
        const observation = await runtime.observe();
        const observedText = normalizedText(observation.text);
        const provided = requireText(input.quote, 'quote', 12000, { optional: true });
        const quote = provided ? normalizedText(provided) : observedText.slice(0, 1200);
        if (!quote || !observedText.includes(quote)) throw new WorkbenchError('INVALID_QUOTE', 'The quote must appear in the current observed page text. Observe the page again and select a passage.');
        const note = requireText(input.note, 'note', 5000, { optional: true });
        const evidence = { id: randomUUID(), title: observation.title, url: observation.url, quote, note, capturedAt: now() };
        if (observation.screenshotDataUrl?.startsWith('data:image/png;base64,')) {
          const directory = path.join(this.dataDir, 'evidence', task.id);
          await mkdir(directory, { recursive: true });
          evidence.screenshotPath = `evidence/${task.id}/${evidence.id}.png`;
          await writeFile(path.join(this.dataDir, evidence.screenshotPath), Buffer.from(observation.screenshotDataUrl.slice('data:image/png;base64,'.length), 'base64'));
        }
        task.page = pageFromObservation(observation, task.page);
        task.evidence.push(evidence);
        this.addEvent(task, 'evidence', `Saved a source passage from ${evidence.url}`);
      } else if (action === 'removeEvidence') {
        const evidenceId = requireText(input.evidenceId, 'evidenceId', 100);
        const index = task.evidence.findIndex(item => item.id === evidenceId);
        if (index < 0) throw new WorkbenchError('EVIDENCE_NOT_FOUND', 'This evidence item no longer exists.', 404);
        const [evidence] = task.evidence.splice(index, 1);
        if (evidence.screenshotPath === `evidence/${task.id}/${evidence.id}.png`) await rm(path.join(this.dataDir, evidence.screenshotPath), { force: true });
        this.addEvent(task, 'evidence-removed', 'A saved source passage was removed.');
      } else if (action === 'report') {
        const markdown = buildSourceReport(task);
        const directory = path.join(this.dataDir, 'reports');
        await mkdir(directory, { recursive: true });
        await writeFile(path.join(directory, `${task.id}.md`), markdown, 'utf8');
        this.addEvent(task, 'report', 'Source notes exported as Markdown.');
        await this.persist();
        return { task: this.publicTask(task), markdown, filename: `${safeFilename(task.title)}-sources.md` };
      }
      await this.persist();
      return { task: this.publicTask(task) };
    });
  }

  /** Trusted host lifecycle hook; never expose it as a model/client operation. */
  async disposeScope(scope) {
    if (this.closed) return;
    this.validateScope(scope);
    const owned = [...this.tasks.values()].filter(task => task.scope === scopeKey(scope));
    await Promise.all(owned.map(task => this.execute('stop', { taskId: task.id }, { ...scope, actor: 'human' })));
  }

  /** Stop admitting work, drain in-flight task operations, then release owned contexts. */
  async dispose() {
    if (this.disposePromise) return this.disposePromise;
    this.closed = true;
    this.disposePromise = (async () => {
      for (const task of this.tasks.values()) task.controlEpoch += 1;
      await Promise.allSettled([...this.queues.values()]);
      await Promise.allSettled([...this.runtimes.values()].map(runtime => runtime.close()));
      this.runtimes.clear();
      for (const task of this.tasks.values()) {
        if (task.page || task.status === 'running') {
          task.status = 'stopped';
          if (task.page) task.page.live = false;
          this.addEvent(task, 'stopped', 'Workbench shutdown ended the live browser session.');
        }
      }
      try {
        await this.pool.dispose();
        await this.persist();
      } finally { await this.releaseLock(); }
    })();
    return this.disposePromise;
  }
}

function pageFromObservation(observation, previous) {
  return { id: observation.id ?? previous?.id ?? randomUUID(), url: observation.url, title: observation.title, revision: observation.revision, observedAt: observation.observedAt ?? now(), live: true };
}

function validateStoredTask(task) {
  if (!isObject(task) || !/^[a-f\d-]{36}$/i.test(task.id) || typeof task.scope !== 'string' || typeof task.title !== 'string' || typeof task.goal !== 'string' || !['ready', 'running', 'stopped', 'failed'].includes(task.status) || !['human', 'agent'].includes(task.controller) || !Number.isSafeInteger(task.controlEpoch) || !Array.isArray(task.evidence) || !Array.isArray(task.timeline) || typeof task.createdAt !== 'string' || typeof task.updatedAt !== 'string') throw new WorkbenchError('STORE_UNREADABLE', 'The task store contains an invalid task. No data was overwritten.', 500);
  for (const evidence of task.evidence) {
    if (!isObject(evidence) || !/^[a-f\d-]{36}$/i.test(evidence.id) || typeof evidence.quote !== 'string' || typeof evidence.url !== 'string') throw new WorkbenchError('STORE_UNREADABLE', 'The task store contains invalid evidence. No data was overwritten.', 500);
  }
}

function safeErrorMessage(error) {
  return error instanceof WorkbenchError ? error.message : 'The browser operation failed. Inspect diagnostics and observe the page before retrying any action.';
}

function wrapRuntimeError(error) {
  if (error instanceof WorkbenchError) return error;
  const disconnected = /closed|disconnected|crash/i.test(String(error?.message));
  return new WorkbenchError(disconnected ? 'RUNTIME_DISCONNECTED' : 'BROWSER_OPERATION_FAILED', safeErrorMessage(error), 409);
}

function safeFilename(title) { return title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 80).trim() || 'task'; }
function markdownText(value) { return value.replace(/[\\`*_{}\[\]()#+.!<>|]/g, '\\$&'); }

function buildSourceReport(task) {
  const chunks = [`# ${markdownText(line(task.title))}`, '', '> 航迹 · 来源笔记。以下为已采集网页摘录与用户备注，未生成未经核实的 AI 结论。', '', `导出时间：${now()}`, `任务目标：${markdownText(line(task.goal)) || '未填写'}`, `任务编号：${task.id}`, '', `已保存来源摘录：${task.evidence.length}`, ''];
  task.evidence.forEach((evidence, index) => {
    chunks.push(`## ${index + 1}. ${markdownText(line(evidence.title)) || 'Untitled source'}`, '', `来源：<${evidence.url.replace(/[<>\r\n]/g, '')}>`, `采集时间：${evidence.capturedAt}`, '', ...evidence.quote.split(/\r?\n/).map(text => `> ${markdownText(text)}`), '');
    if (evidence.note) chunks.push('用户备注：', '', ...evidence.note.split(/\r?\n/).map(text => `> ${markdownText(text)}`), '');
    if (evidence.screenshotPath) chunks.push(`本地截图：${evidence.screenshotPath}`, '');
  });
  return chunks.join('\n').trimEnd() + '\n';
}
