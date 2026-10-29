import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { request } from 'node:http';
import { startServer } from '../src/dev/server.mjs';
import { resolveHumanScope, scopeForSession } from '../src/host/scope.mjs';

function rawStatus(url, headers) {
  return new Promise((resolve, reject) => {
    const req = request(url, { headers }, res => { res.resume(); res.once('end', () => resolve(res.statusCode)); });
    req.once('error', reject);
    req.end();
  });
}

test('local HTTP workbench enforces origin, CSRF, scope, bounded input, and core error status', { timeout: 15000 }, async t => {
  const temporary = await mkdtemp(path.join(tmpdir(), 'dsh-studio-http-'));
  const publicDir = path.join(temporary, 'public');
  await mkdir(publicDir);
  await writeFile(path.join(publicDir, 'index.html'), '<!doctype html><html><head><title>Transport fixture</title></head><body></body></html>');
  const app = await startServer({ port: 0, dataDir: path.join(temporary, 'data'), publicDir });
  t.after(async () => {
    await app.close();
    const resolved = path.resolve(temporary);
    assert.ok(resolved.startsWith(path.resolve(tmpdir()) + path.sep));
    assert.ok(path.basename(resolved).startsWith('dsh-studio-http-'));
    await rm(resolved, { recursive: true, force: true });
  });
  const htmlResponse = await fetch(`${app.origin}/browser-studio/`);
  assert.equal(htmlResponse.status, 200);
  assert.equal(htmlResponse.headers.get('cache-control'), 'no-store');
  assert.match(htmlResponse.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  const html = await htmlResponse.text();
  const bootstrap = html.match(/<script type="application\/json" id="studio-config">([\s\S]*?)<\/script>/);
  assert.ok(bootstrap, 'The same-origin client receives a structured bootstrap.');
  const config = JSON.parse(bootstrap[1]);
  assert.equal(config.scope.actor, 'human');
  assert.ok(config.csrfToken.length >= 32);

  const post = (body, headers = {}) => fetch(`${app.origin}/api/browser-studio`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-studio-csrf': config.csrfToken, ...headers }, body: JSON.stringify(body),
  });
  assert.equal((await post({ action: 'list' }, { 'x-studio-csrf': 'invalid' })).status, 403);
  assert.equal((await post({ action: 'list' }, { origin: 'https://untrusted.example' })).status, 403);
  assert.equal(await rawStatus(`${app.origin}/health`, { host: 'untrusted.example' }), 403);
  assert.equal((await fetch(`${app.origin}/api/browser-studio`)).status, 405);
  assert.equal((await post({ action: 'not-an-action' })).status, 400);
  assert.equal((await post({ action: 'create', input: { title: 'x'.repeat(140000) } })).status, 413);

  const created = await post({ action: 'create', sessionId: 'forged-session', workspaceId: 'forged-workspace', actor: 'agent', input: { title: 'HTTP真实任务', goal: '验证传输层与核心边界。' } });
  assert.equal(created.status, 200);
  const { task } = await created.json();
  assert.equal(task.controller, 'human', 'Standalone caller cannot impersonate the model.');
  assert.equal((await post({ action: 'get', input: { taskId: 'unknown-task' } })).status, 404);
  const invalidNavigation = await post({ action: 'navigate', input: { taskId: task.id, url: 'file:///C:/Windows/win.ini', controlEpoch: task.controlEpoch } });
  assert.equal(invalidNavigation.status, 400);
  assert.equal((await invalidNavigation.json()).error.code, 'INVALID_URL');
  await post({ action: 'stop', input: { taskId: task.id } });
  const stoppedObservation = await post({ action: 'observe', input: { taskId: task.id } });
  assert.equal(stoppedObservation.status, 409);
  assert.equal((await stoppedObservation.json()).error.code, 'TASK_STOPPED');
});

test('DSH human scope requires a real active session and derives workspace from that session', () => {
  const session = { id: 'real-session', header: { cwd: 'D:/fixture-workspace' } };
  const sessions = new Map([[session.id, session]]);
  assert.deepEqual(scopeForSession(session), { sessionId: 'real-session', workspaceId: 'D:/fixture-workspace', actor: 'agent' });
  assert.deepEqual(resolveHumanScope(sessions, { sessionId: 'real-session', workspaceId: 'D:/fixture-workspace', actor: 'agent' }), { sessionId: 'real-session', workspaceId: 'D:/fixture-workspace', actor: 'human' });
  assert.throws(() => resolveHumanScope(sessions, { sessionId: 'missing-session' }), error => error.code === 'SESSION_NOT_FOUND');
  assert.throws(() => resolveHumanScope(sessions, { sessionId: 'real-session', workspaceId: 'D:/another-workspace' }), error => error.code === 'SCOPE_MISMATCH');
});
