# Architecture and data rules

## Personal and Work

`app/workspace-shell.tsx` keeps both stopwatch views mounted for an owner or a
viewer explicitly granted Work access. The URL identifies the workspace and page and accepts the older
Personal bookmarks. Browser preferences remember the last selection and page
per workspace. Each timer queue and recovery draft uses its own storage key.
The cross-workspace controls call the original queue, so pending commands,
timestamps and notes stay attached to the original session.

`lib/log-access.ts` resolves the authenticated account before choosing an
internal storage key. Personal uses its existing owner key and Work uses a
reserved `work:` prefix on that key. Verified user IDs and configured sharing
targets cannot use the reserved prefix. The browser API and MCP default to
Personal. A separate verified viewer email can read Work with the same read-only
gate. Goals continue to use Personal. The browser's page tools remain Personal.

Both keys use the same existing D1 tables. There is no database migration,
record rewrite, or change to saved identifiers. Work starts with zero default
activities and uses the existing grouping table for optional projects, including
its reserved No project row. The timer's conditional insert checks both keys
in the same database statement, so two simultaneous starts cannot both commit.
Only completed sessions contribute to reports, assigned to their existing
India start date. Personal CSV keeps its six columns. Work CSV includes the
project and session ID and exports all saved Work sessions regardless of filters.
Before a future production code rollback, settle any open Work timer. Older
versions can still read their Personal records but cannot control a Work timer.

## Responsibilities

| Responsibility | Owning source |
|---|---|
| Resolve owner/mentor identity | `app/page.tsx`, `app/log-access.ts`, `lib/log-access.ts` |
| Timer, navigation, activity dialog, History | `app/stopwatch.tsx` |
| Goals UI, presets and exact progress calculation | `app/learning-goals.tsx`, `lib/goals.ts` |
| Goal persistence and authorized API | `lib/goals-store.ts`, `lib/goals-api.ts`, `app/api/goals/route.ts` |
| Immediate timer state, queued saves, retries/conflicts | `lib/instant-timer.ts` |
| Totals grouping, refresh and notices | `app/learning-totals.tsx` |
| Shared filter controls and predicates | `app/learning-filters.tsx`, `lib/learning-filters.ts` |
| Area management dialog view | `app/area-manager.tsx` |
| Activity validation, stable references, lifecycle | `lib/courses.ts`, `lib/courses-api.ts` |
| Area validation and atomic reassignment | `lib/learning-areas.ts`, `lib/areas-api.ts` |
| Session reads/mutations and totals | `lib/session-api.ts`, `lib/totals-api.ts`, `lib/learning-totals.ts` |
| Shared types, dates, durations, CSV | `lib/stopwatch.ts` |
| MCP reads and owner goal writes | `app/mcp/route.ts`, `lib/learning-mcp.ts` |
| Schema, ordered changes, local migration runner | `db/schema.ts`, `drizzle/`, `scripts/migrate-learning-areas.mjs` |
| Appearance and responsiveness | `app/globals.css`, `app/theme-toggle.tsx`, `lib/theme.ts` |

## Save/read flow

The mounted timer records click times and immediately updates its display.
InstantTimer queues operations with retry IDs. The server resolves the authorized
owner, rejects mentor writes and validates activity state, timing, note length,
origin and versions. D1 persists sessions; completed totals exclude running/paused
records and paused time. Conflicts refresh saved state; failed saves remain explicit.

Reads return current activity metadata with sessions/areas. History and Totals use
the same matching rules. CSV deliberately receives the full saved-session list.
The main hash-navigation screens stay mounted, preserving timer and form state.

## Stable identities and compatibility

- `courses` remains the activity table for compatibility. Existing IDs are preserved.
  Original built-in client IDs stay the three UUIDs; `recordId` identifies their
  owner-specific stored row (`builtin UUID:owner`).
- `learning_areas` uses owner + stable ID as its key and owner-scoped normalized
  unique names. Rename updates the name/revision, not identity.
- Activity area/type/status are independent current metadata. Revision detects
  stale activity writes. Area moves never rewrite session timing or notes.
- `sessions.activity_id` is the stable association. Existing names remain for old
  clients and CSV. Activity renames retain existing atomic name/version handling.
- Reads prefer stable IDs; null references support old in-flight timer snapshots
  through name fallback. Unknown history stays visible in Unassigned.

Migration materializes previously virtual built-ins for existing owners without
overwriting overrides, valid types or lifecycle states. Both existing and new accounts initialize
on authorized writes, never reads or mentor access. Reserved Unassigned marks initialization so removed
starting areas are not recreated. New UI activities require an area; older clients
omitting it remain compatible through Unassigned. Retained unknown activity names
are represented as deleted records and cannot silently become stopwatch choices.

## Reporting and area deletion

Areas answer what subject; types answer how; activities name the actual task.
Reports use current classifications across all dates. Filters combine with AND;
activities narrow by area/type. An invalidated activity filter clears with an
explanation. Totals default to Learning Area and keep status splits inside groups.
Sum raw milliseconds before formatting. Inactive history remains in overall sums.

Occupied area deletion requires another non-system destination. The service
rechecks revision, destination, membership and open timers, then moves all members
and deletes only the label in one D1 batch transaction. Archived/deleted statuses
and complete sessions remain intact. Empty areas also require confirmation.
Archived activities can change area without restoration; other editing restrictions
remain. Activity history deletion is a separate flow.

## Goals

Migration 0006 creates only learning_goals. It does not alter existing tables,
backfill sessions or create example goals. Its composite owner/id key isolates
records per account. Each row stores name, inclusive start/end days, target in
whole-minute milliseconds, a JSON scope, revision counter, creation/update times
and a JSON array of meaningful goal edits. Scopes are all learning, area IDs, or
one stable public activity ID; owner-specific built-ins resolve through recordId.
There is no stored progress total, scheduled job, recurring goal or session ledger.

GET /api/goals resolves the authorized learner, reads definitions/current metadata
and completed sessions within the goals' combined date range. goalProgress maps
stable activity references (legacy null references fall back to names), matches
saved session.day inclusively, sums raw elapsed_ms per goal and returns results.
Paused/running sessions never count, even if the timer's optimistic local state
already shows stopped. Goals refresh after successful session saves, not local
stopwatch clicks. Independent overlapping goals never multiply saved session rows.
A per-request activity map avoids scanning the activity list for every session.

Current/upcoming/past is derived from today's India date. Past results use the
same current-classification calculation as all other goals: later session edits,
history deletion or activity reassignment update their results. Display rounding
never changes matching, completion checks or stored durations. Labels follow
renames; archive/retained deletion keep stable IDs and contributions.

POST /api/goals shares the owner/mentor write gate and origin checks. Validation
rejects invalid/reversed dates, empty selections, missing/foreign references,
non-positive or fractional-minute targets. Goal IDs and scope references are
server-validated. A guarded INSERT/UPDATE rechecks reference existence; updates
and deletes require the loaded revision so outdated forms cannot overwrite changes.
Edits append dated before/after field descriptions in the same UPDATE; no-op edits
do not produce history. Descriptions preserve old labels without keeping session
snapshots. Creating with the same ID/definition is retry-safe. Failed requests
preserve form input and instruct refresh before retrying ambiguous writes.

Area deletion first names referencing goals and blocks deletion, even for empty
areas and past goals. Its atomic membership-move/delete batch also guards against
concurrently created/edited goal references. Users edit goal scopes explicitly
before removal; automatic scope expansion to a destination area was rejected.
Other goals and every session survive goal deletion. Goal JSON backup exports
settings/history and derived results with a result timestamp; it is separate from
session CSV and does not implement import. The MCP goal reader reuses readGoals,
goalPeriod and scopeDescription, keeping saved results and current labels aligned
with the website rather than maintaining another progress calculation.

For a fresh isolated preview only, build to generate dist/server/wrangler.json,
apply earlier migrations as described in README, then apply the pending Goals
migration from that preview root:

    rtk proxy node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0006_learning_goals.sql

This changes only the named preview's local D1 database: --local prevents a remote
operation, --config identifies preview bindings, --persist-to selects preview
state and --file supplies the schema SQL. Expect a successful CREATE TABLE; verify
the Goals view can save and reload a synthetic goal. Apply once after checking the
local schema; do not replay an already-applied CREATE TABLE. Before a later approved
production release, take/verify a private backup and compare existing fields,
counts and exact durations. Sites will apply 0006 before uploading the Worker.

## Permissions and MCP

Sites supplies trusted identity headers. getLogAccess resolves the user's own
records or an explicit learner grant. All queries use that owner; no request may
choose an owner. withLogWriteAccess rejects mentor writes before database access.
UI hiding supplements these server checks. Origin/input checks cover area writes.

Mentor settings remain Sites secrets only: LEARNING_SHARED_OWNER_ID (the existing
learner Site-scoped ID), LEARNING_SHARED_VIEWER_EMAIL (one email or a comma-separated list of exact reader
addresses) and LEARNING_SHARED_OWNER_NAME. Set LEARNING_SHARED_WORK_VIEWER_EMAIL
to the one approved viewer's exact signed-in email to add Work reads. The same
viewer must be in the existing reader list and have Site access. Other shared
viewers retain Personal access only. This setting does not grant any write access.
No records are copied. Authorized revocation removes the Site invitation and
sharing configuration; already exported records cannot be retracted. Plugin
installation in another account is separate from Site access.

MCP discovery exposes no private records. Authenticated shared viewers discover
only the six read tools. Any direct write call still returns 403.
`get_stopwatch` reads the live saved timer state and today's activity totals.
Stopwatch, sessions, activities, areas and totals accept `workspace: "work"`
for an approved account. Work areas are returned as projects. Goals are Personal.
Session filters apply before the 500-row page limit and retain the existing today
default. Inclusive start_date/end_date and all_dates=true are alternative date
modes. next_offset permits complete history retrieval; totals_scope=page prevents
confusing a page total with a complete report. Offset paging is not a frozen
snapshot: callers must restart/reconcile IDs if records change while paging.
Area name/ID resolution is owner-scoped. All-time activity/area summaries include
preserved inactive history. Additive metadata retains older response fields.

get_learning_goals derives current/upcoming/past and the website's target-reached,
period-complete, upcoming or in-progress status at the returned as_of timestamp.
It includes exact saved progress, scope IDs/current descriptions and dated
before/after definition history. get_learning_totals reuses learningTotals and
filterSessions for complete reports, all three groupings and status splits.
Its in_progress_sessions ignores report dates (while respecting classification
filters), so a saved overnight timer remains visible. Neither reader initializes
areas, writes data, accepts an owner override or bypasses getLogAccess.

Saved session and goal data cover the existing CSV/JSON exports. Browser-only
theme, unsaved drafts and recovery journals cannot be read by the server. Deleted
records cannot be reconstructed. Publishing refreshes the existing Sites plugin's
tool catalogue; the mentor must still connect their own authorized account.

The three MCP goal writers call writeGoal with the resolved authenticated owner.
They reject shared viewers before database access, reject unknown arguments/owner
overrides, and retain the existing origin, definition, reference and revision checks.
Creation uses a caller-generated stable UUID for safe retries. Edits supply a complete
definition and loaded revision; deletion needs ID/revision and preserves sessions.
Responses acknowledge a successful write independently of progress reads. Ambiguous
failures instruct callers to read goals before retrying. Write annotations explicitly
mark modification/deletion; shared viewer permissions do not depend on annotations.
The later Scheduler tools are described below. Other records remain read-only through MCP. Goal writes required no migration or dependency changes.

## Migration safety

SQL 0005 is a schema-only ordered migration, applied by Sites before Worker upload.
It adds nullable references and constant-default revision fields without changing
original records. Applied migration history is immutable. Inspect live schema after
failed publication before retrying.

The separate `lib/learning-area-backfill.ts` contains owner-scoped data statements.
`ensureAreas` runs them in one D1 transaction on the first authorized write; the
reserved Unassigned marker is written last. Every statement checks that marker, so
concurrent initialization and retries cannot overwrite assignments or recreate areas.
Mentor and ordinary reads never run it. The local backup-first runner uses the same
statements after applying a missing schema migration.

Mapping recognizes built-in IDs after renaming and the requested starting names.
Existing types/statuses are preserved. Unknown history is retained under Unassigned.
Do not infer classifications from notes.

Keep complete backups and checksums outside Git. Verify restoration and rehearse
backfill privately; compare pre/post original fields, counts and exact durations.
Sites offers bounded table reads but no native restore tool in this connector. A
verified logical backup is separate from [D1 native recovery](https://developers.cloudflare.com/d1/reference/time-travel/);
never claim a native recovery bookmark exists without checking it. Schema changes
are additive, so the previous Worker remains compatible if a code rollback is needed.

## Tooling lesson

iCloud placeholders can block a compiler in a dependency read without an error.
Confirm the file-read problem before changing app logic. Verification used resident
source plus the local changes and a frozen install of existing dependencies outside
iCloud. Keep tests strict. The older starter pnpm shell installer also assumes
Linux tools; portable setup uses direct frozen pnpm, not extra GNU installations.

## Reliability repair (Version 18)

The page passes only the authenticated writable owner's ID as the recovery namespace.
InstantTimer persists its pending commands and the necessary confirmed session rows
before sending; promises are never serialized. A browser lock held for the tab's
lifetime prevents a second tab adopting its journal. Reload/new-tab recovery chooses
an unlocked owner journal and replays original IDs/times. A stale version or expired
unsent timestamp preserves the draft for review rather than abandoning the queue.
Explicit conflict review saves a separate local copy before loading server state.
Browser data remains on the user's device; no recovery payload is logged.

response_mode=ack is opt-in on browser write requests. Session acknowledgements
contain saved/id/operation_id/session/now; deletion returns session=null. Mutations
use RETURNING so confirmation does not require a subsequent SELECT. Already-applied
operations can read the affected row. Existing clients retain full-snapshot responses.
Goal/activity/area acknowledgements return saved and affected identifiers, followed
by independent reads. Post-save report errors must not imply that a write failed.

The shared boundedFetch supplies read/write deadlines, composed with caller abort
signals. A browser abort says nothing about whether the database committed. Timer
retries reuse operation IDs; other management actions remain explicit. Hidden
report effects do not fetch; request controllers coalesce simultaneous focus events.
Browser journals are not a substitute for server backups or missing-history repair.
## Scheduler V1

See [Scheduler](scheduler.md) for commands, UI, calculation examples and limits.
This section supersedes earlier screen counts and MCP write restrictions for
owner scheduling only.

1. The existing server identity resolver checks the configured shared owner ID.
   Missing owner configuration disables hosted scheduling. Only the portable
   development identity is allowed as a local fallback. Both HTTP and MCP permit shared
   viewers to read agenda, compact and report views only. Filter rules and
   exceptions before computing reports or current/next. Private replacements
   suppress the original occurrence. Personal-only reads omit Work sources.
   Viewer responses omit task, location, reasons and catalogs, and use a
   constant revision to avoid revealing unrelated edits. Discovery without
   identity contains schemas only. Work keys are derived on the server.
2. `app/scheduler.tsx` loads independently of the running timer. A registered
   start callback in each mounted Stopwatch calls its existing command queue.
   The existing conditional insert checks both workspaces. Schedule reads refresh
   on navigation, session snapshots, saves, explicit refresh and time boundaries.
   The calendar clock updates locally. Drafts survive recoverable errors while
   mounted. A reload loses a schedule draft. Timer recovery remains separate.
3. `lib/schedule.ts` defines strict input schemas, validation and recurrence.
   A rule is one day or a weekly pattern with an optional inclusive end. Exceptions
   use the original rule ID and date. A future change closes the old rule at an
   exclusive boundary and creates another. Conflict checks compare changed
   rules against other patterns on the same day and adjacent days, advancing
   by weeks through overridden dates. Ongoing rules need no future rows.
4. `lib/schedule-store.ts` reads an owner's ordered change log and reconstructs
   current rules, exceptions and templates. A unique owner/revision key serializes
   saves. Each accepted batch is one insert containing the resulting changes.
   A unique owner/mutation key and request digest handle retries. Dated prior
   records remain intact. Reads replay the owner's log, so cost grows with edit
   history. Consider checkpoints if a large history causes measurable latency.
5. Both transports use this service. The server checks current references and stores
   names at selection time. Later renames preserve IDs. Archived and retained deleted
   sessions can match, while unavailable activities cannot start. Area/project
   membership uses current classifications like Goals. Moving members can change
   historical results. A deleted area keeps its label and does not expand to all
   activities. Resolve invalid scopes before reusing them. Catalog changes are
   independent of schedule revisions. A simultaneous removal can leave a stale
   reference, which must be reselected.
6. `lib/session-api.ts` initializes new timer intervals with an empty array.
   Pause and running Stop append the active span inside the same version-checked
   update. Stop while paused adds nothing. SQL NULL denotes legacy or manual
   records. Only an exact duration equal to the entire span can then be located.
   An isolated legacy record wholly inside a window can contribute its saved
   duration without locating individual active stretches or calculating delay.
   A duration correction invalidates interval evidence with JSON null. Invalid
   or incomplete interval evidence is treated conservatively. No synthetic
   intervals are backfilled. `lib/schedule-report.ts` matches only stopped rows,
   clips and unions active spans, and derives results afresh. Schedule changes
   never write to goals, sessions, activities or areas.

### Release and rollback

Migration 0007 is schema-only. It creates schedule_changes with a primary key
and retry index and adds nullable sessions.intervals. Apply once in migration
order after 0006. No seed, initialization write or historical conversion.
For a fresh isolated preview follow the earlier local D1 procedure with the
0007 file after 0006. Do not replay ALTER TABLE on an existing database.

Before authorized publication, confirm project, audience, shared owner configuration
and source baseline. Back up all tables privately, verify a restore and compare
counts, original fields and exact elapsed milliseconds per workspace. Settle open
timers if possible. Package only the tested commit. Confirm migration state even
if deployment fails, because schema changes may precede Worker activation. Verify
old fields, identities, totals, schedule schema, read-only grants and plugin discovery.
Avoid production test writes. Roll back by redeploying the prior compatible Worker
with the same audience, leaving additive storage intact. During rollback earlier
code cannot record interval details. Settle timers before switching versions and
revalidate evidence after returning. Never erase the journal to roll back code.
