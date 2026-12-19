import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { d1 } from './database';
import { at, days, monday, Plan, shift, type Block, type Command } from '../lib/schedule';
import { report, type Saved } from '../lib/schedule-report';
import { readSchedule, changeSchedule } from '../lib/schedule-store';
import { handleLearningMcp } from '../lib/learning-mcp';
import { activities } from '../lib/stopwatch';
import { handleSessionWrite } from '../lib/session-api';
const day = '2026-12-31',
  now = at(day, '18:00'),
  next = shift(day, 1),
  owner = 'tester';
const block: Block = { category: 'personal', start: '10:00', end: '11:00', title: 'Practice' };
const create: Command = { op: 'create', day, block };
const uuid = () => crypto.randomUUID();
function setup(legacy = false) {
  const sqlite = new DatabaseSync(':memory:');
  for (const f of readdirSync('drizzle')
    .filter((f) => f.endsWith('.sql') && (!legacy || f < '0007'))
    .sort())
    sqlite.exec(readFileSync('drizzle/' + f, 'utf8'));
  const db = d1(sqlite);
  const write = (revision: number, ...commands: Command[]) =>
    changeSchedule(db, owner, { revision, mutation: uuid(), commands }, false, now);
  return { sqlite, db, write };
}
function session(a: string, b: string, extra: Partial<Saved> = {}): Saved {
  return {
    started_at: at(day, a),
    stopped_at: at(day, b),
    category: 'personal',
    intervals: null,
    elapsed_ms: at(day, b) - at(day, a),
    ...extra,
  };
}
function plan(...commands: Command[]) {
  const p = new Plan();
  const c = p.change(commands, [], now, uuid());
  return { p, id: c[0].rule!.id };
}
test('0007 preserves all prior tables and exact synthetic session fields', () => {
  const { sqlite } = setup(true);
  sqlite.exec(
    "INSERT INTO sessions(id,owner,activity,state,started_at,day,elapsed_ms,what) VALUES('1','a','Test','stopped',1,'2020-01-01',12345,'notes'); INSERT INTO learning_areas(owner,id,name,name_key,created_at) VALUES('a','x','X','x',0); INSERT INTO courses(owner,id,name,name_key,created_at) VALUES('a','y','Y','y',0); INSERT INTO learning_goals(owner,id,name,start_day,end_day,target_ms,scope,created_at,updated_at) VALUES('a','z','Z','2020-01-01','2020-01-02',777,'{}',0,0)",
  );
  const before = ['sessions', 'courses', 'learning_areas', 'learning_goals'].map(
    (t) => [t, sqlite.prepare('SELECT * FROM ' + t).all()] as const,
  );
  sqlite.exec(readFileSync('drizzle/0007_scheduler.sql', 'utf8'));
  for (const [t, rows] of before)
    assert.deepEqual(sqlite.prepare('SELECT ' + Object.keys(rows[0]).join(',') + ' FROM ' + t).all(), rows);
  assert.equal(sqlite.prepare('SELECT intervals FROM sessions').get()!.intervals, null);
  assert.equal(sqlite.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok');
  sqlite.close();
});
test('India overnight, leap month, Monday weeks and indefinite overlap across year boundary', () => {
  assert.equal(next, '2027-01-01');
  assert.equal(monday(next), '2026-12-28');
  assert.equal(days('2028-02-28', '2028-03-01').length, 3);
  const { p } = plan({ ...create, weekdays: [4], block: { ...block, start: '23:00', end: '01:00' } });
  const result = report(p, next, next, now, []);
  assert.equal(result.agenda[0].planned, 7200000);
  assert.equal(result.summary.blocks, 0);
  assert.throws(
    () =>
      p.change(
        [{ ...create, day: '2035-02-02', weekdays: [5], block: { ...block, start: '00:30' } }],
        [],
        now,
        uuid(),
      ),
    /Conflict/,
  );
});
test('selected weekdays, single exception, future split and end preserve past', () => {
  const { p, id } = plan({ ...create, weekdays: [4, 5] });
  p.change(
    [
      { op: 'skip', id, day: next },
      { op: 'future', id, day: '2027-01-07', weekdays: [5], block: { ...block, start: '09:00' } },
    ],
    [],
    now,
    uuid(),
  );
  const list = report(p, day, '2027-01-10', now, []).agenda;
  assert.deepEqual(
    list.map((r) => [r.day, r.block.start, r.status]),
    [
      [day, '10:00', 'Missed'],
      [next, '10:00', 'Skipped'],
      ['2027-01-08', '09:00', 'Upcoming'],
    ],
  );
  assert.throws(() => p.change([{ op: 'end', id, day }], [], now, uuid()), /future/);
  p.change([{ op: 'end', id: list[2].id, day: '2027-01-08' }], [], now, uuid());
  assert.equal(report(p, day, '2027-01-10', now, []).agenda.length, 2);
});
test('40 min of 60, duplicate spans, outside hours and unknown pauses', () => {
  const { p } = plan(create);
  const s = session('10:15', '10:55');
  const {
    agenda: [r],
    summary,
  } = report(p, day, day, now, [s, s, session('11:00', '11:17')]);
  assert.equal(r.delay, 900000);
  assert.equal(r.actual, 2400000);
  assert.equal(r.adherence, 2 / 3);
  assert.equal(r.attended, true);
  assert.equal(r.status, 'Partial');
  assert.equal(summary.attendance, 1);
  assert.equal(summary.outside, 1020000);
  const uncertain = report(p, day, day, now, [session('09:45', '10:55', { elapsed_ms: 20000 })]);
  assert.equal(uncertain.agenda[0].status, 'Indeterminate');
  assert.equal(uncertain.summary.adherence, null);
  assert.equal(uncertain.summary.attendance, null);
  assert.equal(uncertain.summary.outside, null);
});
test('spanning sessions, pauses, scope and category never credit the same millisecond twice', () => {
  const { p } = plan(
    create,
    { ...create, block: { ...block, start: '11:00', end: '12:00' } },
    { ...create, block: { ...block, start: '12:00', end: '13:00', category: 'general' } },
  );
  const s = session('10:00', '12:00', {
    elapsed_ms: 5400000,
    intervals: JSON.stringify([
      [at(day, '10:00'), at(day, '10:30')],
      [at(day, '11:00'), at(day, '12:00')],
    ]),
  });
  const r = report(p, day, day, now, [s, session('10:00', '11:00', { category: 'work' })]);
  assert.equal(r.summary.actual, 5400000);
  assert.equal(r.summary.completed, 1);
  assert.equal(r.summary.partial, 1);
  assert.equal(r.summary.blocks, 2);
  assert.equal(r.agenda[2].actual, null);
});
test('check-in adds no time, excuses remove denominator, moved block retains missed original', () => {
  const { p, id } = plan(create);
  p.change([{ op: 'edit', day, id, moveTo: next, block }], [], now, uuid());
  const r = report(p, day, day, now, []);
  assert.equal(r.summary.rescheduled, 1);
  assert.equal(r.summary.original.missed, 1);
  assert.equal(r.summary.adherence, null);
  p.change(
    [
      { op: 'restore', day, id },
      { op: 'checkin', day, id },
    ],
    [],
    now,
    uuid(),
  );
  const { summary } = report(p, day, day, now, []);
  assert.equal(summary.attended, 1);
  assert.equal(summary.actual, 0);
  assert.equal(summary.partial, 1);
  p.change([{ op: 'excuse', day, id }], [], now, uuid());
  assert.equal(report(p, day, day, now, []).summary.excused, 1);
  assert.equal(report(p, day, day, now, []).summary.adherence, null);
});
test('template preview, application weekdays, copy, archive and independent snapshots', async () => {
  const { db, write } = setup();
  const t = (await write(0, { op: 'template', name: 'Office', blocks: [block] })).changes[0].template!;
  const req = {
    revision: 1,
    mutation: uuid(),
    commands: [{ op: 'apply', id: t.id, day, until: '2027-01-03', weekdays: [4, 5] }],
  };
  assert.equal((await changeSchedule(db, owner, req, true)).changes.length, 2);
  assert.equal((await readSchedule(db, owner, {}, now)).revision, 1);
  await changeSchedule(db, owner, req, false);
  await write(
    2,
    { op: 'template', id: t.id, name: 'Updated', blocks: [{ ...block, title: 'Other' }] },
    { op: 'duplicate', id: t.id, name: 'Copy' },
    { op: 'archive', id: t.id },
  );
  const result = await readSchedule(db, owner, { start_date: day, end_date: '2027-01-03', limit: 1 }, now);
  assert.ok('summary' in result);
  assert.equal(result.items[0].block.title, 'Practice');
  assert.equal(result.next_offset, 1);
  await assert.rejects(write(3, { op: 'apply', day, id: t.id }), /unavailable/);
});
test('bulk conflicts are atomic, retries idempotent, concurrent revisions reject stale writes and isolate owners', async () => {
  const { db, write } = setup();
  await assert.rejects(write(0, create, create), /Conflict/);
  const req = { revision: 0, mutation: uuid(), commands: [create] };
  const results = await Promise.allSettled([
    changeSchedule(db, owner, req, false),
    changeSchedule(db, owner, { ...req, mutation: uuid() }, false),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const ack = await changeSchedule(db, owner, req, false);
  assert.equal(ack.revision, 1);
  await assert.rejects(changeSchedule(db, owner, { ...req, revision: 1 }, false), /already used/);
  assert.equal((await readSchedule(db, 'other', {}, now)).revision, 0);
  await assert.rejects(
    write(1, { ...create, day: next, block: { ...block, activityId: 'foreign' } }),
    /unavailable/,
  );
  const id = ack.changes[0].rule!.id;
  await write(
    1,
    { op: 'edit', day, id, block: { ...block, start: '09:30' } },
    { op: 'create', day: next, block },
  );
  assert.equal(
    ((await readSchedule(db, owner, { view: 'history', id })) as { items: unknown[] }).items.length,
    2,
  );
});
test('real timer pause, resume, stop, retry, correction, archive and deletion recalculate from saved rows', async () => {
  const { db, sqlite, write } = setup();
  const id = uuid(),
    activity = activities[0].name;
  await write(0, { ...create, block: { ...block, activityId: activities[0].id } });
  const send = async (action: string, time: string, version: number, operation_id = uuid()) => {
    const r = await handleSessionWrite(
      new Request('https://local.test', {
        method: 'POST',
        body: JSON.stringify({
          id,
          action,
          at_ms: at(day, time),
          operation_id,
          version,
          activity,
          minutes: 10,
          what: 'test',
        }),
      }),
      owner,
      () => db,
      now,
    );
    assert.equal(r.status, 200, await r.text());
  };
  const read = async () => {
    const r = await readSchedule(db, owner, {}, now);
    assert.ok('summary' in r);
    return r.summary;
  };
  await send('start', '10:00', 0);
  await send('pause', '10:05', 0);
  assert.equal((await read()).actual, 0);
  await send('resume', '10:30', 1);
  const op = uuid();
  await send('stop', '10:55', 2, op);
  await send('stop', '10:55', 2, op);
  assert.equal((await read()).actual, 1800000);
  sqlite.prepare("UPDATE courses SET status='archived' WHERE name=?").run(activity);
  assert.equal((await read()).actual, 1800000);
  await assert.rejects(
    write(1, { ...create, day: next, block: { ...block, activityId: activities[0].id } }),
    /unavailable/,
  );
  await send('edit', '11:00', 3);
  assert.equal((await read()).adherence, null);
  await send('delete', '11:00', 4);
  assert.equal((await read()).missed, 1);
});
test('MCP uses same results, denies mentors and unknown owner fields, preview leaves no record', async () => {
  const { db } = setup();
  async function rpc(name: string, args: object, readOnly = false) {
    const request = new Request('https://test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    });
    const response = await handleLearningMcp(request, {
      access: async () => ({
        ownerId: owner,
        ownerName: null,
        scheduleOwner: !readOnly,
        readOnly,
        sharedWork: true,
      }),
      database: () => db,
      now: () => now,
    });
    return {
      status: response.status,
      body: (await response.json()) as { result: { structuredContent: unknown }; error?: unknown },
    };
  }
  const req = { revision: 0, mutation: uuid(), commands: [create] };
  assert.equal((await rpc('get_schedule', {}, true)).status, 200);
  for (const name of ['preview_schedule', 'change_schedule'])
    assert.equal((await rpc(name, {}, true)).status, 403);
  assert.ok((await rpc('get_schedule', { owner: 'other' })).body.error);
  await rpc('preview_schedule', req);
  assert.equal((await readSchedule(db, owner, {}, now)).revision, 0);
  await rpc('change_schedule', req);
  const api = await readSchedule(db, owner, {}, now);
  assert.equal(api.revision, 1);
  assert.deepEqual(
    (await rpc('get_schedule', {})).body.result.structuredContent,
    JSON.parse(JSON.stringify(api)),
  );
});
test('project and area scopes use current classifications, deleted scopes never widen and snapshots survive', async () => {
  const { db, sqlite, write } = setup();
  const { ensureAreas, initialAreas } = await import('../lib/learning-areas');
  const { addCourse } = await import('../lib/courses');
  await ensureAreas(db, owner);
  await ensureAreas(db, 'work:' + owner);
  const project = uuid(),
    workId = uuid();
  sqlite
    .prepare('INSERT INTO learning_areas(owner,id,name,name_key,created_at) VALUES(?,?,?,?,0)')
    .run('work:' + owner, project, 'New site', 'new site');
  await addCourse(db, 'work:' + owner, workId, { name: 'Work task', type: 'Project', areaId: project });
  await write(
    0,
    { ...create, block: { ...block, areaId: initialAreas[1].id } },
    { ...create, block: { ...block, category: 'work', areaId: project, start: '11:00', end: '12:00' } },
  );
  const insert = sqlite.prepare(
    "INSERT INTO sessions(id,owner,activity,activity_id,state,started_at,stopped_at,day,elapsed_ms) VALUES(?,?,?,?,'stopped',?,?,?,3600000)",
  );
  insert.run(
    uuid(),
    owner,
    activities[0].name,
    activities[0].id + ':' + owner,
    at(day, '10:00'),
    at(day, '11:00'),
    day,
  );
  insert.run(uuid(), 'work:' + owner, 'Work task', workId, at(day, '11:00'), at(day, '12:00'), day);
  const data = await readSchedule(db, owner, {}, now);
  assert.ok('summary' in data);
  assert.equal(data.summary.completed, 2);
  sqlite.prepare('UPDATE courses SET area_id=NULL WHERE id=?').run(workId);
  sqlite.prepare('DELETE FROM learning_areas WHERE id=?').run(project);
  const updated = await readSchedule(db, owner, { category: 'work', status: 'Missed' }, now);
  assert.ok('summary' in updated);
  assert.equal(updated.summary.missed, 1);
  assert.equal(updated.items[0].block.label, 'New site');
  await assert.rejects(
    write(1, { ...create, day: next, block: { ...block, category: 'work', areaId: project } }),
    /unavailable/,
  );
});
test('compact agenda skips cancelled exceptions and selects a distant next block', async () => {
  const { db, write } = setup();
  const ack = await write(
    0,
    { ...create, weekdays: [4] },
    { ...create, day: '2030-01-01', block: { ...block, title: 'Future', start: '21:00', end: '22:00' } },
  );
  const id = ack.changes[0].rule!.id;
  const current = await readSchedule(db, owner, { view: 'compact' }, at(day, '10:15'));
  assert.ok('current' in current);
  assert.equal(current.current?.id, id);
  assert.equal(current.next?.day, '2027-01-07');
  await write(1, { op: 'end', id, day: next });
  const compact = await readSchedule(db, owner, { view: 'compact' }, now);
  assert.ok('current' in compact);
  assert.equal(compact.current, null);
  assert.equal(compact.next?.block.title, 'Future');
});
test('single exception frees its old slot without weakening indefinite overlap checks', () => {
  const { p, id } = plan({ ...create, weekdays: [4] });
  p.change(
    [
      { op: 'edit', day, id, moveTo: next, block },
      { ...create, block: { ...block, title: 'Replacement' } },
    ],
    [],
    now,
    uuid(),
  );
  assert.throws(() => p.change([{ ...create, day: next }], [], now, uuid()), /Conflict/);
});
test('new check-ins cannot rewrite a missed original and simultaneous cross-workspace rows are counted once', () => {
  const { p, id } = plan(create);
  p.change(
    [
      { op: 'edit', day, id, block: { ...block, start: '11:00', end: '12:00' } },
      { op: 'checkin', day, id },
    ],
    [],
    now,
    uuid(),
  );
  const r = report(p, day, day, now, []);
  assert.equal(r.summary.original.missed, 1);
  assert.equal(r.summary.attended, 1);
  const work = session('11:00', '12:00', { category: 'work' });
  const combined = report(p, day, day, now, [work, work]);
  assert.equal(combined.summary.actual, 0);
  assert.equal(combined.summary.outside, 3600000);
});
test('empty and malformed ranges, illegal owner inputs and oversized applies fail safely', async () => {
  const { db, write } = setup();
  const result = await readSchedule(db, owner, {}, now);
  assert.ok('summary' in result);
  assert.equal(result.summary.adherence, null);
  await assert.rejects(readSchedule(db, owner, { start_date: '2026-02-29' }));
  await assert.rejects(readSchedule(db, owner, { ownerId: 'intruder' }));
  await assert.rejects(readSchedule(db, owner, { start_date: day, end_date: '2030-01-01' }));
  const t = (await write(0, { op: 'template', name: 'Test', blocks: [block] })).changes[0].template!;
  await assert.rejects(write(1, { op: 'apply', day, id: t.id, until: shift(day, 110) }), /100/);
  assert.equal((await readSchedule(db, owner, {}, now)).revision, 1);
});
test('only explicit owner with write access can enter the scheduler', async () => {
  const { canSchedule } = await import('../lib/schedule-store');
  const access = { ownerId: owner, ownerName: null, readOnly: false };
  assert.equal(canSchedule(null), false);
  assert.equal(canSchedule(access), false);
  assert.equal(canSchedule({ ...access, scheduleOwner: false }), false);
  assert.equal(canSchedule({ ...access, scheduleOwner: true, readOnly: true }), false);
  assert.equal(canSchedule({ ...access, scheduleOwner: true }), true);
});
test('contained legacy time is exact without inferring a start delay, collisions stay unknown', () => {
  const { p } = plan(create);
  const old = session('10:15', '10:55', { elapsed_ms: 20000 });
  const result = report(p, day, day, now, [old]);
  assert.equal(result.summary.actual, 20000);
  assert.equal(result.summary.tracked, 20000);
  assert.equal(result.summary.outside, 0);
  assert.equal(result.summary.delay, null);
  assert.equal(result.summary.partial, 1);
  assert.equal(result.agenda[0].attended, true);
  assert.equal(report(p, day, day, now, [old, old]).summary.actual, null);
  assert.equal(report(p, day, day, now, [{ ...old, intervals: 'null' }]).summary.actual, null);
});
test('rescheduling preserves the change count and the revised outcome in each summary', () => {
  const { p, id } = plan({ ...create, weekdays: [4, 5] });
  p.change(
    [
      { op: 'edit', id, day, block: { ...block, start: '09:45' } },
      { op: 'checkin', id, day },
      { op: 'excuse', id, day: next },
    ],
    [],
    now,
    uuid(),
  );
  const range = report(p, day, next, now + 86400000, []);
  assert.equal(range.summary.original.missed, 2);
  assert.equal(range.summary.partial, 1);
  assert.equal(range.summary.personal.partial, 1);
  assert.equal(range.summary.weeks[0].partial, 1);
  assert.equal(range.summary.rescheduled, 1);
  assert.equal(range.summary.excused, 1);
  assert.equal(range.summary.actual, 0);
  assert.equal(report(p, day, next, now + 86400000, [], { status: 'Missed' }).agenda.length, 0);
  assert.equal(report(p, day, next, now + 86400000, [session('09:45', '11:00')]).summary.completed, 1);
});

test('viewer agenda, reports and now/next filter private rules and exceptions before scoring', async () => {
  const { db, write } = setup();
  const ack = await write(
    0,
    { ...create, block: { ...block, task: 'secret', location: 'secret' } },
    { ...create, block: { ...block, category: 'work', title: 'Office', start: '11:00', end: '12:00' } },
    { ...create, block: { ...block, category: 'general', title: 'secret', start: '12:00', end: '13:00' } },
    { ...create, block: { ...block, title: 'Reclassified', start: '13:00', end: '14:00' } },
  );
  await write(1, {
    op: 'edit',
    id: ack.changes[3].rule!.id,
    day,
    block: { ...block, category: 'general', title: 'secret', start: '13:00', end: '14:00' },
    reason: 'secret',
  });
  const { scheduleRequest } = await import('../lib/schedule-store');
  for (const sharedWork of [undefined, true] as const) {
    const viewer = { ownerId: owner, ownerName: null, readOnly: true, sharedWork };
    for (const view of ['agenda', 'compact', 'report']) {
      const result = await scheduleRequest(db, viewer, 'get_schedule', { view }, at(day, '10:05'));
      assert.ok('current' in result);
      assert.equal(result.current?.block.title, block.title);
      assert.equal(result.next?.block.title, sharedWork ? 'Office' : undefined);
      assert.doesNotMatch(JSON.stringify(result), /secret|Reclassified/);
      if (!sharedWork) assert.doesNotMatch(JSON.stringify(result), /Office/);
      if ('summary' in result) assert.equal(result.summary.blocks, sharedWork ? 2 : 1);
    }
    for (const view of ['templates', 'history', 'definitions'])
      await assert.rejects(scheduleRequest(db, viewer, 'get_schedule', { view }, now), /shared/);
  }
});
