import test from 'node:test'
import assert from 'node:assert/strict'
import { imagePoint, wheelEvent, remoteKey, liveSession } from '../src/client/live-input.mjs'

test('clicks use the displayed image bounds including zoom and local scroll offsets', () => {
  const image = {
    getBoundingClientRect: () => ({ left: -90, top: 30, width: 800, height: 400 }),
    clientHeight: 400,
  }
  const point = { clientX: 110, clientY: 330 }
  assert.deepEqual(imagePoint(image, point), { x: .25, y: .75 })
  assert.equal(imagePoint(image, { ...point, clientX: 710 }), undefined)
  assert.equal(imagePoint(image, { ...point, clientY: 29 }), undefined)
  assert.deepEqual(wheelEvent(image, { ...point, deltaX: -1, deltaY: 3, deltaMode: 1 }),
    { type: 'wheel', x: .25, y: .75, deltaX: -16, deltaY: 48 })
  assert.equal(wheelEvent(image, { ...point, deltaY: -6, deltaX: 0, deltaMode: 2 }).deltaY, -2000)
})

test('keyboard chords are portable and limited to the supported remote keys', () => {
  assert.equal(remoteKey({ key: 'a', metaKey: true }), 'ControlOrMeta+A')
  assert.equal(remoteKey({ key: 'z', ctrlKey: true }), 'ControlOrMeta+Z')
  assert.equal(remoteKey({ key: 'Enter' }), 'Enter')
  assert.equal(remoteKey({ key: 'Tab', shiftKey: true }), 'Shift+Tab')
  for (const key of ['a', '中', 'F6', 'F12', 'Process']) assert.equal(remoteKey({ key }), undefined)
  for (const key of ['v', 'Enter', 'w']) assert.equal(remoteKey({ key, metaKey: true }), undefined)
})

function fakeView(t, options = {}) {
  const calls = [], displayed = [], errors = [], changes = []
  const session = liveSession({
    editable: true, taskId: 'task', controlEpoch: 4,
    async call(action, args) {
      const pending = Promise.withResolvers()
      calls.push({ action, args, ...pending })
      if (action === 'releaseView') return true
      return pending.promise
    },
    draw(frame) { displayed.push(frame.seq) },
    fail(error, sending) { errors.push([error.code, sending]) },
    onNavigate(dropped) { changes.push(dropped) },
    ...options,
  })
  t.after(session.close)
  async function request(n, action) {
    await t.waitFor(() => assert.ok(calls.length > n), { interval: 5, timeout: 1500 })
    const current = calls[n]
    assert.equal(current.action, action)
    assert.equal(current.args.taskId, 'task')
    assert.equal(current.args.controlEpoch, 4)
    return current
  }
  return { ...session, calls, displayed, errors, changes, request }
}
const frame = (seq, documentKey = 'doc') => ({ image: 'jpeg', mode: 'stream', seq, documentKey })
const click = { type: 'click', x: .3, y: .5 }

test('each input consumes its frame, then waits for a new frame, preserving order and merging bursts', async t => {
  const view = fakeView(t)
  const opening = await view.request(0, 'frame')
  view.enqueue(click)
  opening.resolve(frame(1))
  await t.waitFor(() => assert.ok(view.displayed.length), { interval: 5 })
  view.enqueue(click)
  const first = await view.request(1, 'interact')
  assert.equal(first.args.seq, 1)
  assert.deepEqual(first.args.event, click)
  view.enqueue({ type: 'text', text: '输入' })
  view.enqueue({ type: 'text', text: '测试' })
  view.enqueue({ type: 'wheel', x: .3, y: .4, deltaX: 0, deltaY: 80 })
  view.enqueue({ type: 'wheel', x: .3, y: .4, deltaX: 0, deltaY: 32 })
  assert.equal(view.calls.length, 2)
  first.resolve({ ok: true })
  const fresh = await view.request(2, 'frame')
  assert.equal(Object.hasOwn(fresh.args, 'after'), false)
  fresh.resolve(frame(2))
  const text = await view.request(3, 'interact')
  assert.equal(text.args.seq, 2)
  assert.deepEqual(text.args.event, { type: 'text', text: '输入测试' })
  text.resolve({ ok: true })
  const latest = await view.request(4, 'frame')
  latest.resolve(frame(3))
  const wheel = await view.request(5, 'interact')
  assert.equal(wheel.args.seq, 3)
  assert.equal(wheel.args.event.deltaY, 112)
  wheel.resolve({ ok: true })
  view.close()
  assert.deepEqual(view.errors, [])
})

test('document changes drop pending input even within the same website', async t => {
  const view = fakeView(t)
  const opening = await view.request(0, 'frame')
  opening.resolve(frame(1))
  await t.waitFor(() => assert.ok(view.displayed.length), { interval: 5 })
  view.enqueue(click)
  view.enqueue({ type: 'key', key: 'Enter' })
  const first = await view.request(1, 'interact')
  first.resolve({ ok: true })
  const changed = await view.request(2, 'frame')
  changed.resolve(frame(2, 'different'))
  const idle = await view.request(3, 'frame')
  assert.equal(idle.args.after, 2)
  assert.deepEqual(view.changes, [true])
})

test('an unconfirmed input never retries and drops the rest of the queue', async t => {
  const view = fakeView(t)
  const opening = await view.request(0, 'frame')
  opening.resolve(frame(1))
  await t.waitFor(() => assert.ok(view.displayed.length), { interval: 5 })
  view.enqueue(click)
  view.enqueue({ type: 'key', key: 'Enter' })
  const first = await view.request(1, 'interact')
  first.reject({ code: 'CONTROL_LOST' })
  await view.request(2, 'releaseView')
  view.enqueue(click)
  view.close()
  assert.deepEqual(view.errors, [['CONTROL_LOST', true]])
  assert.equal(view.calls.length, 3)
})

test('a stale frame refreshes only the picture and never resends queued input', async t => {
  let stale = 0
  const view = fakeView(t, { onStale() { stale++ } })
  const opening = await view.request(0, 'frame')
  opening.resolve(frame(1))
  await t.waitFor(() => assert.ok(view.displayed.length), { interval: 5 })
  assert.equal(view.enqueue(click), true)
  view.enqueue({ type: 'text', text: '测试' })
  const first = await view.request(1, 'interact')
  first.reject({ code: 'STALE_FRAME' })
  const retry = await view.request(2, 'frame')
  assert.equal(stale, 1)
  assert.equal(Object.hasOwn(retry.args, 'after'), false)
  assert.equal(view.enqueue(click), false)
  retry.resolve(frame(2))
  const idle = await view.request(3, 'frame')
  assert.equal(idle.args.after, 2)
  assert.deepEqual(view.errors, [])
})

test('a click while scrolling cannot be dispatched against a different frame', async t => {
  const view = fakeView(t)
  const opening = await view.request(0, 'frame')
  opening.resolve(frame(1))
  await t.waitFor(() => assert.ok(view.displayed.length), { interval: 5 })
  view.enqueue({ type: 'wheel', x: .3, y: .5, deltaX: 0, deltaY: 80 })
  assert.equal(view.enqueue(click), false)
  const scroll = await view.request(1, 'interact')
  assert.equal(view.enqueue(click), false)
  scroll.resolve({ ok: true })
  const refresh = await view.request(2, 'frame')
  assert.equal(view.enqueue(click), false)
  refresh.resolve(frame(2))
  await t.waitFor(() => assert.equal(view.displayed.length, 2), { interval: 5 })
  assert.equal(view.enqueue(click), true)
  const next = await view.request(3, 'interact')
  assert.equal(next.args.seq, 2)
})

test('a read-only viewer sends no input and ignores late frames after closing', async t => {
  const view = fakeView(t, { editable: false })
  const opening = await view.request(0, 'frame')
  opening.resolve(frame(1))
  await t.waitFor(() => assert.ok(view.displayed.length), { interval: 5 })
  view.enqueue(click)
  const idle = await view.request(1, 'frame')
  assert.equal(idle.args.after, 1)
  view.close()
  idle.resolve(frame(2))
  await view.request(2, 'releaseView')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(view.displayed, [1])
  assert.deepEqual(view.errors, [])
})
