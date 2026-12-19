import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveHumanScope, scopeForSession } from '../src/host/scope.mjs';

test('DSH human scope requires a real active session and derives workspace from that session', () => {
  const session = { id: 'real-session', header: { cwd: 'D:/fixture-workspace' } };
  const sessions = new Map([[session.id, session]]);
  assert.deepEqual(scopeForSession(session), { sessionId: 'real-session', workspaceId: 'D:/fixture-workspace', actor: 'agent' });
  assert.deepEqual(resolveHumanScope(sessions, { sessionId: 'real-session', workspaceId: 'D:/fixture-workspace', actor: 'agent' }), { sessionId: 'real-session', workspaceId: 'D:/fixture-workspace', actor: 'human' });
  assert.throws(() => resolveHumanScope(sessions, { sessionId: 'missing-session' }), error => error.code === 'SESSION_NOT_FOUND');
  assert.throws(() => resolveHumanScope(sessions, { sessionId: 'real-session', workspaceId: 'D:/another-workspace' }), error => error.code === 'SCOPE_MISMATCH');
});
