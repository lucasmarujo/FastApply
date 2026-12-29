-- name: FindContactSettings :one
SELECT contact_automation, contact_consent, contact_daily_limit, time_zone FROM account WHERE id = $1;

-- Leaves as it was each setting that comes null.
-- name: UpdateContactSettings :one
UPDATE account
SET contact_automation = COALESCE(sqlc.narg('contact_automation'), contact_automation),
    contact_consent = COALESCE(sqlc.narg('contact_consent'), contact_consent),
    contact_daily_limit = COALESCE(sqlc.narg('contact_daily_limit'), contact_daily_limit),
    time_zone = COALESCE(sqlc.narg('time_zone'), time_zone)
WHERE id = @id
RETURNING contact_automation, contact_consent, contact_daily_limit, time_zone;

-- Makes other reservations and settings changes of this account wait for this transaction.
-- name: LockContactSettings :one
SELECT contact_automation, contact_consent, contact_daily_limit, time_zone FROM account WHERE id = $1 FOR NO KEY UPDATE;

-- name: FindContactByKey :one
SELECT id, application_id, status, reserved_at, updated_at
FROM recruiter_contact
WHERE account_id = $1 AND idempotency_key = $2;

-- name: FindContact :one
SELECT id, application_id, status, reserved_at, updated_at
FROM recruiter_contact
WHERE id = $1 AND account_id = $2 AND robot_device_id = $3;

-- The statuses are the same as in the index recruiter_contact_one_per_application.
-- name: HasContact :one
SELECT EXISTS (
    SELECT 1 FROM recruiter_contact
    WHERE application_id = $1 AND status NOT IN ('nao_enviado', 'falha_confirmada')
);

-- Counts every e-mail that left or may have left.
-- name: CountContactsSince :one
SELECT count(*) FROM recruiter_contact
WHERE account_id = @account_id AND reserved_at >= @since AND status NOT IN ('nao_enviado', 'falha_confirmada');

-- name: ReserveContact :one
INSERT INTO recruiter_contact (account_id, robot_device_id, application_id, idempotency_key, status, reserved_at, updated_at)
VALUES (@account_id, @robot_device_id, @application_id, @idempotency_key, 'reservado', @reserved_at, @reserved_at)
RETURNING id, application_id, status, reserved_at, updated_at;

-- Returns no row when the contact already has a result. The account and the robot are part of the condition, so nobody
-- records on a contact that is not theirs.
-- name: RecordContactResult :one
UPDATE recruiter_contact SET status = @status, updated_at = @updated_at
WHERE id = @id AND account_id = @account_id AND robot_device_id = @robot_device_id AND status = 'reservado'
RETURNING id, application_id, status, reserved_at, updated_at;

-- An empty application_id lists the whole account.
-- name: ListContacts :many
SELECT id, application_id, status, reserved_at, updated_at
FROM recruiter_contact
WHERE account_id = @account_id
    AND (@application_id::text = '' OR application_id = NULLIF(@application_id::text, '')::uuid)
ORDER BY reserved_at DESC, id DESC
LIMIT @page_size OFFSET @skipped;

-- The filters are the same as in ListContacts.
-- name: CountContacts :one
SELECT count(*)
FROM recruiter_contact
WHERE account_id = @account_id
    AND (@application_id::text = '' OR application_id = NULLIF(@application_id::text, '')::uuid);
