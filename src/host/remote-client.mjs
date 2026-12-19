/** The DSH Connection carrier owns transport selection, authentication and RPC IDs. */
export const clientInject = ['connection']
export const ENDPOINT = 'browser-studio/execute'

export function createRemote(ctx) {
  return async (sessionId, action, input = {}) => {
    let result
    try {
      result = await ctx.connection.rpc.call('/api', ENDPOINT, { sessionId, action, input })
    } catch {
      // The host may already have applied the action. Do not retry on carrier errors.
      throw Object.assign(new Error('DSH 连接不可用，请重新打开侧栏并检查任务状态。'), { code: 'CONNECTION_FAILED' })
    }
    if (!result.ok) {
      throw Object.assign(new Error(result.error.message), { code: result.error.code })
    }
    return result.value
  }
}
