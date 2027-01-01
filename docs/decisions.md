# Decisions

## Reporting periods

Scoreboards, graphs, heatmaps and logger rankings cover the current year
through now by default. `/scorebord` and `/top-loggers` also offer years with
logs in the current server. All reports use `Europe/Amsterdam` calendar boundaries.
Timestamps are stored in UTC. Month and year boundaries are converted to UTC
for queries. Keep reporting logic on the
shared [reporting-time helpers](../src/util/reporting-time.ts) so reports agree
around New Year and daylight-saving changes.

The yearly reset only changes the reporting window. Older logs remain in the
database. Persistent scoreboards refresh on startup and at Amsterdam New Year,
even without new entries. See the [ready event](../src/events/ready.ts).

`/heatmap` counts entries unless a subcategory is selected, in which case it sums
amounts like `/graph`. Group entries by Amsterdam date before drawing the two
half-years. A week spanning July appears in both rows with different days.

Monthly recaps compare adjacent calendar months, including January and December.
Rankings and growth count entries so that unrelated units remain comparable.
The daily record and milestone totals reset each January.

## Admin permissions

`/set-channel` requires Manage Server. All other admin commands use
[logbookAdmin](../src/util/logbook-admin.ts) to check View Channel and Manage
Messages in the configured logbook channel, including for autocomplete.
Discord can still show the command name outside that channel.

## Milestones

Milestones start disabled. Logbook moderators use `/mijlpalen` with `zoeken` to
view an active subcategory’s settings. Set `interval:25` to celebrate each
multiple of 25 throughout the year, or `interval:0` to disable milestones.
The optional `tekst` replaces the words after the number in the announcement.
Omitting it keeps the existing wording or uses the unit and subcategory name.

Upgrading from threshold lists clears those settings and keeps recorded
milestones. Set an interval to enable future milestones again.

The settings persist across years on the subcategory itself. Reusing the name
of an archived subcategory starts a separate history with no settings. The
yearly total resets in January. Changing settings does not post old milestones.
Recaps list all thresholds recorded at the time of each log, in date order,
with their original wording. A single log crossing more than ten milestones
appears as a range with its interval. Later settings changes cannot rewrite them.

Each saved log celebrates at most the highest threshold it crosses. The bot
claims every crossed threshold before sending. A failed milestone send is
logged and not replayed.

After single or bulk log deletion, the bot checks the affected annual totals.
Falling below a threshold makes it eligible again and removes its tracked
Discord announcement when possible. Thresholds still reached stay claimed.
Future recaps use the first surviving log that reaches each threshold.
Already posted recaps stay unchanged.

## Saved logs and Discord messages

A log links a database entry to the bot's posted Discord message. If saving fails
after posting, the bot tries to delete that message. Once saved, failures in the
acknowledgement, reactions, or scoreboard refresh leave the entry intact.

The [log command](../src/commands/main/log.ts) asks for confirmation when the
reason, amount, category and subcategory match another entry in the guild this
year, regardless of author. The warning links to the original channel for new
entries. Older entries lack a channel ID and use the configured channel.

When the bot receives a single or bulk message deletion event, it removes matching
entries by guild and message ID. This also applies to messages in a previous log
channel. Deletion handlers do not depend on message content being cached. See
[messageDelete](../src/events/messageDelete.ts) and
[messageBulkDelete](../src/events/messageBulkDelete.ts).

## Archiving

`/remove-categorie` and `/remove-subcategorie` archive after confirmation.
Archiving a category also archives its children. Archived choices disappear
from new logs, searches and the current scoreboard. The current scoreboard
shows every active subcategory, including those with zero logs. Past scoreboards
show only subcategories with logs that year, including archived ones.
Archived names with logs this year can be reused next year. There is no
restore command.
