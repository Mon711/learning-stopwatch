import { z } from 'zod/v4';
import { listActivities } from './courses';
import { listAreas } from './learning-areas';
import { sessionActivity } from './learning-filters';
import { indiaDay, type Session } from './stopwatch';
import { workOwner } from './workspaces';
import {
  Plan,
  PlanError,
  monday,
  at,
  changeSchema,
  querySchema,
  requirePlan,
  shift,
  type Change,
  type Catalog,
  type Query,
  key,
  occurs,
  windowOf,
} from './schedule';
import { report, type Saved } from './schedule-report';
import type { LogAccess } from './log-access';

export const canSchedule = (a: LogAccess | null) => !!a && !a.readOnly && a.scheduleOwner === true;
export function allowsSchedule(a: LogAccess | null, name: string) {
  return canSchedule(a) || (!!a?.readOnly && name === 'get_schedule');
}

// Filter before expanding occurrences, choosing current/next or counting time.
function sharedPlan(plan: Plan, work: boolean) {
  const visible = (b: import('./schedule').Block) =>
    b.category === 'personal' || (work && b.category === 'work');
  function redact(b: import('./schedule').Block) {
    delete b.task;
    delete b.location;
  }
  for (const [id, r] of plan.rules) {
    if (!visible(r.block)) plan.rules.delete(id);
    else redact(r.block);
  }
  for (const [k, e] of plan.exceptions) {
    if (!plan.rules.has(e.id)) plan.exceptions.delete(k);
    // Keep the key so the original recurrence cannot reappear on a private day.
    else if (e.block && !visible(e.block)) plan.exceptions.set(k, { id: e.id, day: e.day, hidden: true });
    else {
      delete e.reason;
      if (e.block) redact(e.block);
    }
  }
}
export type Event = { revision: number; created: number; changes: Change[] };
async function load(db: D1Database, owner: string) {
  const rows = await db
    .prepare('SELECT revision,created,changes FROM schedule_changes WHERE owner=? ORDER BY revision')
    .bind(owner)
    .all<{ revision: number; created: number; changes: string }>();
  const plan = new Plan();
  const history = rows.results.map((row) => {
    const changes: Change[] = JSON.parse(row.changes);
    changes.forEach((c) => plan.put(c));
    return { ...row, changes };
  });
  return { plan, history, revision: history.at(-1)?.revision ?? 0 };
}
async function sources(db: D1Database, owner: string, work = true) {
  return Promise.all(
    (['personal', 'work'] as const)
      .filter((c) => work || c === 'personal')
      .map(async (category) => {
        const who = category === 'work' ? workOwner(owner) : owner;
        const areas = await listAreas(db, who),
          activities = await listActivities(db, who, areas);
        const catalog: Catalog = {
          category,
          areas: areas.map(({ id, name }) => ({ id, name })),
          activities: activities.map((a) => ({
            id: a.id!,
            name: a.name,
            areaId: a.areaId,
            status: a.status ?? 'active',
          })),
        };
        return { who, activities, catalog };
      }),
  );
}
function parse<T>(schema: z.ZodType<T>, data: unknown) {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new PlanError(
      'Invalid schedule input: ' +
        result.error.issues[0].path.join('.') +
        ' ' +
        result.error.issues[0].message,
    );
  return result.data;
}
export async function changeSchedule(
  db: D1Database,
  owner: string,
  input: unknown,
  preview: boolean,
  now = Date.now(),
) {
  const request = parse(changeSchema, input);
  const { mutation, commands, revision } = request;
  const bytes = new TextEncoder().encode(JSON.stringify(request));
  requirePlan(bytes.length <= 64000, 'Split this request into smaller batches.');
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('-');
  async function retry() {
    const row = await db
      .prepare('SELECT revision,fingerprint,changes FROM schedule_changes WHERE owner=? AND mutation=?')
      .bind(owner, mutation)
      .first<{ revision: number; fingerprint: string; changes: string }>();
    if (!row) return;
    requirePlan(row.fingerprint === fingerprint, 'Mutation ID already used for another change.');
    return {
      saved: true,
      revision: row.revision,
      changes: JSON.parse(row.changes) as Change[],
      timezone: 'Asia/Kolkata',
    };
  }
  const prior = await retry();
  if (prior) return prior;
  const state = await load(db, owner);
  const stale = 'Schedule changed. Refresh and review your draft before saving again.';
  if (revision !== state.revision) return (await retry()) ?? Promise.reject(new PlanError(stale));
  const catalog = (await sources(db, owner)).map((x) => x.catalog);
  const changes = state.plan.change(commands, catalog, now, mutation);
  const ack = {
    saved: !preview,
    revision: preview ? revision : revision + 1,
    changes,
    timezone: 'Asia/Kolkata',
  };
  if (preview) return ack;
  // Unique owner/revision and mutation keys arbitrate simultaneous writers.
  const result = await db
    .prepare(
      'INSERT INTO schedule_changes(owner,revision,mutation,fingerprint,created,changes) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',
    )
    .bind(owner, revision + 1, mutation, fingerprint, now, JSON.stringify(changes))
    .run();
  if (!result.meta.changes) return (await retry()) ?? Promise.reject(new PlanError(stale));
  return ack;
}
function nowNext(plan: Plan, now: number) {
  const today = indiaDay(now);
  const list: {
    id: string;
    day: string;
    date: string;
    block: import('./schedule').Block;
    start: number;
    end: number;
    planned: number;
  }[] = [];
  for (const r of plan.rules.values()) {
    let d = [shift(today, -1), r.day].sort()[1];
    for (let i = 0; i < 7 * (plan.exceptions.size + 2); i++, d = shift(d, 1)) {
      if ((r.cut && d >= r.cut) || (r.until && d > r.until) || (!r.weekdays && d > r.day)) break;
      if (!occurs(r, d) || plan.exceptions.has(key(r.id, d))) continue;
      const w = windowOf(d, r.block);
      if (w.end <= now) continue;
      list.push({ id: r.id, day: d, date: d, block: r.block, ...w });
      if (w.start > now) break;
    }
  }
  for (const e of plan.exceptions.values()) {
    const r = plan.rules.get(e.id)!;
    if (e.hidden || e.disposition || !occurs(r, e.day)) continue;
    const date = e.moveTo ?? e.day,
      block = e.block ?? r.block,
      w = windowOf(date, block);
    if (w.end > now) list.push({ id: e.id, day: e.day, date, block, ...w });
  }
  list.sort((a, b) => a.start - b.start);
  return { current: list.find((x) => x.start <= now) ?? null, next: list.find((x) => x.start > now) ?? null };
}
export async function readSchedule(
  db: D1Database,
  owner: string,
  input: unknown,
  now = Date.now(),
  viewer?: LogAccess,
) {
  const q: Query = parse(querySchema, input);
  const { plan, revision, history } = await load(db, owner);
  const { view = 'agenda', offset = 0, limit = 50, start_date = indiaDay(now), end_date = start_date } = q;
  const work = !viewer?.readOnly || !!viewer.sharedWork;
  if (viewer?.readOnly) {
    requirePlan(['compact', 'agenda', 'report'].includes(view), 'Only agenda and reports are shared.');
    sharedPlan(plan, work);
  }
  function page<T>(rows: T[]) {
    return {
      items: rows.slice(offset, offset + limit),
      next_offset: offset + limit < rows.length ? offset + limit : null,
    };
  }
  const base = {
    revision: viewer?.readOnly ? 0 : revision,
    timezone: 'Asia/Kolkata',
    now,
    start_date,
    end_date,
  };
  if (view === 'compact')
    return {
      ...base,
      ...nowNext(plan, now),
      catalog: viewer?.readOnly ? [] : (await sources(db, owner)).map((x) => x.catalog),
    };
  if (view === 'history')
    return {
      ...base,
      ...page(
        history
          .reverse()
          .flatMap(({ changes, ...meta }) =>
            changes
              .filter((c) => !q.id || [c.rule?.id, c.exception?.id, c.template?.id].includes(q.id))
              .map((change) => ({ ...meta, change })),
          ),
      ),
    };
  if (view === 'definitions')
    return {
      ...base,
      ...page(
        [...plan.rules.values()].filter(
          (r) =>
            (!q.id || q.id === r.id) &&
            (!q.category || q.category === r.block.category) &&
            (!q.activityId || q.activityId === r.block.activityId) &&
            (!q.areaId || q.areaId === r.block.areaId),
        ),
      ),
    };
  if (view === 'templates')
    return { ...base, ...page([...plan.templates.values()].filter((t) => !q.id || q.id === t.id)) };
  const src = await sources(db, owner, work);
  const saved: Saved[] = [];
  requirePlan(
    at(end_date) >= at(start_date) && at(end_date) - at(start_date) < 366 * 86400000,
    'Choose up to 366 days.',
  );
  // Fetch both sides of moves for the original comparison.
  const compare = view === 'report' && monday(start_date) === start_date && end_date === shift(start_date, 6);
  const begin = compare ? shift(start_date, -7) : start_date;
  let low = shift(begin, -1),
    high = shift(end_date, 2);
  for (const e of plan.exceptions.values())
    if (e.moveTo && [e.day, e.moveTo].some((d) => d >= shift(begin, -1) && d <= end_date)) {
      low = [low, e.day, e.moveTo].sort()[0];
      high = [high, shift(e.day, 2), shift(e.moveTo, 2)].sort()[2];
    }
  await Promise.all(
    src.map(async ({ who, catalog, activities }) => {
      const rows = await db
        .prepare(
          "SELECT activity,activity_id,started_at,stopped_at,elapsed_ms,intervals FROM sessions WHERE owner=? AND state='stopped' AND started_at<? AND stopped_at>?",
        )
        .bind(who, at(high), at(low))
        .all<Session & Saved>();
      for (const row of rows.results) {
        const a = sessionActivity(row, activities);
        saved.push({ ...row, category: catalog.category, activityId: a.id, areaId: a.areaId });
      }
    }),
  );
  const { agenda, summary } = report(plan, start_date, end_date, now, saved, q);
  const previous = compare ? report(plan, begin, shift(start_date, -1), now, saved, q).summary : undefined;
  return {
    ...base,
    ...page(agenda),
    summary,
    previous,
    ...nowNext(plan, now),
    catalog: viewer?.readOnly ? [] : src.map((x) => x.catalog),
  };
}
export const scheduleTools = (
  [
    [
      'get_schedule',
      'Shared viewers can read compact, agenda and report for granted workspaces. Default today agenda with current/next, scopes, outcomes and analytics. Inclusive India start_date/end_date up to 366 days. Use view report, history, definitions or templates. Filter agenda by definition id, status, category (workspace), activityId or areaId (project). Follow next_offset. Durations and timestamps in ms. Rates are fractions for ended blocks. Null means unavailable.',
      querySchema,
    ],
    [
      'preview_schedule',
      'Validate proposed changes without saving. Read get_schedule for revision. Use a UUID mutation, reuse identical input with change_schedule. Times HH:mm India. Use original day for occurrence actions. Future splits a series at day. Template without id creates, with id replaces. Apply includes both dates.',
      changeSchema,
    ],
    [
      'change_schedule',
      'Owner schedule only. Save up to 100 changes atomically. Preview first. Use latest revision, UUID mutation reused only for identical retries. Edit replaces a block, moveTo reschedules. End cuts a series from day. Skip/cancel removes one occurrence. Restore resets it. Use get_schedule to verify.',
      changeSchema,
    ],
  ] as const
).map(([name, description, schema]) => {
  const inputSchema = z.toJSONSchema(schema, { target: 'draft-7' }) as {
    properties: Record<string, unknown>;
    $schema?: string;
  };
  delete inputSchema.$schema;
  return {
    name,
    description,
    inputSchema,
    annotations: {
      readOnlyHint: name !== 'change_schedule',
      destructiveHint: name === 'change_schedule',
      idempotentHint: true,
      openWorldHint: false,
    },
  };
});
export function scheduleRequest(
  db: D1Database,
  access: LogAccess,
  name: string,
  args: unknown,
  now = Date.now(),
) {
  requirePlan(allowsSchedule(access, name), 'Access denied.');
  const owner = access.ownerId;
  return name === 'get_schedule'
    ? readSchedule(db, owner, args, now, access)
    : changeSchedule(db, owner, args, name === 'preview_schedule', now);
}
