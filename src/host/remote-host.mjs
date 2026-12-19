import { ENDPOINT } from './remote-client.mjs'

export const hostInject = ['connection']
const ACTIONS = new Set([
  'list', 'diagnostics', 'vision', 'controlPage', 'resume', 'stop', 'report', 'removeEvidence',
  'takeover', 'frame', 'interact', 'releaseView',
])
const MAX_BYTES = 128 * 1024
const messages = new Map([
  ['SESSION_REQUIRED', '请从 DSH 会话中打开侧栏。'],
  ['SESSION_NOT_FOUND', '当前会话已结束。'],
  ['SCOPE_MISMATCH', '当前会话与工作区不一致。'],
  ['TASK_NOT_FOUND', '当前会话中找不到这个任务。'],
  ['TASK_STOPPED', '这个任务已停止。'],
  ['EVIDENCE_NOT_FOUND', '找不到这条来源记录。'],
  ['CONTROL_LOST', '控制权已变化，请先刷新任务状态。'],
  ['RUNTIME_DISCONNECTED', '浏览器已断开连接。'],
  ['BROWSER_NOT_FOUND', '请安装 Chrome 或 Edge，或设置 browserPath。'],
  ['PAGE_UNAVAILABLE', '当前页面已关闭或暂时不可用。'],
  ['VIEW_UNAVAILABLE', '当前页暂时无法显示，请恢复正常缩放后重试。'],
  ['TAB_UNAVAILABLE', '该标签页不再可用。'],
  ['URL_BLOCKED', '该页面地址不在允许范围内。'],
  ['STALE_FRAME', '画面已变化，请确认页面后再操作。'],
  ['ACTION_OUTCOME_UNKNOWN', '操作结果未确认，请先检查页面。'],
  ['INVALID_INPUT', '请求参数无效。'],
  ['INVALID_ACTION', '侧栏不支持这个操作。'],
  ['ACTION_FAILED', '操作未完成，请检查连接与任务状态。'],
])
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function failure(code) {
  // Never propagate raw errors, browser responses, filesystem paths or stack traces.
  if (!messages.has(code)) code = 'ACTION_FAILED'
  return { ok: false, error: { code, message: messages.get(code), details: {} } }
}

async function dispatch(execute, request, payload) {
  if (!isObject(payload) || !isObject(payload.input)) return failure('INVALID_INPUT')
  const { sessionId, action, input } = payload
  if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 256) return failure('SESSION_REQUIRED')
  if (!ACTIONS.has(action)) return failure('INVALID_ACTION')
  if (['takeover', 'resume', 'controlPage', 'vision'].includes(action) && !Number.isSafeInteger(input.controlEpoch)) return failure('CONTROL_LOST')
  try {
    request.signal.throwIfAborted()
    return { ok: true, value: await execute(sessionId, action, input) }
  } catch (error) {
    return failure(error?.code)
  }
}

async function handle(request, execute) {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return new Response(null, { status: 415 })
  }
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return new Response(null, { status: 413 })
  let message
  try {
    if (!request.body) return new Response(null, { status: 400 })
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let received = 0, text = ''
    // DSH closes unread streaming requests after the response is delivered.
    for await (const chunk of request.body.values({ preventCancel: true })) {
      received += chunk.byteLength
      if (received > MAX_BYTES) return new Response(null, { status: 413 })
      text += decoder.decode(chunk, { stream: true })
    }
    message = JSON.parse(text + decoder.decode())
  } catch {
    return new Response(null, { status: 400 })
  }
  if (message?.type !== 'client-request' || message.method !== ENDPOINT ||
      typeof message.rpcId !== 'string' || !message.rpcId || message.rpcId.length > 128) {
    return new Response(null, { status: 400 })
  }
  const result = await dispatch(execute, request, message.payload)
  return Response.json({ type: 'server-response', rpcId: message.rpcId, result }, {
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })
}

/**
 * DSH Connection authenticates the carrier and rejects non-owner Peers (403)
 * before dispatching any exact Fetch route. This is not a public WebServer
 * route. Keep the shared /api interceptor owned by the DSH Gateway.
 */
export function registerRemote(ctx, execute) {
  return ctx.effect(() => ctx.connection.fetch.register({
    path: `/api/${ENDPOINT}`, methods: ['POST'], requestBody: 'streaming',
    fetch: request => handle(request, execute),
  }), 'browser-studio.owner-api')
}
