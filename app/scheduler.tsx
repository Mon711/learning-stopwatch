'use client';
import { useState, useEffect, useRef } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Play, RefreshCw } from 'lucide-react';
import {
  at,
  DAY,
  days,
  monday,
  shift,
  weekday,
  type Block,
  type Catalog,
  type Change,
  type Command,
  type Template,
} from '@/lib/schedule';
import { indiaDay, duration, indiaTimestamp } from '@/lib/stopwatch';
import { boundedFetch } from '@/lib/browser-request';
import type { Entry, report } from '@/lib/schedule-report';
import './scheduler.css';

type Summary = ReturnType<typeof report>['summary'];
type Slot = Pick<Entry, 'day' | 'date' | 'block' | 'start' | 'end' | 'id'>;
type Props = {
  readOnly: boolean;
  allowWork: boolean;
  visible: boolean;
  compact: boolean;
  href: string;
  revision: number;
  start: (category: 'personal' | 'work', id: string) => void;
  blocked: string;
};
type Data = {
  revision: number;
  now: number;
  catalog: Catalog[];
  current: Slot | null;
  next: Slot | null;
  items: Entry[];
  summary: Summary;
  previous?: Summary;
};
type Audit = { created: number; revision: number; change: Change };
const blank = (): Block => ({ category: 'personal', title: '', start: '09:00', end: '10:00', measure: true });
const labels = { personal: 'Personal learning', work: 'Work', general: 'General' };
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pct = (n: number | null) => (n === null ? '—' : (100 * n).toFixed(2) + '%');
const elapsed = (n: number | null) => (n === null ? '—' : duration(n));
const stamp = (ms: number) => indiaTimestamp(ms).replace('T', ' ');
const display = (d: string) =>
  new Date(d + 'T12:00Z').toLocaleDateString('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    weekday: 'short',
  });
const times = (b: Block) => b.start + ' – ' + b.end + (b.end < b.start ? ' +1 day' : '');
function clean({ label, ...b }: Block) {
  void label;
  return b;
}
async function call<T = Entry>(body: unknown, tool = 'get_schedule') {
  const r = await boundedFetch('/api/schedule?tool=' + tool, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = (await r.json()) as Omit<Data, 'items'> & {
    items: T[];
    next_offset: number | null;
    error?: string;
    changes: Change[];
  };
  if (!r.ok) throw new Error(result.error || 'Could not load schedule.');
  return result;
}
async function pages<T = Entry>(body: object) {
  const data = await call<T>({ ...body, limit: 100 });
  while (data.next_offset != null) {
    const next = await call<T>({ ...body, offset: data.next_offset, limit: 100 });
    if (next.revision !== data.revision) throw new Error('Schedule changed. Refresh for the latest plan.');
    data.items.push(...next.items);
    data.next_offset = next.next_offset;
  }
  return data;
}
function Start({ slot, catalog, controls }: { slot: Slot; catalog: Catalog[]; controls: Props }) {
  const [choice, setChoice] = useState(''),
    [error, setError] = useState('');
  const b = slot.block,
    category = b.category;
  if (category === 'general') return null;
  const options =
    catalog
      .find((x) => x.category === category)
      ?.activities.filter(
        (a) =>
          a.status === 'active' &&
          (!b.activityId || a.id === b.activityId) &&
          (!b.areaId || a.areaId === b.areaId),
      ) ?? [];
  const selected = options.find((a) => a.id === choice) ?? options[0];
  if (controls.blocked) return <span className="sch-meta">{controls.blocked} · Resolve in Stopwatch</span>;
  if (!selected)
    return <span className="sch-meta">No eligible activity. Edit the block or add an activity.</span>;
  return (
    <div className="sch-row">
      {!b.activityId && (
        <select
          aria-label="Activity to start"
          value={selected.id}
          onChange={(e) => setChoice(e.target.value)}
        >
          {options.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      )}
      <button
        className="sch-primary"
        title={selected.name}
        onClick={() => {
          try {
            controls.start(category, selected.id);
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        <Play size={14} />
        Start
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
function Fields({ b, catalog, set }: { b: Block; catalog: Catalog[]; set: (b: Block) => void }) {
  const list = catalog.find((x) => x.category === b.category);
  return (
    <div className="sch-fields">
      <label>
        Title
        <input
          required
          maxLength={120}
          value={b.title}
          onChange={(e) => set({ ...b, title: e.target.value })}
        />
      </label>
      <label>
        Category
        <select
          value={b.category}
          onChange={(e) =>
            set({
              ...b,
              category: e.target.value as Block['category'],
              activityId: undefined,
              areaId: undefined,
              measure: e.target.value !== 'general',
            })
          }
        >
          {Object.entries(labels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {(['start', 'end'] as const).map((k) => (
        <label key={k}>
          {k === 'start' ? 'Start time' : 'End time' + (b.end < b.start ? ' · next day' : '')}
          <input required type="time" value={b[k]} onChange={(e) => set({ ...b, [k]: e.target.value })} />
        </label>
      ))}
      {list && (
        <>
          <label>
            {b.category === 'work' ? 'Project or activity' : 'Learning Area or activity'}
            <select
              value={b.activityId ? 'a' + b.activityId : b.areaId ? 'g' + b.areaId : ''}
              onChange={(e) => {
                const v = e.target.value;
                set({
                  ...b,
                  activityId: v[0] === 'a' ? v.slice(1) : undefined,
                  areaId: v[0] === 'g' ? v.slice(1) : undefined,
                });
              }}
            >
              <option value="">Any {labels[b.category]} activity</option>
              <optgroup label={b.category === 'work' ? 'Projects' : 'Learning Areas'}>
                {list.areas.map((a) => (
                  <option key={a.id} value={'g' + a.id}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Activities">
                {list.activities
                  .filter((a) => a.status === 'active')
                  .map((a) => (
                    <option key={a.id} value={'a' + a.id}>
                      {a.name}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          <label className="sch-check">
            <input
              type="checkbox"
              checked={!!b.measure}
              onChange={(e) => set({ ...b, measure: e.target.checked })}
            />
            Measure attendance & time
          </label>
        </>
      )}
      <label>
        Objective (optional)
        <input maxLength={500} value={b.task ?? ''} onChange={(e) => set({ ...b, task: e.target.value })} />
      </label>
      <label>
        Location (optional)
        <input
          maxLength={120}
          value={b.location ?? ''}
          onChange={(e) => set({ ...b, location: e.target.value })}
        />
      </label>
    </div>
  );
}
type Draft = {
  mode: 'block' | 'template' | 'apply';
  date: string;
  blocks: Block[];
  entry?: Entry;
  id?: string;
  name: string;
  repeat: number[];
  until: string;
  future: boolean;
  reason: string;
  revision: number;
};
function draft(date: string, revision: number, entry?: Entry): Draft {
  return {
    mode: 'block',
    date: entry?.date ?? date,
    blocks: [entry ? clean(entry.block) : blank()],
    entry,
    name: '',
    repeat: entry?.weekdays ?? [],
    until: entry?.until ?? '',
    future: false,
    reason: '',
    revision,
  };
}
function commands(d: Draft): Command[] {
  const { entry: e, date: day, id, name, blocks, reason, repeat, future } = d,
    block = blocks[0],
    until = d.until || undefined,
    weekdays = repeat.length ? repeat : undefined;
  if (d.mode === 'template') return [{ op: 'template', id, name, blocks }];
  if (d.mode === 'apply') return [{ op: 'apply', id: id!, day, until, weekdays }];
  if (!e) return [{ op: 'create', day, block, until, weekdays }];
  if (future) return [{ op: 'future', day, id: e.id, block, weekdays: repeat, until, reason }];
  return [{ op: 'edit', id: e.id, day: e.day, moveTo: day, block, reason }];
}
function Editor({
  d,
  set,
  catalog,
  run,
  preview,
  busy,
  close,
  history,
  revision,
}: {
  d: Draft;
  set: (d: Draft) => void;
  catalog: Catalog[];
  run: (c: Command[], preview?: boolean) => void;
  preview: Change[] | null;
  busy: boolean;
  close: () => void;
  history: Audit[];
  revision: number;
}) {
  const { entry: e, mode, repeat } = d;
  const update = (p: Partial<Draft>) => set({ ...d, ...p });
  const action = (op: 'skip' | 'cancel' | 'end' | 'checkin' | 'excuse' | 'restore') => {
    if (e) run([{ op, id: e.id, day: op === 'end' ? d.date : e.day, reason: d.reason }]);
  };
  return (
    <form
      className="sch-card sch-editor"
      onSubmit={(ev) => {
        ev.preventDefault();
        run(commands(d), mode === 'apply' && !preview);
      }}
    >
      <fieldset disabled={busy}>
        <div className="sch-row">
          <h2>
            {mode === 'template'
              ? 'Day template'
              : mode === 'apply'
                ? 'Apply ' + d.name
                : e
                  ? 'Manage block'
                  : 'New block'}
          </h2>
          <button type="button" onClick={close}>
            Close
          </button>
        </div>
        {mode === 'template' ? (
          <label>
            Template name
            <input required value={d.name} onChange={(ev) => update({ name: ev.target.value })} />
          </label>
        ) : (
          <>
            {e?.weekdays && (
              <label className="sch-check">
                <input
                  type="checkbox"
                  checked={d.future}
                  onChange={(ev) => update({ future: ev.target.checked, date: e.day })}
                />
                Change this and future occurrences
              </label>
            )}
            <div className="sch-fields">
              <label>
                {d.future ? 'Change from' : 'Date'}
                <input
                  required
                  type="date"
                  min="1900-01-01"
                  max="2199-12-31"
                  value={d.date}
                  onChange={(ev) => update({ date: ev.target.value })}
                />
              </label>
              {(!e || d.future) && (
                <label>
                  {mode === 'apply' ? 'Through (optional)' : 'Repeat'}
                  {mode === 'apply' ? (
                    <input
                      type="date"
                      min="1900-01-01"
                      max="2199-12-31"
                      value={d.until}
                      onChange={(ev) => update({ until: ev.target.value })}
                    />
                  ) : (
                    <select
                      value={repeat.length === 7 ? 'daily' : repeat.length ? 'selected' : 'once'}
                      onChange={(ev) =>
                        update({
                          repeat:
                            ev.target.value === 'daily'
                              ? [1, 2, 3, 4, 5, 6, 7]
                              : ev.target.value === 'selected'
                                ? [weekday(d.date)]
                                : [],
                          until: '',
                        })
                      }
                    >
                      {!e && <option value="once">Once</option>}
                      <option value="daily">Every day</option>
                      <option value="selected">Selected weekdays</option>
                    </select>
                  )}
                </label>
              )}
            </div>
            {(!e || d.future) && (!!repeat.length || mode === 'apply') && (
              <div className="sch-row">
                {mode === 'apply' && <small>All dates unless selected</small>}
                {weekdays.map((w, i) => (
                  <button
                    key={w}
                    type="button"
                    aria-pressed={repeat.includes(i + 1)}
                    onClick={() =>
                      update({
                        repeat: repeat.includes(i + 1)
                          ? repeat.filter((n) => n !== i + 1)
                          : [...repeat, i + 1],
                      })
                    }
                  >
                    {w}
                  </button>
                ))}
                {mode !== 'apply' && (
                  <label>
                    Repeat through (optional)
                    <input
                      type="date"
                      min="1900-01-01"
                      max="2199-12-31"
                      value={d.until}
                      onChange={(ev) => update({ until: ev.target.value })}
                    />
                  </label>
                )}
              </div>
            )}
          </>
        )}
        {mode !== 'apply' &&
          d.blocks.map((b, i) => (
            <div key={i}>
              <Fields
                b={b}
                catalog={catalog}
                set={(next) => update({ blocks: d.blocks.map((v, j) => (j === i ? next : v)) })}
              />
              {d.blocks.length > 1 && (
                <button type="button" onClick={() => update({ blocks: d.blocks.filter((_, j) => i !== j) })}>
                  Remove block
                </button>
              )}
            </div>
          ))}
        {mode === 'template' && (
          <button type="button" onClick={() => update({ blocks: [...d.blocks, blank()] })}>
            Add another block
          </button>
        )}
        {e && (
          <>
            <label>
              Reason (optional)
              <input
                maxLength={300}
                value={d.reason}
                onChange={(ev) => update({ reason: ev.target.value })}
              />
            </label>
            <p>
              Original · {e.day} · {times(e.original.block)} · {e.original.status} ·{' '}
              {elapsed(e.original.actual)}
            </p>
            <details>
              <summary>Dated history</summary>
              {history.map((h, i) => (
                <p key={i}>
                  {stamp(h.created)} · {h.change.op} · {h.change.exception?.day ?? h.change.rule?.day}{' '}
                  {h.change.exception?.moveTo}{' '}
                  {h.change.exception?.block
                    ? times(h.change.exception.block)
                    : h.change.rule
                      ? times(h.change.rule.block)
                      : ''}{' '}
                  {h.change.reason}
                </p>
              ))}
            </details>
            <div className="sch-row">
              {e.measured && !e.checked && !e.disposition && e.outcome !== 'Upcoming' && (
                <button type="button" onClick={() => action('checkin')}>
                  Check in without time
                </button>
              )}
              <button type="button" onClick={() => action('excuse')}>
                Excuse
              </button>
              <button type="button" onClick={() => action(e.weekdays ? 'skip' : 'cancel')}>
                {e.weekdays ? 'Skip once' : 'Cancel block'}
              </button>
              {(e.disposition || e.moved) && (
                <button type="button" onClick={() => action('restore')}>
                  Restore original
                </button>
              )}
              {e.weekdays && (
                <button
                  type="button"
                  onClick={() => {
                    if (confirm('End this series from ' + d.date + '?')) action('end');
                  }}
                >
                  End series from date
                </button>
              )}
            </div>
          </>
        )}
        {preview && (
          <div className="sch-preview">
            <strong>No conflicts · {preview.length} changes</strong>
            {preview.map(
              (c, i) =>
                c.rule && (
                  <p key={i}>
                    {display(c.rule.day)} · {times(c.rule.block)} · {c.rule.block.title}
                  </p>
                ),
            )}
          </div>
        )}
        <div className="sch-row">
          {revision !== d.revision ? (
            <button type="button" onClick={() => update({ revision })}>
              Use latest revision after reviewing changes
            </button>
          ) : (
            <button className="sch-primary">
              {busy
                ? 'Checking…'
                : mode === 'apply'
                  ? preview
                    ? 'Apply schedule'
                    : 'Preview conflicts'
                  : mode === 'template'
                    ? 'Save template'
                    : d.future
                      ? 'Save future series'
                      : 'Save block'}
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
function Calendar({
  readOnly,
  list,
  from,
  now,
  edit,
}: {
  readOnly: boolean;
  list: Entry[];
  from: string;
  now: number;
  edit: (e: Entry, b?: Block, date?: string) => void;
}) {
  const [drag, setDrag] = useState<{ e: Entry; resize: boolean; offset: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current)
      scroller.current.scrollTop =
        Math.max(0, Math.min(8, ...list.map((e) => Number(e.block.start.slice(0, 2)))) - 1) * 60;
  }, [from, list]);
  return (
    <>
      <p className="sch-meta">
        {readOnly
          ? 'Select a block to see its day in Agenda.'
          : 'Select a block to edit. On desktop, drag a block or its lower edge, then review and save.'}
      </p>
      <div className="sch-scroll" ref={scroller}>
        <div className="sch-grid">
          <div>
            <strong>IST</strong>
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="sch-hour">
                {String(h).padStart(2, '0')}:00
              </div>
            ))}
          </div>
          {days(from, shift(from, 6)).map((d) => {
            const start = at(d),
              end = start + DAY;
            return (
              <div key={d}>
                <strong className={d === indiaDay(now) ? 'sch-today' : ''}>{display(d)}</strong>
                <div
                  className="sch-track"
                  onDragOver={(ev) => ev.preventDefault()}
                  onDrop={(ev) => {
                    ev.preventDefault();
                    if (!drag) return;
                    const { e, resize, offset } = drag;
                    const minute = Math.max(
                      0,
                      Math.min(
                        1440,
                        Math.round(
                          (ev.clientY - ev.currentTarget.getBoundingClientRect().top - offset) / 15,
                        ) * 15,
                      ),
                    );
                    const t = start + minute * 60000,
                      a = resize ? e.start : t,
                      b = resize ? t : t + e.planned;
                    setDrag(null);
                    if (b > a && b - a < DAY)
                      edit(
                        e,
                        { ...clean(e.block), start: stamp(a).slice(-5), end: stamp(b).slice(-5) },
                        indiaDay(a),
                      );
                  }}
                >
                  {list
                    .filter((e) => !e.disposition && e.start < end && e.end > start)
                    .map((e) => (
                      <button
                        key={e.id + e.day}
                        className={'sch-event ' + e.block.category}
                        style={{
                          top: (Math.max(start, e.start) - start) / 60000,
                          height: Math.max(12, (Math.min(e.end, end) - Math.max(start, e.start)) / 60000),
                        }}
                        title={times(e.block) + ' ' + e.block.title}
                        onClick={() => edit(e)}
                        draggable={!readOnly}
                        onDragStart={(ev) => {
                          ev.dataTransfer.setData('text/plain', e.id);
                          setDrag({
                            e,
                            resize: ev.target !== ev.currentTarget,
                            offset:
                              ev.target === ev.currentTarget
                                ? ev.clientY -
                                  ev.currentTarget.getBoundingClientRect().top +
                                  Math.max(0, start - e.start) / 60000
                                : 0,
                          });
                        }}
                        onDragEnd={() => setDrag(null)}
                      >
                        {e.block.title}
                        <br />
                        {times(e.block)}
                        {!readOnly && <span draggable />}
                      </button>
                    ))}
                  {start <= now && now < end && <i style={{ top: (now - start) / 60000 }} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
function Report({ s, previous, allowWork }: { allowWork: boolean; s: Summary; previous?: Summary }) {
  return (
    <>
      <div className="sch-metrics">
        {[
          ['Planned', elapsed(s.planned)],
          ['Matched', elapsed(s.actual)],
          ['Outside hours', elapsed(s.outside)],
          ['Time adherence', pct(s.adherence)],
          ['Attendance', pct(s.attendance)],
          ['Avg. delay', elapsed(s.delay)],
        ].map(([k, v]) => (
          <div className="sch-card" key={k}>
            {k}
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <div className="sch-card">
        <h2>
          {s.attended} of {s.closed} ended blocks attended
        </h2>
        <p>
          {s.completed} completed · {s.partial} partial · {s.missed} missed · {s.unknown} indeterminate
        </p>
        <p>
          {s.rescheduled} moved · {s.excused} excused · {s.cancelled} skipped or cancelled
        </p>
        <p>
          Original plan · {elapsed(s.original.planned)} · {pct(s.original.adherence)} adherence ·{' '}
          {s.original.missed} missed {s.original.overlap && '· overlapping originals'}
        </p>
      </div>
      {(allowWork ? [s.personal, s.work] : [s.personal]).map((v, i) => (
        <div className="sch-card" key={i}>
          <h2>{i ? 'Work' : 'Personal learning'}</h2>
          <p>
            {elapsed(v.actual)} matched of {elapsed(v.planned)} planned · {elapsed(v.tracked)} tracked ·{' '}
            {elapsed(v.outside)} outside hours · {pct(v.attendance)} attendance · {pct(v.adherence)} adherence
          </p>
        </div>
      ))}
      <div className="sch-card">
        <h2>Weekly consistency</h2>
        {previous && (
          <p>
            Previous week · {pct(previous.adherence)} time · {pct(previous.attendance)} attended
          </p>
        )}
        {s.weeks.map((w) => (
          <div className="sch-trend" key={w.week}>
            <span>{display(w.week)}</span>
            <meter value={w.adherence ?? 0} min={0} max={1} />
            <span>
              {pct(w.adherence)} time · {pct(w.attendance)} attended
            </span>
          </div>
        ))}
      </div>
      <p className="sch-meta">
        India start dates · Rates use ended, measured blocks only. Matching uses saved active time inside each
        block. Check-ins only count attendance. Outside hours uses actual calendar time outside measured
        windows. A dash means no eligible data or uncertain timing. Weeks include selected dates only.
      </p>
    </>
  );
}
export default function Scheduler(props: Props) {
  const { visible, compact, revision, href } = props;
  const [tab, setTab] = useState('Agenda'),
    [date, setDate] = useState(() => indiaDay(Date.now())),
    [period, setPeriod] = useState('Month'),
    [through, setThrough] = useState(date);
  const [data, setData] = useState<Data>(),
    [templates, setTemplates] = useState<Template[]>([]),
    [history, setHistory] = useState<Audit[]>([]);
  const [d, setDraft] = useState<Draft>(),
    [preview, setPreview] = useState<Change[] | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [tick, refresh] = useState(0);
  const [loading, setLoading] = useState(true),
    [failed, setFailed] = useState(false);
  const lastRequest = useRef<{ key: string; mutation: string } | null>(null);
  const mode = compact ? 'Compact' : tab === 'Insights' ? period : tab;
  const from = mode === 'Week' ? monday(date) : mode === 'Month' ? date.slice(0, 7) + '-01' : date;
  const to =
    mode === 'Week'
      ? shift(from, 6)
      : mode === 'Month'
        ? shift(shift(from, 32).slice(0, 7) + '-01', -1)
        : mode === 'Custom'
          ? through
          : from;
  const editor = useRef<HTMLDivElement>(null);
  const [minute, setMinute] = useState(() => Date.now());
  useEffect(() => {
    if (!visible || compact || tab !== 'Week') return;
    const timer = window.setInterval(() => setMinute(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [visible, compact, tab]);
  useEffect(() => {
    if (!visible) return;
    let alive = true,
      timer: number;
    const update = () => refresh((x) => x + 1);
    async function load() {
      setLoading(true);
      setFailed(false);
      try {
        const result: Data = compact
          ? await call({ view: 'compact' })
          : await pages({ view: tab === 'Insights' ? 'report' : 'agenda', start_date: from, end_date: to });
        const ts = mode === 'Templates' ? await pages<Template>({ view: 'templates' }) : null;
        if (!alive) return;
        if (ts && ts.revision !== result.revision) {
          update();
          return;
        }
        setData(result);
        if (ts) setTemplates(ts.items);
        const boundary = Math.min(
          result.current?.end ?? Infinity,
          result.next?.start ?? Infinity,
          at(shift(indiaDay(result.now), 1)),
        );
        timer = window.setTimeout(update, Math.max(500, boundary - result.now + 200));
      } catch (e) {
        if (alive) {
          setError(String(e));
          setFailed(true);
        }
      } finally {
        if (alive) setLoading(false);
      }
    }
    // Coalesce initial session snapshots and rapid date navigation.
    const pending = window.setTimeout(load, 60);
    return () => {
      clearTimeout(pending);
      alive = false;
      clearTimeout(timer);
    };
  }, [visible, compact, mode, from, to, tick, revision, tab]);
  if (!visible) return null;
  const retry = () => {
    setError('');
    refresh((x) => x + 1);
  };
  if (!data || (!compact && !data.items))
    return compact ? null : (
      <div className="sch">
        {error || 'Loading schedule…'} {error && <button onClick={retry}>Retry</button>}
      </div>
    );
  const { current, next, catalog, items, now } = data;
  if (compact)
    return failed || (!current && !next) ? null : (
      <section className="sch sch-compact">
        {[current, next].map(
          (s, i) =>
            s && (
              <div key={i}>
                <small>
                  {i ? 'Next' : 'Now'} · {labels[s.block.category]}{' '}
                  {s.date !== indiaDay(now) && display(s.date)}
                </small>
                <strong>
                  {s.block.title} · {times(s.block)}
                </strong>
                {!props.readOnly && (!i || !current) && <Start slot={s} controls={props} catalog={catalog} />}
              </div>
            ),
        )}
        <a href={href}>Open Scheduler</a>
      </section>
    );
  const set = (draft?: Draft) => {
    setDraft(draft);
    setPreview(null);
    setError('');
    setNotice('');
  };
  const open = (draft: Draft) => {
    set(draft);
    setHistory([]);
    requestAnimationFrame(() => editor.current?.scrollIntoView({ block: 'start' }));
    if (draft.entry)
      void pages<Audit>({ view: 'history', id: draft.entry.id })
        .then((r) =>
          setHistory(
            r.items.filter((item) => item.change.rule || item.change.exception?.day === draft.entry?.day),
          ),
        )
        .catch((e) => setError(String(e)));
  };
  const edit = (e: Entry, b?: Block, day?: string) =>
    open({ ...draft(date, data.revision, e), ...(b && day ? { blocks: [b], date: day } : {}) });
  async function run(commands: Command[], validate = false) {
    if (busy || !data) return;
    if (d && d.revision !== data.revision) {
      setError('Review the latest changes before using this draft.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    const revision = d?.revision ?? data.revision,
      key = JSON.stringify({ commands, revision });
    if (lastRequest.current?.key !== key) lastRequest.current = { key, mutation: crypto.randomUUID() };
    try {
      const result = await call(
        { commands, revision, mutation: lastRequest.current.mutation },
        validate ? 'preview_schedule' : 'change_schedule',
      );
      if (validate) {
        setPreview(result.changes);
        return;
      }
      lastRequest.current = null;
      if (d && d.mode !== 'template') {
        setDate(d.date);
        setTab('Agenda');
      }
      set();
      setNotice('Saved · revision ' + result.revision);
      retry();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    try {
      const [definitions, templates, history, results] = await Promise.all([
        pages({ view: 'definitions' }),
        pages<Template>({ view: 'templates' }),
        pages<Audit>({ view: 'history' }),
        pages({ start_date: from, end_date: to }),
      ]);
      if ([definitions, templates, history].some((x) => x.revision !== results.revision))
        throw new Error('Schedule changed. Retry export.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              { definitions: definitions.items, templates: templates.items, history: history.items, results },
              null,
              2,
            ),
          ],
          { type: 'application/json' },
        ),
      );
      a.download = 'schedule-' + from + '-' + to + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      setError(String(e));
    }
  }
  const navigate = (n: number) =>
    setDate(
      mode === 'Month'
        ? shift(from, n > 0 ? 32 : -1).slice(0, 7) + '-01'
        : shift(date, mode === 'Week' ? n * 7 : n),
    );
  return (
    <section className="sch">
      <div className="sch-row sch-header">
        <div>
          <h1>Scheduler</h1>
          <small>
            India time ·{' '}
            {props.readOnly ? (props.allowWork ? 'Personal & Work' : 'Personal') : 'Personal, Work & General'}
          </small>
        </div>
        {!props.readOnly && (
          <button
            className="sch-primary"
            disabled={!!d || busy}
            onClick={() =>
              open({ ...draft(date, data.revision), mode: tab === 'Templates' ? 'template' : 'block' })
            }
          >
            <Plus size={17} />
            {tab === 'Templates' ? 'New template' : 'New block'}
          </button>
        )}
      </div>
      <div className="sch-row">
        <div className="sch-tabs">
          {['Agenda', 'Week', 'Templates', 'Insights']
            .filter((t) => !props.readOnly || t !== 'Templates')
            .map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                onClick={() => {
                  setTab(t);
                  setNotice('');
                  setError('');
                }}
              >
                {t}
              </button>
            ))}
        </div>
        <button aria-label="Refresh schedule" onClick={retry}>
          <RefreshCw size={16} />
        </button>
      </div>
      <div ref={editor}>
        {d && (
          <Editor
            d={d}
            set={set}
            catalog={catalog}
            run={run}
            preview={preview}
            busy={busy}
            close={() => set()}
            history={history}
            revision={data.revision}
          />
        )}
      </div>
      {error && (
        <p role="alert">
          {error} <button onClick={retry}>Refresh</button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {tab === 'Insights' && (
        <div className="sch-row">
          <select
            aria-label="Report period"
            value={period}
            onChange={(ev) => {
              setPeriod(ev.target.value);
              setThrough(date);
            }}
          >
            {['Day', 'Week', 'Month', 'Custom'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          {!props.readOnly && <button onClick={download}>Export Scheduler JSON</button>}
        </div>
      )}
      {tab !== 'Templates' && (
        <div className="sch-row sch-dates">
          {mode !== 'Custom' && (
            <button aria-label="Previous period" onClick={() => navigate(-1)}>
              <ChevronLeft size={17} />
            </button>
          )}
          <input
            aria-label="Schedule date"
            type="date"
            min="1900-01-01"
            max="2199-12-31"
            value={date}
            onChange={(ev) => {
              if (ev.target.value && ev.target.validity.valid) {
                setError('');
                setDate(ev.target.value);
              }
            }}
          />
          {mode === 'Custom' ? (
            <input
              aria-label="Through"
              type="date"
              min="1900-01-01"
              max="2199-12-31"
              value={through}
              onChange={(ev) => {
                if (ev.target.value && ev.target.validity.valid) {
                  setError('');
                  setThrough(ev.target.value);
                }
              }}
            />
          ) : (
            <button aria-label="Next period" onClick={() => navigate(1)}>
              <ChevronRight size={17} />
            </button>
          )}
          <button onClick={() => setDate(indiaDay(now))}>Today</button>
          <strong>
            {display(from)}
            {to !== from && ' – ' + display(to)}
          </strong>
        </div>
      )}
      {failed ? (
        <p>Refresh to load the selected dates.</p>
      ) : loading ? (
        <p>Updating…</p>
      ) : tab === 'Templates' ? (
        <>
          {!templates.length && <p>Create a reusable day, then preview it on dates you choose.</p>}
          {templates.map((t) => (
            <article className="sch-card" key={t.id}>
              <h2>
                {t.name}
                {t.archived ? ' · Archived' : ''}
              </h2>
              {t.blocks.map((b, i) => (
                <p key={i}>
                  {times(b)} · {b.title}
                </p>
              ))}
              {!t.archived && (
                <div className="sch-row">
                  {(['Apply', 'Edit', 'Duplicate', 'Archive'] as const).map((a) => (
                    <button
                      disabled={busy || !!d}
                      key={a}
                      onClick={() =>
                        a === 'Archive'
                          ? run([{ op: 'archive', id: t.id }])
                          : open({
                              ...draft(date, data.revision),
                              mode: a === 'Apply' ? 'apply' : 'template',
                              name: t.name + (a === 'Duplicate' ? ' copy' : ''),
                              id: a === 'Duplicate' ? undefined : t.id,
                              blocks: t.blocks.map(clean),
                            })
                      }
                    >
                      {a}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
        </>
      ) : tab === 'Insights' ? (
        <Report allowWork={props.allowWork} s={data.summary} previous={data.previous} />
      ) : tab === 'Week' ? (
        <Calendar
          readOnly={props.readOnly}
          list={items}
          from={from}
          now={Math.max(now, minute)}
          edit={
            props.readOnly
              ? (e) => {
                  setDate(e.date);
                  setTab('Agenda');
                }
              : edit
          }
        />
      ) : (
        <>
          {!items.length && (
            <div className="sch-card sch-empty">
              <CalendarDays size={32} />
              <h2>No blocks planned</h2>
              {!props.readOnly && <p>Add a block or apply a day from Templates.</p>}
            </div>
          )}
          {items.map((e) => {
            const b = e.block,
              away = e.end <= at(date) || e.start >= at(date) + DAY;
            return (
              <article
                data-live={!e.disposition && e.outcome === 'In progress'}
                className={'sch-card sch-entry ' + b.category}
                key={e.id + e.day}
              >
                <div>
                  <strong>{times(away ? e.original.block : b)}</strong>
                  <small>{duration(e.planned)} planned</small>
                </div>
                <div>
                  <small>
                    {labels[b.category]}
                    {b.label && ' · ' + b.label}
                    {e.weekdays && ' · Repeats'}
                  </small>
                  <h2>{b.title}</h2>
                  {(b.task || b.location) && <p>{[b.task, b.location].filter(Boolean).join(' · ')}</p>}
                  <p>
                    {e.status}
                    {e.moved &&
                      ' · ' +
                        e.outcome +
                        ' · ' +
                        (away ? 'Moved to ' + stamp(e.start) : 'Originally ' + stamp(e.original.start))}
                  </p>
                  {e.measured && !e.disposition && e.outcome !== 'Upcoming' && (
                    <small>
                      {e.uncertain
                        ? 'Timing uncertain'
                        : elapsed(e.actual) + ' matched · ' + pct(e.adherence)}
                      {e.attended ? ' · Attended' : e.attended === false ? ' · Absent' : ''}
                      {e.delay !== null && ' · Delay ' + duration(e.delay)}
                    </small>
                  )}
                  {e.reason && <p>{e.reason}</p>}
                </div>
                {!props.readOnly && (
                  <div className="sch-row">
                    {!away && !e.disposition && e.end > now && (
                      <Start slot={e} controls={props} catalog={catalog} />
                    )}
                    <button disabled={!!d || busy} onClick={() => edit(e)}>
                      Manage
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
