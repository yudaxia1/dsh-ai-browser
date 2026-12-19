import test from 'node:test'
import assert from 'node:assert/strict'
import { composer, createMonitor } from '../src/client/session.mjs'

function withDocument(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const doc = Object.assign(new EventTarget(), { hidden: false })
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else delete globalThis.document
  })
  return doc
}

const task = {
  id: 'db5d0882-23be-4fb1-b185-6e114b16c289', status: 'running', controller: 'agent',
  controlEpoch: 1, page: { live: true }, title: '网页中的任意文字',
}

test('draft uses the active DSH composer, preserves existing text and never submits automatically', async () => {
  const calls = []
  const owner = {
    sessionId: 'first', ctx: {}, session: { prompt: (...args) => { calls.push(args); return { ok: true } } },
  }
  const ctx = {
    sessions: { binding: () => owner },
    conversation: { input: {
      requestDraftInitialization(current, payload) {
        assert.equal(current, owner)
        assert.equal(payload.whenDraftExists, 'keep')
        assert.match(payload.prompt, /航迹/)
        return 'kept'
      },
      for(current) {
        assert.equal(current, owner.ctx)
        return { focus() {} }
      },
    } },
  }
  const input = composer(ctx, 'first')
  assert.match(input.draft(), /保留/)
  assert.equal(calls.length, 0)
  await assert.rejects(input.continueTask({ ...task, controller: 'human' }))
  await assert.rejects(composer(ctx, 'second').continueTask(task))
  await input.continueTask(task)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][1], 'queue')
  assert.ok(calls[0][0][0].text.includes(task.id))
  assert.ok(!calls[0][0][0].text.includes(task.title))
})

test('the current sidebar opens once per new task or explicit AI handoff, even after collapse', async t => {
  const doc = withDocument(t)
  let revision = 0, tasks = [task]
  const opened = []
  const monitor = createMonitor(async () => ({ tasks, revision: ++revision }), item => opened.push(item.controlEpoch))
  t.after(monitor.watch(() => {}))
  await monitor.refresh()
  assert.deepEqual(opened, [])
  const second = { ...task, id: 'another' }
  tasks = [second, task]
  await monitor.refresh()
  await monitor.refresh()
  assert.deepEqual(opened, [1])
  tasks = [{ ...second, controlEpoch: 2, controller: 'human' }]
  await monitor.refresh()
  assert.deepEqual(opened, [1])
  tasks = [{ ...second, controlEpoch: 4, controller: 'human', reason: '请确认' }]
  await monitor.refresh()
  await monitor.refresh()
  assert.deepEqual(opened, [1, 4])
  tasks = [{ ...tasks[0], controlEpoch: 6, completed: true }]
  await monitor.refresh()
  doc.hidden = true
  tasks = [{ ...second, id: 'hidden' }]
  await monitor.refresh()
  doc.hidden = false
  await monitor.refresh()
  assert.deepEqual(opened, [1, 4])
})

test('a control transfer waits for a fresh list after an older poll settles', async t => {
  withDocument(t)
  const stale = Promise.withResolvers()
  let reads = 0
  const monitor = createMonitor(async revision => {
    if (++reads === 1) return stale.promise
    assert.equal(revision, 'old')
    return { tasks: [{ ...task, controller: 'human', controlEpoch: 2 }], revision: 'new' }
  }, () => {})
  const off = monitor.subscribe(() => {})
  const fresh = monitor.refresh()
  stale.resolve({ tasks: [task], revision: 'old' })
  await fresh
  off()
  assert.equal(reads, 2)
  assert.equal(monitor.get().tasks[0].controlEpoch, 2)
})

test('closing the pane suspends polling and a hidden document does not resume it', async t => {
  const doc = withDocument(t)
  let reads = 0
  const monitor = createMonitor(async () => ({ tasks: [], revision: ++reads }), () => {}, 20)
  const off = monitor.subscribe(() => {})
  await t.waitFor(() => assert.ok(monitor.get().loaded), { interval: 5 })
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  const count = reads
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.equal(reads, count)
  off()
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(reads, count)
})
