# Decisions

## Reporting periods

Scoreboards, graphs, and logger rankings cover the current year through now, using
`Europe/Amsterdam` calendar boundaries. Timestamps are stored in UTC; month and
year boundaries are converted to UTC for queries. Keep reporting logic on the
shared [reporting-time helpers](../src/util/reporting-time.ts) so reports agree
around New Year and daylight-saving changes.

The yearly reset only changes the reporting window. Older logs remain in the
database. Persistent scoreboards refresh on startup and at Amsterdam New Year,
even without new entries. See the [ready event](../src/events/ready.ts).

## Saved logs and Discord messages

A log links a database entry to the bot's posted Discord message. If saving fails
after posting, the bot tries to delete that message. Once saved, failures in the
acknowledgement, reactions, or scoreboard refresh leave the entry intact; retrying
the command would add another entry. See the [log command](../src/commands/main/log.ts).

When the bot receives a single or bulk message deletion event, it removes matching
entries by guild and message ID. This also applies to messages in a previous log
channel. Deletion handlers do not depend on message content being cached. See
[messageDelete](../src/events/messageDelete.ts) and
[messageBulkDelete](../src/events/messageBulkDelete.ts).

## Category deletion

A category can only be removed after its subcategories are gone. Removing a
subcategory requires confirmation and deletes its logs from every year through
the database's cascade rule. Existing Discord messages remain, so channel history
can contain entries that no longer count toward reports.

See [remove-subcategorie](../src/commands/admin/remove-subcategorie.ts) and the
[database schema](../src/db/schema.ts).
