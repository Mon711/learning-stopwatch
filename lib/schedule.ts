import { z } from 'zod/v4';
import { indiaDay } from './stopwatch';

export const DAY = 86400000;
export const at = (day: string, time = '00:00') => Date.parse(day + 'T' + time + ':00+05:30');
export const shift = (day: string, n: number) => indiaDay(at(day) + DAY * n);
export const weekday = (day: string) => new Date(day + 'T12:00Z').getUTCDay() || 7;
export const monday = (day: string) => shift(day, 1 - weekday(day));
const date = z.iso.date().regex(/^(19|20|21)/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const title = z.string().trim().min(1).max(120);
const category = z.enum(['personal', 'work', 'general']);
const ref = z.string().min(1).max(160);
const weekdays = z
  .array(z.int().min(1).max(7))
  .min(1)
  .max(7)
  .describe('Monday=1 through Sunday=7. Omit for one date.');
const block = z.strictObject({
  title,
  category,
  start: time,
  end: time,
  activityId: ref.optional(),
  areaId: ref.describe('Learning Area or Work project ID').optional(),
  task: z.string().max(500).optional(),
  location: z.string().max(120).optional(),
  measure: z.boolean().optional(),
});
const repeat = { weekdays: weekdays.optional(), until: date.optional() };
const occurrence = { id: ref.describe('Definition ID'), day: date.describe('Original occurrence date') };
const reason = z.string().max(300).optional();
const command = z.union([
  z.strictObject({ op: z.literal('create'), day: date, block, ...repeat }),
  z.strictObject({ op: z.literal('edit'), ...occurrence, block, moveTo: date.optional(), reason }),
  z.strictObject({ op: z.literal('future'), ...occurrence, block, weekdays, until: date.optional(), reason }),
  z.strictObject({
    op: z.enum(['end', 'excuse', 'skip', 'cancel', 'checkin', 'restore']),
    ...occurrence,
    reason,
  }),
  z.strictObject({
    op: z.literal('template'),
    id: ref.optional(),
    name: title,
    blocks: z.array(block).min(1).max(30),
  }),
  z.strictObject({ op: z.literal('duplicate'), id: ref, name: title }),
  z.strictObject({ op: z.literal('archive'), id: ref }),
  z.strictObject({
    op: z.literal('apply'),
    id: ref,
    day: date,
    until: date.optional(),
    weekdays: weekdays.optional(),
  }),
]);
export const changeSchema = z.strictObject({
  revision: z.int().nonnegative(),
  mutation: z.uuid(),
  commands: z.array(command).min(1).max(100),
});
export const querySchema = z.strictObject({
  view: z.enum(['compact', 'agenda', 'report', 'definitions', 'templates', 'history']).optional(),
  start_date: date.optional(),
  end_date: date.optional(),
  id: ref.optional(),
  category: category.optional(),
  activityId: ref.optional(),
  areaId: ref.optional(),
  status: ref.optional(),
  offset: z.int().nonnegative().optional(),
  limit: z.int().min(1).max(100).optional(),
});
export type Query = z.infer<typeof querySchema>;
export type Command = z.infer<typeof command>;
export type Block = z.infer<typeof block> & { label?: string };
export type Rule = {
  id: string;
  day: string;
  weekdays?: number[];
  until?: string;
  block: Block;
  cut?: string;
};
export type Exception = {
  hidden?: true;
  id: string;
  day: string;
  moveTo?: string;
  block?: Block;
  checked?: number;
  originalCheck?: number;
  disposition?: 'skip' | 'cancel' | 'excuse';
  reason?: string;
};
export type Template = { id: string; name: string; blocks: Block[]; archived?: boolean };
export type Catalog = {
  category: 'personal' | 'work';
  activities: { id: string; name: string; areaId?: string; status: string }[];
  areas: { id: string; name: string }[];
};
export type Change = {
  op: Command['op'];
  reason?: string;
  rule?: Rule;
  exception?: Exception;
  template?: Template;
};
export class PlanError extends Error {}
export function requirePlan(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new PlanError(msg);
}
export function windowOf(day: string, b: Block) {
  const start = at(day, b.start),
    end = at(day, b.end) + (b.end < b.start ? DAY : 0);
  return { start, end, planned: end - start };
}
export function days(from: string, to: string) {
  const n = (at(to) - at(from)) / DAY + 1;
  requirePlan(n > 0 && n <= 366, 'Choose an ordered range of up to 366 days.');
  return Array.from({ length: n }, (_, i) => shift(from, i));
}
export const occurs = (r: Rule, d: string) =>
  d >= r.day &&
  (!r.cut || d < r.cut) &&
  (r.weekdays ? (!r.until || d <= r.until) && r.weekdays.includes(weekday(d)) : d === r.day);
export const key = (id: string, d: string) => id + '@' + d;
export class Plan {
  rules = new Map<string, Rule>();
  templates = new Map<string, Template>();
  exceptions = new Map<string, Exception>();
  put(change: Change) {
    const { rule, template, exception } = change;
    if (rule) this.rules.set(rule.id, rule);
    if (template) this.templates.set(template.id, template);
    if (exception) this.exceptions.set(key(exception.id, exception.day), exception);
  }
  change(commands: Command[], catalog: Catalog[], now: number, mutation: string) {
    const changes: Change[] = [];
    const emit = (change: Change) => {
      requirePlan(changes.length < 100, 'Split into batches of at most 100 changes.');
      this.put(change);
      changes.push(change);
    };
    const nextId = () => mutation + '-' + changes.length;
    function validate(b: Block): Block {
      requirePlan(b.start !== b.end, 'Start and end must differ. Earlier end times mean overnight.');
      requirePlan(!(b.activityId && b.areaId), 'Choose one scope.');
      const list = catalog.find((x) => x.category === b.category);
      const item = b.activityId
        ? list?.activities.find((a) => a.id === b.activityId && a.status === 'active')
        : list?.areas.find((a) => a.id === b.areaId);
      requirePlan(
        !(b.areaId || b.activityId) || item,
        'Reference is unavailable. Choose an active activity, area or project.',
      );
      return { ...b, measure: b.category !== 'general' && (b.measure ?? true), label: item?.name };
    }
    for (const c of commands) {
      const { op } = c;
      const reason = 'reason' in c ? c.reason : undefined;
      const add = (day: string, b: Block, weekdays?: number[], until?: string) => {
        requirePlan(!until || (weekdays && until >= day), 'Choose an end date on or after the series start.');
        const rule = { id: nextId(), day, block: validate(b), weekdays, until };
        requirePlan(
          !weekdays || Array.from({ length: 7 }, (_, i) => shift(day, i)).some((d) => occurs(rule, d)),
          'No selected weekdays in range.',
        );
        emit({ op, rule, reason });
      };
      if (c.op === 'create') {
        add(c.day, c.block, c.weekdays, c.until);
        continue;
      }
      const t = c.id ? this.templates.get(c.id) : undefined;
      if (c.op === 'template') {
        requirePlan(!c.id || (t && !t.archived), 'Template unavailable.');
        emit({ op, template: { id: c.id ?? nextId(), name: c.name, blocks: c.blocks.map(validate) } });
        continue;
      }
      if (c.op === 'archive' || c.op === 'duplicate' || c.op === 'apply') {
        requirePlan(t && !t.archived, 'Template unavailable.');
        if (c.op === 'apply') {
          const selected = days(c.day, c.until ?? c.day).filter(
            (d) => !c.weekdays || c.weekdays.includes(weekday(d)),
          );
          requirePlan(selected.length, 'No matching dates.');
          for (const d of selected) for (const b of t.blocks) add(d, b);
        } else
          emit({
            op,
            template: c.op === 'archive' ? { ...t, archived: true } : { ...t, id: nextId(), name: c.name },
          });
        continue;
      }
      const r = this.rules.get(c.id);
      requirePlan(r, 'Unknown schedule.');
      if (c.op === 'future' || c.op === 'end') {
        requirePlan(
          r.weekdays &&
            c.day >= indiaDay(now) &&
            c.day >= r.day &&
            (!r.cut || c.day < r.cut) &&
            (!r.until || c.day <= r.until) &&
            (!occurs(r, c.day) || at(c.day, r.block.start) > now),
          'Choose a future series boundary before its end.',
        );
        requirePlan(
          ![...this.exceptions.values()].some(
            (e) => e.id === c.id && e.day >= c.day && (!e.disposition || e.checked),
          ),
          'Resolve individual changes on or after that date first. Skip moved blocks before ending the series.',
        );
        emit({ op, rule: { ...r, cut: c.day }, reason });
        if (c.op === 'future') {
          requirePlan(at(c.day, c.block.start) > now, 'Choose a future start time.');
          add(c.day, c.block, c.weekdays, c.until);
        }
        continue;
      }
      requirePlan(occurs(r, c.day), 'Occurrence unavailable.');
      const e = { ...this.exceptions.get(key(c.id, c.day)), id: c.id, day: c.day, reason };
      if (c.op === 'edit') {
        const prior = windowOf(e.moveTo ?? e.day, e.block ?? r.block);
        e.block = validate(c.block);
        e.moveTo = c.moveTo ?? e.moveTo;
        delete e.disposition;
        const revised = windowOf(e.moveTo ?? e.day, e.block);
        if (prior.start !== revised.start || prior.end !== revised.end) delete e.checked;
      } else if (c.op === 'checkin') {
        requirePlan(
          !e.disposition && at(e.moveTo ?? c.day, (e.block ?? r.block).start) <= now,
          'Check in after the start.',
        );
        requirePlan((e.block ?? r.block).measure, 'This block is not measured.');
        e.checked = now;
        const checkWindow = windowOf(e.moveTo ?? e.day, e.block ?? r.block);
        const original = windowOf(e.day, r.block);
        if (checkWindow.start === original.start && checkWindow.end === original.end) e.originalCheck = now;
      } else if (c.op === 'restore') {
        e.checked = e.originalCheck;
        delete e.disposition;
        delete e.block;
        delete e.moveTo;
      } else e.disposition = c.op;
      emit({ op, exception: e, reason });
    }
    this.checkConflicts(
      new Set(changes.flatMap((c) => (c.rule ? [c.rule.id] : c.exception ? [c.exception.id] : []))),
    );
    return changes;
  }
  // Compare weekly patterns at each relative day offset. Each exception can
  // suppress at most one candidate per pair and weekday, even for endless rules.
  checkConflicts(changed: Set<string>) {
    const patterns = [...this.rules.values()].map((r) => ({ ...r, single: false }));
    for (const e of this.exceptions.values()) {
      const r = this.rules.get(e.id)!;
      if (!e.disposition && occurs(r, e.day))
        patterns.push({ id: e.id, day: e.moveTo ?? e.day, block: e.block ?? r.block, single: true });
    }
    const last = (r: Rule) =>
      [r.weekdays ? (r.until ?? '9998-12-31') : r.day, r.cut ? shift(r.cut, -1) : '9998-12-31'].sort()[0];
    // Old pairs have already been validated. Check only changed definitions.
    patterns.sort((a, b) => Number(changed.has(a.id)) - Number(changed.has(b.id)));
    for (let i = 0; i < patterns.length; i++) {
      if (!changed.has(patterns[i].id)) continue;
      const a = patterns[i],
        aEnd = last(a),
        after = shift(aEnd, 1),
        before = shift(a.day, -1);
      for (let j = 0; j < i; j++) {
        const b = patterns[j];
        if (after < b.day || last(b) < before) continue;
        for (const offset of [-1, 0, 1]) {
          const start = [a.day, shift(b.day, -offset)].sort()[1],
            end = [aEnd, shift(last(b), -offset)].sort()[0];
          if (start > end) continue;
          const x = windowOf(start, a.block),
            y = windowOf(shift(start, offset), b.block);
          if (x.end <= y.start || y.end <= x.start) continue;
          for (let k = 0; k < 7; k++) {
            let d = shift(start, k);
            if (d > end) break;
            if (!occurs(a, d) || !occurs(b, shift(d, offset))) continue;
            for (; d <= end; d = shift(d, 7)) {
              if (
                (!a.single && this.exceptions.has(key(a.id, d))) ||
                (!b.single && this.exceptions.has(key(b.id, shift(d, offset))))
              )
                continue;
              throw new PlanError(
                'Conflict on ' +
                  d +
                  ': ' +
                  a.block.title +
                  ' (' +
                  a.block.start +
                  '–' +
                  a.block.end +
                  ') overlaps ' +
                  b.block.title +
                  ' (' +
                  b.block.start +
                  '–' +
                  b.block.end +
                  '). Move or skip one block and retry.',
              );
            }
          }
        }
      }
    }
  }
}
