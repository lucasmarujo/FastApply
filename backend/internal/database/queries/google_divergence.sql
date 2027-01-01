-- The check only reads accounts whose events are all where the sync left them: connected, sending, with a calendar in use.
-- name: DueGoogleChecks :many
SELECT account_id
FROM google_connection
WHERE connected AND sending AND problem IS NULL AND NOT may_create_calendar AND calendar_id IS NOT NULL
    AND substring(credential FROM 2 FOR 8) = @key_id::bytea
    AND check_at <= now()
ORDER BY check_at, account_id
LIMIT @max_accounts;

-- Moving check_at ahead keeps the other copies of the API away, for longer than a batch can take.
-- name: ClaimGoogleCheck :one
UPDATE google_connection c
SET check_at = now() + interval '10 minutes', check_began_at = COALESCE(c.check_began_at, now())
FROM google_calendar g
WHERE c.account_id = @account_id AND g.id = c.calendar_id
    AND c.connected AND c.sending AND c.problem IS NULL AND NOT c.may_create_calendar
    AND substring(c.credential FROM 2 FOR 8) = @key_id::bytea
    AND c.check_at <= now()
RETURNING c.credential, g.id AS calendar_id, g.google_id;

-- Comes before every call to Google: false once the person paused, disconnected or changed the connection.
-- name: MayCheckGoogle :one
SELECT EXISTS (
    SELECT FROM google_connection
    WHERE account_id = @account_id AND credential = @credential AND calendar_id = @calendar_id
        AND connected AND sending AND problem IS NULL AND NOT may_create_calendar
);

-- Only events Google confirmed, of interviews that did not change since: for the others, a send is on its way.
-- name: GoogleEventsToCheck :many
SELECT e.interview_id, e.generation, i.updated_at AS version, i.starts_at, i.minutes
FROM google_event e
JOIN interview i ON i.id = e.interview_id AND i.account_id = e.account_id
JOIN google_connection c ON c.account_id = e.account_id
WHERE e.account_id = @account_id AND e.calendar_id = @calendar_id
    AND e.present AND NOT i.cancelled AND e.sent_version = i.updated_at
    AND i.starts_at + i.minutes * interval '1 minute' > now()
    AND (e.checked_at IS NULL OR e.checked_at < c.check_began_at)
ORDER BY i.starts_at, i.id
LIMIT @max_items;

-- Saves nothing when the FastApply changed the interview or its event during the read: what was read is old.
-- Finding the same divergence again keeps its date.
-- name: SaveGoogleCheck :exec
UPDATE google_event e
SET checked_at = now(),
    diverged_at = CASE
        WHEN sqlc.narg(divergence)::text IS NULL THEN NULL
        WHEN e.divergence = sqlc.narg(divergence)
            AND e.google_starts_at IS NOT DISTINCT FROM sqlc.narg(starts_at)::timestamptz
            AND e.google_ends_at IS NOT DISTINCT FROM sqlc.narg(ends_at)::timestamptz THEN e.diverged_at
        ELSE now()
    END,
    divergence = sqlc.narg(divergence), google_starts_at = sqlc.narg(starts_at), google_ends_at = sqlc.narg(ends_at)
FROM interview i
WHERE e.interview_id = @interview_id AND e.calendar_id = @calendar_id AND i.id = e.interview_id
    AND e.present AND e.generation = @generation AND e.sent_version = @version::timestamptz AND i.updated_at = @version::timestamptz;

-- More events to go: the next batch comes after other accounts had their turn.
-- name: GoogleCheckBatchDone :exec
UPDATE google_connection SET check_at = now(), check_failures = 0
WHERE account_id = @account_id AND credential = @credential;

-- name: FinishGoogleCheck :exec
UPDATE google_connection
SET checked_at = now(), check_began_at = NULL, check_failures = 0, check_at = now() + interval '15 minutes'
WHERE account_id = @account_id AND credential = @credential AND calendar_id = @calendar_id;

-- The wait doubles from 1 minute up to 15. It is apart from the wait of the sends, which the person sees.
-- name: FailGoogleCheck :exec
UPDATE google_connection
SET check_at = now() + least(interval '15 minutes', interval '1 minute' * power(2, least(check_failures, 4)))
        + random() * interval '1 second',
    check_failures = check_failures + 1
WHERE account_id = @account_id AND credential = @credential;

-- Only blames the connection that was checked, never one the person made meanwhile.
-- name: MarkGoogleCheckProblem :exec
UPDATE google_connection SET problem = @problem
WHERE account_id = @account_id AND credential = @credential AND calendar_id = @calendar_id
    AND connected AND problem IS NULL AND NOT may_create_calendar;

-- A divergence stops counting as soon as the interview changes, because the send that follows restores the event.
-- name: GoogleDivergences :many
SELECT e.interview_id, e.divergence::text AS divergence, e.diverged_at::timestamptz AS diverged_at,
    e.google_starts_at, e.google_ends_at, i.starts_at, i.minutes
FROM google_connection c
JOIN google_event e ON e.account_id = c.account_id AND e.calendar_id = c.calendar_id
JOIN interview i ON i.id = e.interview_id AND i.account_id = e.account_id
WHERE c.account_id = @account_id AND c.connected
    AND e.divergence IS NOT NULL AND e.present AND NOT i.cancelled AND e.sent_version = i.updated_at
    AND i.starts_at + i.minutes * interval '1 minute' > now()
ORDER BY i.starts_at, i.id;
