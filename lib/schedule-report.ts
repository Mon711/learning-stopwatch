import {
  at,
  DAY,
  days,
  key,
  monday,
  occurs,
  Plan,
  shift,
  windowOf,
  type Block,
  type Query,
} from './schedule';
import { indiaDay } from './stopwatch';

type Span = [number, number];
export type Saved = {
  category: string;
  activityId?: string;
  areaId?: string;
  started_at: number;
  stopped_at: number;
  elapsed_ms: number;
  intervals: string | null;
};
export function intervals(s: Saved): Span[] | null {
  const { started_at: a, stopped_at: b, elapsed_ms: ms } = s;
  if (!s.intervals) return b - a === ms ? [[a, b]] : null;
  try {
    const list: Span[] = JSON.parse(s.intervals);
    if (!Array.isArray(list)) return null;
    let prev = a,
      total = 0;
    for (const [start, end] of list) {
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < prev ||
        end < start ||
        end > b
      )
        return null;
      total += end - start;
      prev = end;
    }
    return total === ms ? list : null;
  } catch {
    return null;
  }
}
function union(spans: Span[]) {
  let end = -Infinity,
    total = 0;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    total += Math.max(0, b - Math.max(a, end));
    end = Math.max(b, end);
  }
  return total;
}
const clip = (list: Span[], a: number, b: number): Span[] =>
  list.filter(([x, y]) => x < b && y > a && x < y).map(([x, y]) => [Math.max(x, a), Math.min(y, b)]);
const ratio = (a: number, b: number) => (b ? a / b : null);
export function report(
  plan: Plan,
  from: string,
  to: string,
  now: number,
  saved: Saved[],
  filter: Query = {},
) {
  // An isolated legacy span can prove a duration inside a containing window,
  // even though it cannot prove where the pauses or first active instant fell.
  const sessions = saved
    .filter((s) => s.elapsed_ms > 0)
    .map((s) => ({ ...s, parts: intervals(s), aggregate: false }))
    .sort((a, b) => a.started_at - b.started_at);
  let previousEnd = -Infinity;
  for (const [i, s] of sessions.entries()) {
    s.aggregate =
      s.intervals === null &&
      s.elapsed_ms < s.stopped_at - s.started_at &&
      s.started_at >= previousEnd &&
      s.stopped_at <= (sessions[i + 1]?.started_at ?? Infinity);
    previousEnd = Math.max(previousEnd, s.stopped_at);
  }
  // Restrict matching to sessions touching the India day in question.
  const byDay = new Map<string, typeof sessions>();
  const long: typeof sessions = [];
  for (const s of sessions) {
    if (s.stopped_at - s.started_at > 2 * DAY) {
      long.push(s);
      continue;
    }
    for (let day = indiaDay(s.started_at); day <= indiaDay(s.stopped_at); day = shift(day, 1)) {
      const list = byDay.get(day) ?? [];
      list.push(s);
      byDay.set(day, list);
    }
  }
  const first = at(from),
    last = at(to) + DAY;
  const dates = days(from, to);
  function score(id: string, day: string, date: string, b: Block, checked?: number) {
    const { start, end, planned } = windowOf(date, b);
    const measured = b.category !== 'general' && b.measure !== false;
    const spans: Span[] = [];
    let uncertain = false,
      containedMs = 0;
    if (measured)
      for (const s of new Set([
        ...(byDay.get(date) ?? []),
        ...(end > at(date) + DAY ? (byDay.get(shift(date, 1)) ?? []) : []),
        ...long,
      ])) {
        if (
          s.category !== b.category ||
          s.started_at >= end ||
          s.stopped_at <= start ||
          !s.elapsed_ms ||
          (b.activityId && b.activityId !== s.activityId) ||
          (b.areaId && b.areaId !== s.areaId)
        )
          continue;
        if (s.parts) spans.push(...clip(s.parts, start, end));
        else if (s.aggregate && s.started_at >= start && s.stopped_at <= end) containedMs += s.elapsed_ms;
        else uncertain = true;
      }
    const known = union(spans) + containedMs;
    const actual = measured && !uncertain ? known : null;
    const attended = measured ? (known || checked ? true : uncertain || end > now ? null : false) : null;
    const status =
      now < start
        ? 'Upcoming'
        : now < end
          ? 'In progress'
          : !measured
            ? 'Ended'
            : uncertain
              ? 'Indeterminate'
              : known === planned
                ? 'Completed'
                : attended
                  ? 'Partial'
                  : 'Missed';
    return {
      id,
      day,
      date,
      block: b,
      start,
      end,
      planned,
      measured,
      actual,
      attended,
      checked,
      status,
      uncertain,
      delay: known && !uncertain && !containedMs ? spans[0][0] - start : null,
      adherence: actual === null ? null : actual / planned,
    };
  }
  type Score = ReturnType<typeof score>;
  function build(id: string, day: string) {
    const r = plan.rules.get(id)!,
      e = plan.exceptions.get(key(id, day));
    const original = score(id, day, day, r.block, e?.originalCheck);
    const current = e ? score(id, day, e.moveTo ?? day, e.block ?? r.block, e.checked) : original;
    const moved = current.start !== original.start || current.end !== original.end;
    const status =
      e?.disposition === 'excuse'
        ? 'Excused'
        : e?.disposition === 'skip'
          ? 'Skipped'
          : e?.disposition
            ? 'Cancelled'
            : moved
              ? 'Rescheduled'
              : current.status;
    return {
      ...current,
      original,
      moved,
      disposition: e?.disposition,
      reason: e?.reason,
      outcome: current.status,
      status,
      weekdays: r.weekdays,
      until: r.until,
    };
  }
  type Row = ReturnType<typeof build>;
  const rows: Row[] = [];
  const allDates = [shift(from, -1), ...dates];
  for (const r of plan.rules.values()) {
    if (filter.id && r.id !== filter.id) continue;
    if (!r.weekdays) {
      if (r.day >= allDates[0] && r.day <= to && occurs(r, r.day) && !plan.exceptions.has(key(r.id, r.day)))
        rows.push(build(r.id, r.day));
      continue;
    }
    for (const d of allDates)
      if (occurs(r, d) && !plan.exceptions.has(key(r.id, d))) rows.push(build(r.id, d));
  }
  for (const e of plan.exceptions.values()) {
    if (e.hidden) continue;
    if (filter.id && e.id !== filter.id) continue;
    if (
      occurs(plan.rules.get(e.id)!, e.day) &&
      (allDates.includes(e.day) || allDates.includes(e.moveTo ?? e.day))
    )
      rows.push(build(e.id, e.day));
  }
  const fits = (s: Score) =>
    (!filter.category || filter.category === s.block.category) &&
    (!filter.areaId || filter.areaId === s.block.areaId) &&
    (!filter.activityId || filter.activityId === s.block.activityId);
  const matches = (r: Row) =>
    !filter.status || r.status === filter.status || (!r.disposition && r.outcome === filter.status);
  const agenda = rows
    .filter(
      (r) =>
        matches(r) &&
        fits(r) &&
        ((r.start < last && r.end > first) || (r.original.start < last && r.original.end > first)),
    )
    .sort((a, b) => a.start - b.start);
  const included = (s: Score) => s.start >= first && s.start < last && s.measured && fits(s);
  // Rescheduled describes the change. The revised window has its own outcome.
  const revised = rows
    .filter((r) => matches(r) && !r.disposition && included(r))
    .map((r) => ({ ...r, status: r.outcome }));
  const originals = rows
    .filter(matches)
    .map((r) => r.original)
    .filter(included);
  function stats(list: Score[]) {
    const closed = list.filter((r) => r.end <= now);
    const count = (s: string) => closed.filter((r) => r.status === s).length;
    const planned = list.reduce((n, r) => n + r.planned, 0);
    const elapsedPlan = closed.reduce((n, r) => n + r.planned, 0);
    const sum = (items: Score[]) =>
      items.some((r) => r.uncertain) ? null : items.reduce((n, r) => n + (r.actual ?? 0), 0);
    const delays = closed.flatMap((r) => (r.delay === null ? [] : [r.delay]));
    const attended = closed.filter((r) => r.attended).length;
    const actual = sum(closed);
    // Revised blocks cannot overlap. Original commitments can after a move.
    const overlap = [...list]
      .sort((a, b) => a.start - b.start)
      .some((r, i, a) => i && a[i - 1].end > r.start);
    return {
      blocks: list.length,
      planned,
      actual: overlap ? null : sum(list),
      closed: closed.length,
      attended,
      completed: count('Completed'),
      partial: count('Partial'),
      missed: count('Missed'),
      unknown: count('Indeterminate'),
      attendance: closed.some((r) => r.attended === null) ? null : ratio(attended, closed.length),
      adherence: overlap || actual === null ? null : ratio(actual, elapsedPlan),
      delay: ratio(
        delays.reduce((n, d) => n + d, 0),
        delays.length,
      ),
      overlap,
    };
  }
  function tracked(category?: string) {
    const list = sessions.filter(
      (s) =>
        (!category || category === s.category) &&
        (!filter.category || filter.category === s.category) &&
        (!filter.activityId || filter.activityId === s.activityId) &&
        (!filter.areaId || filter.areaId === s.areaId) &&
        s.started_at < last &&
        s.stopped_at > first &&
        s.elapsed_ms,
    );
    const aggregates = list.filter((s) => !s.parts);
    if (aggregates.some((s) => !s.aggregate || s.started_at < first || s.stopped_at > last))
      return { tracked: null, outside: null };
    const spans = clip(
      list.flatMap((s) => s.parts ?? []),
      first,
      last,
    );
    const tracked = union(spans) + aggregates.reduce((total, s) => total + s.elapsed_ms, 0);
    const windows = rows.filter(
      (r) => !r.disposition && r.measured && (!category || category === r.block.category) && fits(r),
    );
    const insideSpans: Span[] = [];
    for (const group of ['personal', 'work']) {
      const periods = windows.filter((r) => r.block.category === group).sort((a, b) => a.start - b.start);
      const parts = clip(
        list.filter((s) => s.category === group).flatMap((s) => s.parts ?? []),
        first,
        last,
      ).sort((a, b) => a[0] - b[0]);
      let i = 0;
      for (const [a, b] of parts) {
        while (i < periods.length && periods[i].end <= a) i++;
        for (let j = i; j < periods.length && periods[j].start < b; j++)
          insideSpans.push([Math.max(periods[j].start, a), Math.min(periods[j].end, b)]);
      }
    }
    let inside = union(insideSpans);
    for (const s of aggregates) {
      const intersecting = windows.filter(
        (r) => r.block.category === s.category && r.start < s.stopped_at && r.end > s.started_at,
      );
      if (!intersecting.length) continue;
      const covered = union(
        intersecting.map((r) => [Math.max(r.start, s.started_at), Math.min(r.end, s.stopped_at)]),
      );
      if (covered !== s.stopped_at - s.started_at) return { tracked, outside: null };
      inside += s.elapsed_ms;
    }
    return { tracked, outside: tracked - inside };
  }
  const breakdown = (category?: string) => ({
    ...stats(revised.filter((r) => !category || r.block.category === category)),
    ...tracked(category),
  });
  const events = rows.filter((r) => matches(r) && included(r.original));
  return {
    agenda,
    summary: {
      ...breakdown(),
      original: stats(originals),
      personal: breakdown('personal'),
      work: breakdown('work'),
      rescheduled: events.filter((r) => r.moved).length,
      excused: events.filter((r) => r.disposition === 'excuse').length,
      cancelled: events.filter((r) => r.disposition && r.disposition !== 'excuse').length,
      weeks: [...new Set(dates.map(monday))].map((week) => ({
        week,
        ...stats(revised.filter((r) => monday(indiaDay(r.start)) === week)),
      })),
    },
  };
}
export type Entry = ReturnType<typeof report>['agenda'][number];
