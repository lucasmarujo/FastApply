-- Saves the credential that also reads invites, over the one the person had when they left for Google.
-- name: GrantGoogleInvites :execrows
UPDATE google_connection
SET credential = @credential, invites_granted = true, reading_invites = true, lease_token = NULL,
    change_count = change_count + 1, retry_at = NULL, invites_check_at = now() + interval '15 minutes', invites_failures = 0
WHERE account_id = @account_id AND credential = @previous AND connected AND problem IS NULL;

-- Google took the permission back. The sends go on with what is left.
-- name: LoseGoogleInvites :exec
UPDATE google_connection SET invites_granted = false, reading_invites = false
WHERE account_id = @account_id AND credential = @credential;

-- Comes before every read of the person's calendar: false once they turned it off, disconnected or changed the connection.
-- name: MayReadGoogleInvites :one
SELECT EXISTS (
    SELECT FROM google_connection
    WHERE account_id = @account_id AND credential = @credential AND calendar_id = @calendar_id
        AND reading_invites AND connected AND problem IS NULL AND NOT may_create_calendar
);

-- The ones that are interviews already are not suggested again.
-- name: KnownGoogleInvites :many
SELECT google_id FROM google_invite
WHERE account_id = @account_id AND google_id = ANY(@google_ids::text[]);

-- name: IgnoredGoogleInvites :many
SELECT digest FROM google_ignored_invite
WHERE account_id = @account_id AND digest = ANY(@digests::bytea[]);

-- name: IgnoreGoogleInvite :exec
INSERT INTO google_ignored_invite (account_id, digest) VALUES (@account_id, @digest)
ON CONFLICT (account_id, digest) DO UPDATE SET ignored_at = now();

-- The search looks 30 days ahead, so older ones are of events that passed.
-- name: ForgetOldIgnoredInvites :exec
DELETE FROM google_ignored_invite WHERE account_id = $1 AND ignored_at < now() - interval '60 days';

-- Confirming again brings it back to the connection in use, in case the person went to another Google account and back.
-- name: LinkGoogleInvite :exec
INSERT INTO google_invite (interview_id, account_id, calendar_id, google_id, seen_starts_at, seen_minutes)
VALUES (@interview_id, @account_id, @calendar_id, @google_id, @starts_at, @minutes)
ON CONFLICT (interview_id) DO UPDATE SET calendar_id = excluded.calendar_id;

-- name: DueGoogleInvites :many
SELECT account_id
FROM google_connection
WHERE reading_invites AND connected AND problem IS NULL AND NOT may_create_calendar AND calendar_id IS NOT NULL
    AND substring(credential FROM 2 FOR 8) = @key_id::bytea
    AND invites_check_at <= now()
ORDER BY invites_check_at, account_id
LIMIT @max_accounts;

-- Moving invites_check_at ahead keeps the other copies of the API away, for longer than a batch can take.
-- name: ClaimGoogleInvites :one
UPDATE google_connection
SET invites_check_at = now() + interval '10 minutes', invites_began_at = COALESCE(invites_began_at, now())
WHERE account_id = @account_id AND calendar_id IS NOT NULL
    AND reading_invites AND connected AND problem IS NULL AND NOT may_create_calendar
    AND substring(credential FROM 2 FOR 8) = @key_id::bytea
    AND invites_check_at <= now()
RETURNING credential, calendar_id::uuid AS calendar_id;

-- Only invites of the Google account in use, of interviews still to come.
-- name: GoogleInvitesToFollow :many
SELECT v.interview_id, v.google_id, v.seen_starts_at, v.seen_minutes, v.seen_cancelled
FROM google_invite v
JOIN interview i ON i.id = v.interview_id AND i.account_id = v.account_id
JOIN google_connection c ON c.account_id = v.account_id
WHERE v.account_id = @account_id AND v.calendar_id = @calendar_id AND NOT i.cancelled
    AND GREATEST(i.starts_at + i.minutes * interval '1 minute', v.seen_starts_at + v.seen_minutes * interval '1 minute') > now()
    AND (v.checked_at IS NULL OR v.checked_at < c.invites_began_at)
ORDER BY i.starts_at, i.id
LIMIT @max_items;

-- Changes nothing when another read got here first.
-- name: SeeGoogleInvite :execrows
UPDATE google_invite
SET seen_starts_at = @starts_at, seen_minutes = @minutes, seen_cancelled = @cancelled, checked_at = now()
WHERE interview_id = @interview_id AND calendar_id = @calendar_id
    AND seen_starts_at = @old_starts_at AND seen_minutes = @old_minutes
    AND seen_cancelled = @old_cancelled;

-- name: GoogleInvitesBatchDone :exec
UPDATE google_connection SET invites_check_at = now(), invites_failures = 0
WHERE account_id = @account_id AND credential = @credential;

-- name: FinishGoogleInvites :exec
UPDATE google_connection
SET invites_began_at = NULL, invites_failures = 0, invites_check_at = now() + interval '15 minutes'
WHERE account_id = @account_id AND credential = @credential;

-- The wait doubles from 1 minute up to 15, apart from the wait of the sends.
-- name: FailGoogleInvites :exec
UPDATE google_connection
SET invites_check_at = now() + least(interval '15 minutes', interval '1 minute' * power(2, least(invites_failures, 4)))
        + random() * interval '1 second',
    invites_failures = invites_failures + 1
WHERE account_id = @account_id AND credential = @credential;
