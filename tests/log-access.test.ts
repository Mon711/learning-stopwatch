import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { resolveLogAccess, resolveWorkspaceAccess, withLogWriteAccess } from '../lib/log-access';
import { handleSessionRead, handleSessionWrite } from '../lib/session-api';
import { handleAreaWrite } from '../lib/areas-api';
import { handleCourseWrite } from '../lib/courses-api';
import { handleTotalsRead } from '../lib/totals-api';
import { handleLearningMcp } from '../lib/learning-mcp';

const grant = { ownerId: 'learner-a', viewerEmail: 'mentor@example.test', ownerName: 'Test learner' };
const learner = { userId: 'learner-a', email: 'learner@example.test' };
const mentor = { userId: 'mentor-b', email: 'mentor@example.test' };

test('only a writable verified identity can address its own Work records', () => {
  const personal = undefined;
  const work = 'work';
  const access = resolveLogAccess(learner, grant);
  assert.equal(resolveWorkspaceAccess(access, personal), access);
  assert.deepEqual(resolveWorkspaceAccess(access, work), {...access,ownerId:'work:learner-a'});
  assert.equal((resolveWorkspaceAccess(resolveLogAccess(mentor, grant), work) as Response).status, 403);
  assert.equal((resolveWorkspaceAccess(null, work) as Response).status, 401);
  assert.equal((resolveWorkspaceAccess(access, 'unknown') as Response).status, 400);
  const shared = resolveLogAccess(mentor, {...grant,workViewerEmail:' MENTOR@EXAMPLE.TEST '});
  const sharedWork = resolveWorkspaceAccess(shared, work);
  assert.deepEqual(sharedWork, {ownerId:'work:learner-a',readOnly:true,ownerName:'Test learner',sharedWork:true});
  assert.equal(resolveLogAccess(mentor, {workViewerEmail:mentor.email})?.ownerId, 'mentor-b');
  assert.equal(resolveLogAccess({...learner,userId:'work:learner-a'}, grant), null);
  assert.equal(resolveLogAccess(mentor, {...grant,ownerId:'work:learner-a'}), null);
});

test('only the verified invited email resolves to the learner; other identities keep their own logs', () => {
  assert.deepEqual(resolveLogAccess(mentor, grant), { ownerId: 'learner-a', readOnly: true, ownerName: 'Test learner' });
  assert.equal(resolveLogAccess({ ...mentor, email: ' MENTOR@EXAMPLE.TEST ' }, grant)?.readOnly, true);
  assert.deepEqual(resolveLogAccess(learner, grant), { ownerId: 'learner-a', readOnly: false, ownerName: null });
  assert.equal(resolveLogAccess({ userId: 'stranger', email: 'mentor@example.test.evil' }, grant)?.ownerId, 'stranger');
  assert.equal(resolveLogAccess({ ...mentor, email: 'stranger@example.test' }, grant)?.ownerId, 'mentor-b');
  assert.equal(resolveLogAccess(null, grant), null);
  assert.equal(resolveLogAccess({ userId: '', email: mentor.email }, grant), null);
  assert.equal(resolveLogAccess(mentor, { viewerEmail: grant.viewerEmail }), null);
  const multiple = { ...grant, viewerEmail: 'mentor@example.test, SECOND@example.test, ' };
  assert.equal(resolveLogAccess(mentor, multiple)?.readOnly, true);
  assert.deepEqual(resolveLogAccess({ userId: 'second', email: 'second@example.test' }, multiple), { ownerId: grant.ownerId, readOnly: true, ownerName: grant.ownerName });
  assert.equal(resolveLogAccess({ userId: 'stranger', email: 'second@example.test.evil' }, multiple)?.ownerId, 'stranger');
  assert.equal(resolveLogAccess({ userId: 'second', email: 'second@example.test' }, { viewerEmail: multiple.viewerEmail }), null);
  // Removing the grant removes access to the learner's records.
  assert.equal(resolveLogAccess(mentor, {})?.ownerId, mentor.userId);
});

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync('drizzle').filter(f => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync('drizzle/' + file, 'utf8'));
  sqlite.exec("INSERT INTO sessions (id,owner,activity,state,started_at,stopped_at,day,elapsed_ms,version,what) VALUES ('learner-session','learner-a','Exercism JavaScript','stopped',1000,61000,'2026-10-15',60000,0,'Learner note'), ('mentor-session','mentor-b','Exercism JavaScript','stopped',1000,121000,'2026-10-15',120000,0,'Mentor private note'), ('stranger-session','stranger','Exercism JavaScript','stopped',1000,181000,'2026-10-15',180000,0,'Stranger private note')");
  let queries = 0;
  const db = { prepare(sql: string) {
    queries++;
    return { bind(...args: (string | number | null)[]) { return {
      async all() { return { results: sqlite.prepare(sql).all(...args) }; },
      async first() { return sqlite.prepare(sql).get(...args) ?? null; },
      async run() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; },
    }; } };
  } } as unknown as D1Database;
  return { sqlite, db, queries: () => queries };
}

test('browser history, totals and MCP share the same learner records without leaking other users', async () => {
  const f = fixture();
  try {
    const access = resolveLogAccess(mentor, grant)!;
    const history = await handleSessionRead(access.ownerId, () => f.db);
    const snapshot = await history.json() as { sessions: { id: string }[] };
    assert.deepEqual(snapshot.sessions.map(s => s.id), ['learner-session']);
    const totals = await (await handleTotalsRead(access.ownerId, () => f.db)).json() as { elapsedMs: number; sessionCount: number };
    assert.equal(totals.elapsedMs, 60000);
    assert.equal(totals.sessionCount, 1);
    const response = await handleLearningMcp(new Request('https://test.local/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_learning_sessions', arguments: { date: '2026-10-15' } } }) }), { access: async () => access, database: () => f.db });
    const rpc = await response.json() as { result: { structuredContent: { data_owner: string; access: string; sessions: { id: string }[]; total_completed_minutes: number } } };
    assert.equal(rpc.result.structuredContent.data_owner, 'Test learner');
    assert.equal(rpc.result.structuredContent.access, 'read_only');
    assert.deepEqual(rpc.result.structuredContent.sessions.map(s => s.id), ['learner-session']);
    assert.equal(rpc.result.structuredContent.total_completed_minutes, 1);
    assert.equal(JSON.stringify(rpc).includes('private note'), false);
    const activityResponse=await handleLearningMcp(new Request('https://test.local/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'get_learning_activities',arguments:{}}})}),{access:async()=>access,database:()=>f.db});
    const activityRpc=await activityResponse.json() as {result:{structuredContent:{data_owner:string;access:string;activities:{total_completed_minutes:number}[]}}};
    assert.equal(activityRpc.result.structuredContent.data_owner,'Test learner');assert.equal(activityRpc.result.structuredContent.access,'read_only');assert.equal(activityRpc.result.structuredContent.activities.reduce((n,a)=>n+a.total_completed_minutes,0),1);
    const own = await (await handleSessionRead(resolveLogAccess(learner, grant)!.ownerId, () => f.db)).json() as { sessions: { id: string }[] };
    assert.deepEqual(own.sessions.map(s => s.id), ['learner-session']);
    const revoked = await (await handleSessionRead(resolveLogAccess(mentor, {})!.ownerId, () => f.db)).json() as { sessions: { id: string }[] };
    assert.deepEqual(revoked.sessions.map(s => s.id), ['mentor-session']);
  } finally { f.sqlite.close(); }
});

test('every session and activity mutation is rejected for the mentor before any database access', async () => {
  const f = fixture();
  try {
    const before = f.sqlite.prepare('SELECT * FROM sessions').all();
    const access = resolveLogAccess(mentor, {...grant,workViewerEmail:mentor.email});
    const work = resolveWorkspaceAccess(access, 'work');
    assert.ok(work && !(work instanceof Response));
    for (const workspace of [access,work]) {
    for (const action of ['start', 'pause', 'resume', 'stop', 'manual', 'edit', 'edit_activity', 'delete']) {
      const r = await withLogWriteAccess(workspace, owner => handleSessionWrite(new Request('https://test.local/api/sessions', { method: 'POST', body: JSON.stringify({ action, id: 'learner-session' }) }), owner, () => f.db));
      assert.equal(r.status, 403, action);
    }
    for (const method of ['POST', 'PATCH']) {
      const r = await withLogWriteAccess(workspace, owner => handleCourseWrite(new Request('https://test.local/api/courses', { method, body: '{}' }), owner, () => f.db));
      assert.equal(r.status, 403, method);
    }
    for (const action of ['create','rename','delete']) {
      const r = await withLogWriteAccess(workspace, owner => handleAreaWrite(new Request('https://test.local/api/areas', {method:'POST',body:JSON.stringify({action})}), owner, () => f.db));
      assert.equal(r.status, 403, action);
    }
    }
    assert.equal((await withLogWriteAccess(null, async () => { throw new Error('Must not run'); })).status, 401);
    assert.equal(f.queries(), 0);
    assert.deepEqual(f.sqlite.prepare('SELECT * FROM sessions').all(), before);
    let ownerPassed: string | null = null;
    const own = await withLogWriteAccess(resolveLogAccess(learner, grant), async owner => { ownerPassed = owner; return Response.json({ ok: true }); });
    assert.equal(own.status, 200);
    assert.equal(ownerPassed, 'learner-a');
  } finally { f.sqlite.close(); }
});
