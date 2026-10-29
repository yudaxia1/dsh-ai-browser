/** Derive a workbench binding from the genuine DSH session, never a model argument. */
export function scopeForSession(session, actor = 'agent') {
  if (!session || typeof session.id !== 'string' || session.id.length === 0) {
    throw Object.assign(new Error('A live DSH session is required'), { statusCode: 403, code: 'SESSION_REQUIRED' })
  }
  const cwd = session.header?.cwd
  return { sessionId: session.id, workspaceId: typeof cwd === 'string' && cwd.length > 0 ? cwd : `session:${session.id}`, actor }
}

/** Resolve and validate the human client's advertised session/workspace binding. */
export function resolveHumanScope(sessions, body) {
  if (typeof body.sessionId !== 'string' || body.sessionId.length === 0 || body.sessionId.length > 256) {
    throw Object.assign(new Error('Open Browser Studio from a DSH conversation'), { statusCode: 400, code: 'SESSION_REQUIRED' })
  }
  const session = sessions.get(body.sessionId)
  if (!session) throw Object.assign(new Error('This DSH conversation is not active'), { statusCode: 404, code: 'SESSION_NOT_FOUND' })
  const scope = scopeForSession(session, 'human')
  if (body.workspaceId !== undefined && body.workspaceId !== scope.workspaceId) {
    throw Object.assign(new Error('Workspace does not match this DSH conversation'), { statusCode: 403, code: 'SCOPE_MISMATCH' })
  }
  return scope
}
