# Scheduler V1

## Shared views

Existing read-only viewers can open Agenda, Week, Insights and the Stopwatch
current/next panel. They can use get_schedule with agenda, compact or report.
Personal is shared with all mentors. Work requires their existing Work grant.
General blocks, objectives, locations, reasons, templates, edit logs and Scheduler
exports stay private. Titles and scope names are visible, so keep private details
out of shared block titles. Only the owner can start timers or change the plan.

## Plan a day

Choose **Scheduler** in either workspace. Both links open the owner's unified plan.
The default Agenda shows today's blocks in India time. Choose **New block**, enter a title,
category and times, then save. An earlier end means next day. Equal times are invalid.
A second block can start exactly when the first ends. For an overlap, change the times
or move, excuse or skip the conflicting block first. No changes in a conflicting batch save.

- **Personal learning** accepts any active learning activity, a Learning Area or an activity.
- **Work** accepts any work activity, a project or an activity. Create Work activities
  under Activities. Scheduling never adds a course or project.
- **General** is private routine time. It reserves space, has no Start and never counts
  toward learning, Work, goals or adherence. Measured time can also be disabled on
  individual learning and Work blocks.
- **Repeat** accepts daily or selected weekdays. Omit the end for an ongoing series.
  Make separate series for different times. Use **Manage** for a single exception.
  Select **Change this and future occurrences** to replace a series from a future date.
  End series excludes the chosen date. Existing individual edits may need resolution
  before a split. **Restore original** resets the exception's time, scope and disposition.
- **Week** starts Monday. Select a block or drag it on desktop. Drag its bottom edge to
  resize. Review the resulting form and save. Dragging snaps to 15 minutes. The form
  supports individual minutes. On phones prefer Agenda, especially for very short blocks.
- **Templates** stores named days. Add one or more blocks, duplicate a day to vary it,
  or archive it. Apply to one date or an inclusive range with optional weekday selection.
  Review the preview before applying. Copies are independent. Overlap checks run when
  applying, so an unfinished template may need editing first.

Start a trackable block from Agenda or the Stopwatch's Now/Next panel. Flexible blocks
offer a selector. The existing timer opens in the target workspace and retains its normal
pause, resume, save and recovery behavior. Resolve an open or paused timer before
starting another. Starting early does not earn early credit. There is no new timer.

## Review the plan

**Manage** shows original timing, outcome and dated changes. Check in after the start
if you showed up without recording time. Check-in adds no seconds. Use a reason when
excusing, cancelling or moving a block. A check-in made for a different time window
does not count toward the original plan. A moved block appears on its original date
and destination. Only its destination is active. The original result remains available.

**Insights** covers a day, Monday week, month or custom range. An overnight block
appears on both days and is counted once on its India start date. Planned time includes
future measured blocks. The rates use only ended measured blocks. Weekly trends use
the portion of each week inside the selection. A full week also returns the prior week.

| Value | Calculation |
| --- | --- |
| Matched | Union of saved active intervals clipped to the block, after matching workspace and scope. |
| Attended | Positive matching time or an explicit check-in. |
| Completed / partial / missed | All planned milliseconds / attended with less time / no attendance after end. A check-in alone is partial with zero time. |
| Delay | Time from planned start to the first verified active overlap. Starting earlier gives zero. Check-ins alone have no delay. |
| Attendance rate | Attended ended blocks divided by eligible ended blocks. |
| Time adherence | Sum of matching milliseconds divided by planned milliseconds for eligible ended blocks. |
| Tracked / outside | Unique active time inside the selected calendar dates / portion outside that workspace's measured windows. A wrong activity inside its workspace window earns no match but is still inside hours. Overlapping Personal and Work records are counted once overall. |
| Original | Initial commitments, including later moved, cancelled, skipped or excused blocks. If originals overlap, suppress aggregate matched time and adherence to avoid duplication. |
| Adjusted | Latest active plan, excluding skipped, cancelled and excused blocks. Event counts refer to original start dates. |

For example, 10:15–10:55 in a 10:00–11:00 block is 40 minutes, 66.67% adherence,
15 minutes late, attended and partial. Running and paused sessions never earn credit
until saved. Raw calculations use milliseconds. A dash means no denominator or
unreliable data. An isolated older session completely inside a block can count
its saved elapsed time without a known start delay. If its pause locations could
change the overlap, timing is indeterminate. Uncertainty suppresses affected totals and rates. A check-in
can establish attendance independently. Average delay uses only reliable starts.
Goals, history, totals and the session CSV retain their own existing rules.

**Export Scheduler JSON** in Insights includes all definitions, templates and changes,
plus the selected dates' results. Store exports privately. It is a report, not a restore tool.

## API and MCP

The browser posts JSON to `/api/schedule?tool=NAME`. The same names and inputs work
in the existing `/mcp` server. Owner identity comes solely from verified Site access.
No request accepts a user ID. Existing goal tools retain their permissions. There is
no MCP write access to stopwatch sessions or activity records.

| Tool | Example natural-language request | Contract |
| --- | --- | --- |
| `get_schedule` | “Show today's agenda and next activity.” | Defaults to today. Returns revision, Asia/Kolkata, server time, catalog, current/next, original and revised results, summary and paginated items. |
| `preview_schedule` | “Check whether my Office Day template fits next Monday.” | Validates the same commands as a save. Returns proposed changes or a conflict. Does not reserve time. |
| `change_schedule` | “Move tomorrow's Scrimba block to 11 and excuse today's afternoon block.” | Saves a batch in one revision. Returns saved, revision and changes including stable IDs. |

Read views are `agenda`, `compact` (current/next and catalog), `report`, `definitions`,
`templates` and `history`. Agenda and report accept inclusive `start_date` and `end_date`
up to 366 days. Supply only start_date for a single day. Filter by definition `id`,
`category` (personal, work or general), `activityId`, `areaId` (also Work project) or
exact `status`, such as Partial. Filters select configured scopes. Current/next always
refer to the owner's actual current time. History supports id and returns dated changes
newest revision first. Pair definition id with original `day` for occurrence identity.
Use `offset` and `limit` (default 50, maximum 100), following `next_offset` until null.
Refresh if the revision changes while paging. Ratios are fractions. Absolute timestamps
are Unix milliseconds. Use YYYY-MM-DD from 1900 through 2199 and 24-hour HH:mm India times.

The following preview uses an illustrative revision and UUID.

```json
{
  "revision": 4,
  "mutation": "878f864c-1353-48ba-9501-c9431abc0914",
  "commands": [
    {
      "op": "create",
      "day": "2027-01-04",
      "weekdays": [1, 2, 3, 4, 5],
      "block": {"title":"Practice","category":"personal","start":"08:00","end":"09:00"}
    }
  ]
}
```

Read the latest revision first. Generate a fresh UUID per intended batch. Preview and
then submit identical input. If the response is lost, retry with the same UUID and
unchanged payload. A changed plan requires a new read and explicit review. A batch
allows up to 100 commands and 100 resulting changes, with up to 64,000 input bytes.
A template holds at most 30 blocks. Split large applications by date.

| Command | Fields in addition to op |
| --- | --- |
| create | day, block, optional weekdays (Monday 1 through Sunday 7) and inclusive until |
| edit | id, original day, complete replacement block, optional moveTo and reason |
| future | id, first replaced day, block, weekdays, optional until and reason |
| end | id, first excluded day, optional reason |
| skip, excuse, cancel, checkin, restore | id, original day and optional reason |
| template | name, blocks, optional id to replace |
| duplicate, archive | template id, plus name for duplicate |
| apply | template id, day, optional until and weekdays |

Blocks require title, category, start and end. Optional fields are task, location,
measure and one of activityId or areaId. Resolve IDs through the catalog. Saved labels
are snapshots. Use the input fields only when editing. Unknown fields are rejected.
The browser gets HTTP 401/403 for access failures, 400 for malformed JSON or an unknown
operation, 409 for validation or revision errors, and 503 for unconfirmed results.
MCP reports authorization or argument errors and returns tool errors for validation
or uncertain writes. After publication, verify discovery and read/preview through
the existing connected plugin before relying on it.
