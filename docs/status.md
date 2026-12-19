# Shared Scheduler reads · local only

Version 24 shipped Scheduler V1 at 8f9264d. This follow-up grants existing viewers
read-only Agenda, Week, Insights and current/next, including get_schedule.
Personal-only and combined viewers passed isolated Brave QA at 1440 and 390 px.
Both roles were denied direct writes and previews. General and private details
were hidden. TypeScript, 83 tests and production build passed. No migration.
Pending release approval. Actual recipient accounts were not used.

---

# Scheduler V1 · local release candidate · 18 December 2026

Branch `codex/scheduler-v1` started at 06070b1, matching GitHub HEAD and
the successfully deployed Site Version 23 at inspection. The live Site used
custom access, DB and the existing MCP connection. Its four application tables
were confirmed by metadata only. No production row reads or writes were needed.
No GitHub push, Site source upload, access change, backup or deployment.

[Usage, calculation rules and MCP](scheduler.md) · [Architecture and rollback](architecture.md#scheduler-v1)

- New owner-only Agenda, Week, Templates and Insights. Start reuses the two
  mounted workspaces and the single existing timer. General is always unmeasured.
- Schema-only 0007 adds the schedule change journal and nullable timer evidence.
  No application dependencies, credentials or user-specific schedules added.
- Local TypeScript and all 82 tests passed on Node 22.20.0. The production build
  passed. Targeted ESLint passed on the new Scheduler modules and tests. Prior
  project-wide lint issues outside this scope remain separate.
- In-memory SQLite rehearsal populated all four pre-0007 tables, compared every
  prior field including exact elapsed time and checked integrity. A fresh local
  D1 preview applied migrations 0000–0007 and used the synthetic sign-in only.
- Local HTTP and MCP returned identical agenda, weekly report, template and history
  items and summary data. Preview left the revision unchanged. Unauthenticated
  requests, unknown owner fields and a foreign origin were rejected. Automated
  tests covered viewer rejection, atomic bulk saves, stale and duplicate requests,
  reference changes, recurrence, overnight dates, legacy uncertainty and corrections.

- Local D1 MCP also exercised preview, create, an identical retry and an atomic
  edit/check-in/excuse batch. That check found a missed partial count for moved
  blocks. Summary counts now use the revised outcome separately from movement.
  The original and a fresh synthetic range passed through HTTP and MCP after repair.
- Delegated Brave checks used synthetic data in 1440 × 900 and 390 × 844 viewports.
  Agenda and Week were captured in both themes with no page-width overflow. Personal
  Start, Pause, Resume, Stop & save yielded 19 seconds displayed in the agenda,
  History and Totals. The CSV retained the standard six columns. Goals opened.
  Created a Work activity, started a Work block, verified paused blocking and saved.
  Tested General, a repeating block with a skipped occurrence, conflict rejection,
  template creation, preview and application. Local screenshots and test downloads
  stay under ignored review-artifacts, outside Git.
- Brave saved a Work block drag from 11:00–12:00 to 10:30–11:30, resized it to
  10:30–11:45 and confirmed persistence after refresh. The screenshots precede
  that edit. Work CSV and Scheduler JSON downloads contained the expected
  synthetic data. Custom Insights confirmed one partial, one moved, one excused,
  two original misses and zero matched time for the corrected March test case.

## Before release

Obtain explicit approval for a tested release. Verify the existing owner ID
configuration, audience and current branch, then create a private verified backup
outside Git. Follow AGENTS.md and the Sites workflow for that commit. Compare
preserved data before and after migration, verify existing mentor restrictions
and confirm all three tools are discoverable and callable in the connected plugin.
Local discovery does not prove hosted plugin refresh or recipient authorization.

Known limits include 366-day queries, 100 changes per batch, owner-wide revision
conflicts, in-memory draft recovery while mounted, and full change-log replay on
read. Very short Week blocks use Agenda for details. Classification changes can
regroup historical adherence. Missing timings can suppress rates. No calendar
sync, reminders or new background jobs. See the usage guide for the exact rules.

---

# Split view and timer dial · 12 December 2026

Personal and Work share neutral light and dark themes. Desktop uses a single
activity list with saved time beside the dial. At 760px and below, the activity
menu uses the same selection and disabled states. Today expands for details.
No schema, timing, permission, API or export changes. Version 22 is the
pre-redesign baseline.

## Earlier Personal and Work review

Phase 1 implements the approved header switch and Work summary on the local
development branch. Work has optional projects, a daily log, manual entry,
history, totals and a Work CSV. The browser keeps the timer in its original
workspace, including when paused or saved from the other workspace.

Personal remains the default for existing APIs and MCP. The database uses the
existing tables and identifiers. No schema migration, production data access
or publication was needed for local verification.

Local verification passed with Node 22.20.0: TypeScript, 63 tests, production
build, and Brave journeys with synthetic records in both workspaces. The
browser checks covered cross-workspace timer control, private Work history
and totals, CSV contents, unchanged Personal goal progress, reload, keyboard
navigation, and phone widths in both themes. Repository-wide lint still
reports pre-existing React hook diagnostics. No new lint diagnostics were added.

The follow-up adds an explicit read-only grant for Karan to see both
workspaces in the browser and through MCP. It includes a dedicated stopwatch
read and rejects direct viewer writes. The production grant and tool catalog
await approval of a hosted release.

---

# Owner goal writes through MCP — 23 November 2026

Adds create_learning_goal, update_learning_goal and delete_learning_goal for the
writable owner through the existing goal service. Shared viewers remain read-only;
other MCP records remain read-only. Complete definitions, stable create UUIDs and
latest edit/delete revisions preserve website validation, history and safe retries.
No migrations, dependencies or sharing changes.

TypeScript and all 61 tests pass; production build passes. Delegated native Brave
QA passed with synthetic local records: create/read progress, target/name update and
edit history, stale revision rejection, viewer UI/HTTP403 write restrictions, deletion,
and preservation of the 25-minute session in History and Learning Totals. Optional
separate website create/edit was not repeated; automated goal API tests still pass.
A two-pass production logical backup matched all fields and restored exactly to
SQLite with integrity_check=ok before publication. No production QA writes.
Release results and private backup are stored outside Git in the Developer folder.

Current source belongs in Developer/learning-stopwatch/.sites-checkout, outside the
Documents workspace. The Documents checkout had dataless source files and stalled
on reads. Preserve that original copy; use the Developer checkout for future work.
Use Brave for browser testing, including native app control when its browser
extension connection is unavailable. This preference is also saved in user memory.

---

# Complete MCP read coverage is live — Version 19

19 November 2026. User-authorized publication completed as Sites Version 19.
Runtime source: 5fc7cda631d6913fcda553d02b23ccfc43d60289. Deployment
appgdep_6aff1194b1548191af1241e990da27d7 succeeded with MCP.
The release adds get_learning_goals (definitions,
all periods/statuses, exact progress, labels, timestamps and full edit history) and
get_learning_totals (all-time/range reports, three groupings, filters, inactive
splits and saved current timers across dates). Session reads now support inclusive
ranges, full history and next_offset beyond the existing 500-row page size.
Existing daily defaults, response fields and owner/mentor rules are preserved.
Browser-only drafts/preferences and actually deleted records remain unavailable.
No new dependencies, schema migrations, access grants or MCP writes.

Two fresh read-only backup passes matched. The private JSON checksum and complete
SQLite restore passed integrity_check. Post-release full-field reads matched all
63 sessions, 7 activities, 5 areas and 1 goal, totaling 95,576,802 saved milliseconds;
no open timers were present. Existing Site audience and mentor settings were
preserved. Backup: sibling local-backups/2026-11-19/mcp-release/.
The live native session reader accepted all_dates=true and returned all 63 rows.
Live activity/area reads passed. The current and retained stopwatch assets returned
HTTP 200 with exact packaged hashes. This chat retains the pre-release three-tool
catalogue, so new goal/report tool calls were verified locally rather than through
this chat after deployment. A fresh chat may be needed to discover the new tools.
Release evidence is beside VERIFICATION.md as RELEASE.json and LIVE-ASSETS.json.

Verification: TypeScript, all 58 automated tests and an isolated production build
pass. New checks cover goal/UI service parity, mentor ownership/read-only behavior,
precise totals, retained inactive history, overnight timers, malformed arguments
and complete pagination. Delegated synthetic Chrome browser QA passed: goal
periods/status/progress/edit details, all report groupings and archived history,
the overnight paused timer, history notes/IDs and daily defaults matched MCP.
All five tools returned the synthetic shared learner/read-only markers without
another owner's private records. Evidence/report:
sibling review-artifacts/2026-11-19-mcp/VERIFICATION.md. No screenshots were saved.
Preview: /private/tmp/learning-stopwatch-mcp-qa, backend 127.0.0.1:5201,
browser localhost:5202 (servers stopped after QA). All preview records and mentor
settings are invented. Checks used Node 22.20.0 and matching existing frozen-lock
dependencies in an isolated resident copy because direct checkout checks stalled
on dependency reads. Runtime/test source equality was checked after verification.
Karan is listed as a live Site viewer and sharing-secret keys are present, but
their values are redacted and his actual signed-in plugin connection is untested.

---

# Reliability repair is live — Version 18

18 November 2026. Explicitly approved GitHub and Sites publication completed.
GitHub main implementation commit: 6516fde2c6ae9adc2245b1a6b47591cf37811d1b.
Sites runtime source: 605b2c42438d5a1cfefea60203e2547151699849.
Both have source tree 9989445d80fc2b089aac8f0285691bb6e17140a7.
Deployment appgdep_6afd871d5a7c8191882aacf56f0250c2 succeeded with MCP and the
existing access configuration preserved. No schema migration was added.

TypeScript, 54 tests, fresh production build and delegated synthetic browser QA
passed. Two matching read-only backup passes restored every field and passed SQLite
integrity_check. Post-release reads matched all original fields: 61 sessions,
7 activities, 5 areas and 1 goal. No production record was written by release QA.
Private backup: sibling local-backups/2026-11-18/reliability-release/.

The live host returned HTTP 200 and exact expected SHA-256 hashes for both the
retained Version 17 and new Version 18 stopwatch JavaScript chunks. This resolves
the local release's retained-asset verification blocker; it does not prove global
propagation at every location. Existing already-open legacy tabs should save their
pending work before reloading to receive the new recovery code. The underlying
prior D1 service failure remains unattributed. Release evidence is in sibling
review-artifacts/2026-11-18-reliability-implementation/RELEASE.json.

The following is the historical local implementation record, superseded by the
verified release above.

---

# Local reliability repair — 18 November 2026

Local implementation only, uncommitted and not pushed or published. Production
remains Version 17. Pending timer commands now have account-scoped browser recovery,
with a tab-lifetime browser lock, original click timestamps/notes, automatic safe
retry, explicit conflict review and a downloadable recovery copy. Manual forms keep
an account-specific recovery draft. Browser storage is a recovery aid, not a backup;
clearing browser data removes it. Keep the tab open if storage is unavailable.

Compact write acknowledgements separate committed changes from report reads. Timer
mutations return their affected row atomically with SQL RETURNING; older clients
still receive their original snapshots. Identical manual retries remain safe;
changed-input retries require correction. Duplicate operation checks precede the
24-hour clock guard. Unsaved old/conflicting commands remain available for review.

Browser reads time out after 10 seconds and writes after 15 seconds. Retryable timer
failures receive three retries, respecting Retry-After, with online/manual recovery.
Hidden reports no longer fetch; visible refresh triggers are coalesced. Metadata
reads share areas. History calculations/rows and report rendering are memoized;
the display tick is one second while click timestamps retain exact milliseconds.
Safe error diagnostics include phase and session action/operation/duration.

Publication preparation must retain the prior release's hashed client files with
scripts/retain-client-assets.mjs after building and before packaging. This helper
is not automatically invoked by ordinary builds. It refuses same-name/different-
content collisions. The initial HTML has a missing-script recovery message. Actual
Sites serving of retained assets and cross-release propagation remain unverified;
publication stays blocked until the prepared artifact passes that hosting check.
The original production D1 failure's infrastructure cause remains unresolved.

Verification: TypeScript and all 54 automated tests pass. Fresh isolated production
build and delegated browser tests pass the core recovery/loading/management journeys.
See the sibling review-artifacts/2026-11-18-reliability-implementation/
folder for the final browser report. Automated checks and final browser results are
recorded there when complete. No production records or credentials are test fixtures.

---

# Current status

17 November 2026 · Flexible Goals is live as Sites Version 17 after explicit
backup, source push and deployment approval.

## Implemented

- Fourth Goals screen with current goals and expandable upcoming/past sections.
  Name, inclusive dates, target hours/minutes and all-learning/multi-area/single-
  activity scopes are editable. Week, rolling 7/14-day and month presets only fill
  editable dates; no personal goal or schedule is hardcoded.
- Owner-scoped database persistence, exact saved-session progress, above-target
  percentages, remaining time and creation/edit details. Past goals remain until
  explicitly deleted and recalculate with corrected source records/classifications.
- Server validation, mentor write rejection, reference/revision checks and
  confirmation for goal deletion. Referenced areas cannot be deleted until goal
  scopes are explicitly updated, including past/empty-area goals. Concurrent goal
  references block the entire area reassignment transaction.
- Additive schema-only migration 0006 creates learning_goals. No existing session,
  activity or area fields are rewritten by that migration. No stored progress
  ledger, new dependencies, MCP tools, recurrence, reminders or Activity Type goals.
- Separate JSON goal backup; the full-session CSV and timer workflows stay intact.
  README, AGENTS, architecture and decisions document the resulting behavior.

## Verification

- Node 22.20.0: TypeScript and all 49 automated tests pass; production build passes.
  The 12 Goals tests cover validation, inclusive India dates, rolling presets/leap
  month/year changes, exact durations, overlapping scopes, overnight/paused/manual
  sessions, corrections/deletion, past results, retained inactive records, renames,
  reclassification, revision/reference races, area protection and owner/mentor access.
- Migration preservation checks compare all existing session/activity/area fields.
  Goal operations preserve exact session rows, counts, totals and CSV output.
  Existing timer retries/conflicts, filters, activity lifecycle and read-only MCP
  regressions remain green.
- Isolated synthetic preview: /private/tmp/learning-stopwatch-goals-preview,
  backend http://127.0.0.1:5191, browser http://localhost:5192/#goals. Temporary
  preview/browser servers are stopped after QA. It uses exact
  existing dependencies and no production credentials or copied database state.
  The disposable 5192 loopback proxy supplies the existing dummy local identity
  because the browser cannot complete the preview's sign-in redirect. It lives
  outside shipped source; hosted authentication is unchanged.
- Delegated browser QA passes all three scopes, retrospective/zero/over-target
  results, presets/validation, meaningful edit history, reloads, goal confirmation,
  keyboard/Escape and focus restoration after deletion/date regrouping. Timer and
  notes survive navigation; pause/resume/save, manual add/correct/delete and goal
  refresh work. Referenced-area deletion is blocked with the goal named.
- Desktop 1280×900 and mobile 390×844/320×800 pass in both themes without horizontal
  overflow. The 320×640 form fits and scrolls with visible footer actions. Actual
  theme toggles persist correctly across reloads in both directions. Activity
  rename, archive and restore pass. Complete screenshots were visually reviewed.
- A filtered History download contains all five synthetic sessions present at
  export, not just matches. Separate JSON download parses with settings/history
  and timestamped results. Both downloads are saved as evidence before QA cleanup;
  the isolated preview now retains only the three seed sessions and four demo goals.
- Evidence and full test/build logs: sibling
  review-artifacts/2026-11-17-goals/ (outside source Git). Tests use browser viewport
  emulation rather than physical phones. Hosted verification is recorded below.

The release is deployed and verified. No known implementation blockers remain.

## Production release verification

- Fresh complete logical backup: two read-only passes matched without truncation.
  Its SHA-256 was verified; every field restored into private local SQLite, passed
  integrity_check, and survived migration 0006 unchanged. Backup and restoration
  evidence are in sibling local-backups/2026-11-17/goals-release/ outside Git.
  This is a verified logical backup, not a native D1 recovery bookmark or atomic
  export. No production records were copied into synthetic test fixtures.
- Release checkout reran TypeScript/all 49 tests and built successfully. The
  generic package-manager launcher failed before building due to its Corepack
  signature setup; direct verified Node 22.20.0 used the existing build script.
  No dependency, runtime source or hosting identity was changed to fix tooling.
- Sites source ae70bd9daad26f8cac02e4324493e205454ac1e8 was packaged and deployed
  successfully as Version 17. GitHub main c4611f3b490d55abfd13d63d215988abd878aca9
  preserves its separate history. Both and local approved 85b5bfb have identical
  source tree 5485501c104ffcc7ca12b3dca77e5036dcba7fac. Later documentation-only
  commits record this release without changing the deployed runtime.
- Live migration created the expected learning_goals columns and an initially
  empty table. Full pre/post comparison and a second comparison after live QA
  verified every original session/activity/area field and row unchanged, with the
  same counts and exact duration sums. Existing audience/mentor settings remain.
- Native Chrome verified live goal create, edit, retrospective monthly progress,
  meaningful change history and reload persistence. Its precise progress matches
  the saved-session sum independently calculated from the backup. The explicitly
  authorized temporary verification goal was deleted; no goals or test sessions
  remain from release QA. No existing session/activity/area was written.
- Live History and Learning Totals show the preserved records. Read-only MCP area
  reads work. Chrome reports the production CSV download completed (7.4 KB); its
  downloaded bytes were not available in the executor for a second content check.
  Local full-history CSV tests and browser download content checks remain green.
- The first post-deployment page reused old cached JavaScript hashes and received
  two chunk 404 responses. A hard refresh loaded Version 17 successfully; repeated
  subsequent page/API journeys succeeded. If an already-open tab shows a load
  error after an update, use a hard refresh. This did not affect saved data.

## Existing live baseline

Learning Areas is live as Version 16 from runtime source
b8c44f9a5acfdda8ae29de18d14480e67813ddc6. Its first authorized owner backfill was
verified against a restored private logical backup: original fields, counts and
exact durations were unchanged. No session was created/edited during that release.
Live area grouping, combined filters, retained history and read-only MCP were
verified. A live CSV download was not confirmed; synthetic browser download and
full-history CSV regression checks passed. Native D1 recovery was not exposed.

Private backups and review artifacts remain outside Git. iCloud placeholder reads
can stall Git or dependencies; use resident isolated verification with unchanged
locked versions rather than weakening checks or changing dependencies.
