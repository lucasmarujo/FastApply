-- Syncing is a pass in flight, or one about to start because there is work and no wait after a failure.
-- name: GoogleState :one
SELECT connected, credential, problem, sending, reminder_minutes, synced_at, checked_at, failures, calendar_id,
    may_create_calendar, invites_granted, reading_invites,
    (COALESCE(lease_until > now(), false)
        OR (connected AND sending AND problem IS NULL AND change_count > synced_count
            AND (retry_at IS NULL OR retry_at <= now())))::boolean AS syncing
FROM google_connection
WHERE account_id = $1;

-- Connecting again keeps the preferences and the calendars the account already has. The new credential does not read
-- invites: that is asked for apart.
-- name: SaveGoogleConnection :exec
INSERT INTO google_connection (account_id, connected, credential, may_create_calendar, change_count)
VALUES (@account_id, true, @credential, true, 1)
ON CONFLICT (account_id) DO UPDATE
SET connected = true, credential = excluded.credential, problem = NULL, may_create_calendar = true,
    change_count = google_connection.change_count + 1, failures = 0, retry_at = NULL, lease_token = NULL,
    invites_granted = false, reading_invites = false;

-- The account whose last turn ended longest ago goes first, so one with a lot to send does not hold back the others.
-- name: DueGoogleAccounts :many
SELECT account_id
FROM google_connection
WHERE connected AND sending AND problem IS NULL
    AND substring(credential FROM 2 FOR 8) = @key_id::bytea
    AND change_count > synced_count
    AND (retry_at IS NULL OR retry_at <= now())
    AND (lease_until IS NULL OR lease_until < now())
ORDER BY lease_until NULLS FIRST, account_id
LIMIT @max_accounts;

-- Only one sync holds an account at a time. force skips the wait after a failure and runs even with nothing new.
-- name: ClaimGoogleConnection :one
UPDATE google_connection
SET lease_token = @token, lease_until = now() + interval '60 seconds'
WHERE account_id = @account_id AND connected AND sending AND problem IS NULL
    AND substring(credential FROM 2 FOR 8) = @key_id::bytea
    AND (change_count > synced_count OR @force::boolean)
    AND (retry_at IS NULL OR retry_at <= now() OR @force::boolean)
    AND (lease_until IS NULL OR lease_until < now())
RETURNING credential, calendar_id, may_create_calendar, change_count, reminder_minutes;

-- Fails when the connection changed since the claim: disconnected, paused, or claimed again.
-- name: RenewGoogleLease :one
UPDATE google_connection
SET lease_until = now() + interval '60 seconds'
WHERE account_id = $1 AND lease_token = $2 AND connected AND sending AND problem IS NULL
RETURNING calendar_id, reminder_minutes;

-- A connection change clears the token without waiting, so the lease ends here for both.
-- lease_until keeps when the turn ended, for the order of DueGoogleAccounts.
-- name: ReleaseGoogleLease :exec
UPDATE google_connection SET lease_token = NULL, lease_until = now()
WHERE account_id = $1 AND (lease_token = $2 OR lease_token IS NULL);

-- The one in use first, then the newest.
-- name: GoogleCalendars :many
SELECT id, google_id
FROM google_calendar
WHERE account_id = @account_id
ORDER BY id IS NOT DISTINCT FROM sqlc.narg(current)::uuid DESC, created_at DESC;

-- name: GoogleCalendarAddress :one
SELECT google_id FROM google_calendar WHERE id = @id AND account_id = @account_id;

-- Kept even when the lease was lost, so a calendar created in Google is never forgotten.
-- name: AddGoogleCalendar :one
INSERT INTO google_calendar (account_id, google_id)
VALUES ($1, $2)
ON CONFLICT (account_id, google_id) DO UPDATE SET google_id = excluded.google_id
RETURNING id;

-- name: UseGoogleCalendar :execrows
UPDATE google_connection SET calendar_id = @calendar_id, may_create_calendar = false, problem = NULL
WHERE account_id = @account_id AND lease_token = @token;

-- name: MarkGoogleProblem :exec
UPDATE google_connection SET problem = @problem
WHERE account_id = @account_id AND lease_token = @token;

-- synced_at only moves when everything was confirmed: an event Google refused keeps it where it was.
-- name: FinishGoogleSync :exec
UPDATE google_connection
SET synced_count = GREATEST(synced_count, @seen), failures = 0, retry_at = NULL,
    synced_at = CASE WHEN @confirmed::boolean THEN now() ELSE synced_at END
WHERE account_id = @account_id AND lease_token = @token;

-- A batch Google took ends the wait after a failure, even with more batches to go.
-- name: GoogleBatchSent :exec
UPDATE google_connection SET failures = 0, retry_at = NULL
WHERE account_id = @account_id AND lease_token = @token;

-- The wait doubles from 1 minute up to 15, with up to a second of jitter.
-- name: FailGoogleSync :exec
UPDATE google_connection
SET retry_at = CASE WHEN change_count = @seen THEN
        now() + least(interval '15 minutes', interval '1 minute' * power(2, least(failures, 4)))
            + random() * interval '1 second'
    END,
    failures = failures + 1
WHERE account_id = @account_id AND lease_token = @token;

-- An interview needs work in a calendar when Google must create, change or delete its event there.
-- Once an event exists it follows every change, past ones included; a new one is only for an interview that has not ended.
-- An interview that came from an invite is in Google already, and is never sent.
-- name: GoogleWork :many
SELECT i.id, i.title, i.starts_at, i.minutes, i.time_zone, i.cancelled, i.updated_at, a.company, a.role,
    e.generation, e.present, e.sent_version
FROM interview i
JOIN application a ON a.id = i.application_id AND a.account_id = i.account_id
LEFT JOIN google_event e ON e.interview_id = i.id AND e.calendar_id = @calendar_id
WHERE i.account_id = @account_id
    AND NOT EXISTS (SELECT FROM google_invite v WHERE v.interview_id = i.id)
    AND (e.refused_version IS DISTINCT FROM i.updated_at OR @retry_refused::boolean)
    AND (
        (i.cancelled AND e.present)
        OR (NOT i.cancelled AND NOT COALESCE(e.present, false) AND i.starts_at + i.minutes * interval '1 minute' > now())
        OR (NOT i.cancelled AND e.present AND (
            e.sent_version IS DISTINCT FROM i.updated_at
            OR (e.sent_reminder IS DISTINCT FROM @reminder::integer AND i.starts_at + i.minutes * interval '1 minute' > now())
        ))
    )
ORDER BY i.starts_at, i.id
LIMIT @max_items;

-- The same filter as GoogleWork. With no calendar yet, every interview that has not ended is pending.
-- name: CountGoogleWork :one
SELECT count(*) FILTER (WHERE e.refused_version IS DISTINCT FROM i.updated_at) AS pending,
    count(*) FILTER (WHERE e.refused_version = i.updated_at) AS refused
FROM interview i
LEFT JOIN google_event e ON e.interview_id = i.id AND e.calendar_id = sqlc.narg(calendar_id)::uuid
WHERE i.account_id = @account_id
    AND NOT EXISTS (SELECT FROM google_invite v WHERE v.interview_id = i.id)
    AND (
        (i.cancelled AND e.present)
        OR (NOT i.cancelled AND NOT COALESCE(e.present, false) AND i.starts_at + i.minutes * interval '1 minute' > now())
        OR (NOT i.cancelled AND e.present AND (
            e.sent_version IS DISTINCT FROM i.updated_at
            OR (e.sent_reminder IS DISTINCT FROM @reminder::integer AND i.starts_at + i.minutes * interval '1 minute' > now())
        ))
    );

-- Written before Google is called: the event may exist from here on, and its outcome is unknown until confirmed.
-- name: StartGoogleEvent :exec
INSERT INTO google_event (interview_id, calendar_id, account_id, present)
VALUES ($1, $2, $3, true)
ON CONFLICT (interview_id, calendar_id) DO UPDATE SET present = true, sent_version = NULL;

-- What was just sent is what Google has, so any divergence ends here.
-- name: SentGoogleEvent :exec
UPDATE google_event
SET sent_version = @version, sent_reminder = @reminder, refused_version = NULL,
    divergence = NULL, diverged_at = NULL, google_starts_at = NULL, google_ends_at = NULL
WHERE interview_id = @interview_id AND calendar_id = @calendar_id;

-- A deleted event is never restored: the next one gets the next generation, and with it a new id.
-- name: NextGoogleGeneration :exec
UPDATE google_event
SET generation = generation + 1, present = @present, sent_version = sqlc.narg(version),
    divergence = NULL, diverged_at = NULL, google_starts_at = NULL, google_ends_at = NULL
WHERE interview_id = @interview_id AND calendar_id = @calendar_id;

-- name: RefuseGoogleEvent :exec
UPDATE google_event SET refused_version = @version
WHERE interview_id = @interview_id AND calendar_id = @calendar_id;

-- Whoever changes an interview calls this in the same transaction. A change by the person is worth an attempt now,
-- even while the sync waits after a failure.
-- name: MarkGoogleChange :exec
UPDATE google_connection SET change_count = change_count + 1, retry_at = NULL
WHERE account_id = $1;

-- Pausing ends the lease at once, so no new call starts.
-- name: SetGooglePreferences :execrows
UPDATE google_connection
SET sending = COALESCE(sqlc.narg(sending), sending),
    reminder_minutes = COALESCE(sqlc.narg(reminder), reminder_minutes),
    reading_invites = COALESCE(sqlc.narg(invites), reading_invites),
    change_count = change_count + 1, retry_at = NULL,
    lease_token = CASE WHEN sqlc.narg(sending)::boolean IS FALSE THEN NULL ELSE lease_token END
WHERE account_id = @account_id AND connected
    AND (invites_granted OR sqlc.narg(invites)::boolean IS NOT TRUE);

-- The Sync button. It allows a new calendar, which is how one deleted in Google comes back, tries refused events again,
-- and checks the events right after.
-- name: RequestGoogleSync :execrows
UPDATE google_connection
SET may_create_calendar = true, problem = NULL, change_count = change_count + 1, retry_at = NULL, check_at = now()
WHERE account_id = @account_id AND connected AND sending AND problem IS DISTINCT FROM 'reconectar'
    AND substring(credential FROM 2 FOR 8) = @key_id::bytea;

-- Keeps the credential and the calendars, so reconnecting does not open Google. Only a refused credential stays a problem.
-- name: DisconnectGoogle :exec
UPDATE google_connection
SET connected = false, lease_token = NULL,
    problem = CASE WHEN problem = 'reconectar' THEN problem END
WHERE account_id = $1;

-- Connects again with the credential kept at disconnect, and looks for the calendar it had before making one.
-- name: ReconnectGoogle :execrows
UPDATE google_connection
SET connected = true, problem = NULL, may_create_calendar = true, change_count = change_count + 1,
    failures = 0, retry_at = NULL, lease_token = NULL
WHERE account_id = @account_id AND problem IS DISTINCT FROM 'reconectar'
    AND substring(credential FROM 2 FOR 8) = @key_id::bytea;
