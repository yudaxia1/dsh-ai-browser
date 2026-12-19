import test from 'node:test'
import assert from 'node:assert/strict'
import { createRemote, clientInject, ENDPOINT } from '../src/host/remote-client.mjs'
import { registerRemote, hostInject } from '../src/host/remote-host.mjs'

function harness(execute) {
  let route
  const release = registerRemote({
    effect: fn => fn(),
    connection: { fetch: { register: value => { route = value; return () => { route = undefined } } } },
  }, execute)
  const request = (body, headers = {}) => route.fetch(new Request('https://dsh.test' + route.path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body, duplex: 'half',
  }))
  const invoke = createRemote({ connection: { rpc: {
    async call(channel, method, payload) {
      assert.equal(channel + '/' + method, route.path)
      const reply = await request(JSON.stringify({ type: 'client-request', rpcId: 'id', method, payload }))
      assert.equal(reply.status, 200)
      assert.equal(reply.headers.get('cache-control'), 'no-store')
      const envelope = await reply.json()
      assert.equal(envelope.type, 'server-response')
      assert.equal(envelope.rpcId, 'id')
      return envelope.result
    },
  } } })
  return { invoke, request, release, route: () => route }
}

test('owner bridge uses one exact DSH Connection path, scoped actions and disposal', async () => {
  const { route, invoke, release } = harness(async (sessionId, action, input) => ({ sessionId, action, input }))
  assert.deepEqual(hostInject, ['connection'])
  assert.deepEqual(clientInject, ['connection'])
  assert.equal(route().path, '/api/browser-studio/execute')
  assert.deepEqual(route().methods, ['POST'])
  assert.equal(route().requestBody, 'streaming')
  for (const action of ['list', 'diagnostics', 'frame', 'interact', 'releaseView', 'takeover', 'controlPage', 'vision', 'resume', 'stop', 'report', 'removeEvidence']) {
    const input = { taskId: '真实任务', controlEpoch: 1 }
    assert.deepEqual(await invoke('s1', action, input), { sessionId: 's1', action, input })
  }
  await release()
  assert.equal(route(), undefined)
})

test('owner bridge rejects other actions, invalid sessions, malformed or oversize packets', async () => {
  let calls = 0
  const { invoke, request } = harness(async () => { calls++ })
  for (const action of ['navigate', 'create', 'click', 'fill', 'delete', 'constructor', '']) {
    await assert.rejects(invoke('s', action), { code: 'INVALID_ACTION' })
  }
  for (const session of [null, '', ' ', 'a'.repeat(257)]) {
    await assert.rejects(invoke(session, 'list'), { code: 'SESSION_REQUIRED' })
  }
  await assert.rejects(invoke('s', 'list', []), { code: 'INVALID_INPUT' })
  assert.equal((await request('{}', { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await request('{}', { 'content-length': '131073' })).status, 413)
  assert.equal((await request('中'.repeat(44000))).status, 413)
  assert.equal((await request('invalid')).status, 400)
  const envelope = { type: 'client-request', rpcId: 'id', method: 'other', payload: { sessionId: 's', action: 'list', input: {} } }
  assert.equal((await request(JSON.stringify(envelope))).status, 400)
  assert.equal(calls, 0)
})

test('streaming route counts bytes across chunks and decodes split Unicode', async () => {
  const { request } = harness(async (_session, _action, input) => input)
  const stream = (...chunks) => new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  const bytes = Buffer.from(JSON.stringify({
    type: 'client-request', method: ENDPOINT, rpcId: 'a',
    payload: { sessionId: 's', action: 'frame', input: { taskId: '你好' } },
  }))
  const at = bytes.indexOf('你') + 1
  const reply = await request(stream(bytes.subarray(0, at), bytes.subarray(at)))
  assert.deepEqual((await reply.json()).result.value, { taskId: '你好' })
  assert.equal((await request(stream(bytes, Buffer.alloc(128 * 1024)))).status, 413)
})

test('owner bridge preserves known failures without exposing raw errors', async () => {
  const { invoke } = harness(async (_session, _action, { code }) => {
    throw Object.assign(new Error('private host data'), { code })
  })
  for (const code of ['TASK_STOPPED', 'STALE_FRAME', 'URL_BLOCKED', 'secret-value']) {
    await assert.rejects(invoke('s', 'resume', { code, controlEpoch: 1 }), error => {
      assert.equal(error.code, code === 'secret-value' ? 'ACTION_FAILED' : code)
      assert.doesNotMatch(error.message, /private host data|secret-value/)
      return true
    })
  }
})

// Run with DSH_CONNECTION_CHECK=dsh-cli, dsh-03 or dsh-04 after installing the full
// matching CLI in .verification/. No network, user profile or browser required.
const check = process.env.DSH_CONNECTION_CHECK
if (check) {
  assert.ok(['dsh-cli', 'dsh-03', 'dsh-04'].includes(check))
  test('official DSH Connection authenticates exact routes by Peer and correlates results', async t => {
    const base = new URL(`../.verification/${check}/node_modules/@deepseek-ai/`, import.meta.url)
    const { Context } = await import(new URL('cordis/lib/index.js', base))
    const { HostConnectionService } = await import(new URL('dsh-client-connection/lib/index.js', base))
    const { installConnection } = await import(new URL('dsh-client-connection/lib/client.node.js', base))
    const host = new Context(), client = new Context()
    t.after(async () => { await client.fiber.dispose(); await host.fiber.dispose() })
    const service = new HostConnectionService(host, [], {})
    const handler = service.createSharedFetchHandler('/api')
    let peer = service.browserPeer, status
    installConnection(client, { transport: {
      async fetch(url, init) {
        const response = await handler.fetch(new Request(new URL(url, 'https://dsh.test/'), init), peer)
        status = response.status
        return response
      },
    } })
    let calls = 0
    const release = registerRemote(host, async (sessionId, action) => { calls++; return { sessionId, action } })
    const invoke = createRemote(client)
    assert.equal(handler.requestBodyMode({ method: 'POST', url: new URL('/api/' + ENDPOINT, 'https://dsh.test') }), 'streaming')
    assert.deepEqual(await invoke('s', 'list'), { sessionId: 's', action: 'list' })
    peer = service.createPeer({ principal: { kind: 'guest' } })
    await assert.rejects(invoke('s', 'frame', { principal: { kind: 'owner' } }), { code: 'CONNECTION_FAILED' })
    assert.equal(status, 403)
    peer = service.browserPeer
    await release()
    await assert.rejects(invoke('s', 'list'), { code: 'CONNECTION_FAILED' })
    assert.equal(status, 404)
    assert.equal(calls, 1)
  })
}
