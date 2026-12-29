-- name: FindBaseResume :one
SELECT name, role, sealed_resume, key_id, updated_at FROM base_resume WHERE account_id = $1;

-- Changes nothing when the account already has one.
-- name: CreateBaseResume :execrows
INSERT INTO base_resume (account_id, name, role, sealed_resume, key_id, updated_at)
VALUES (@account_id, @name, @role, @sealed_resume, @key_id, @updated_at)
ON CONFLICT (account_id) DO NOTHING;

-- Changes nothing when it is no longer the version the person saw.
-- name: UpdateBaseResume :execrows
UPDATE base_resume
SET name = @name, role = @role, sealed_resume = @sealed_resume, key_id = @key_id, updated_at = @updated_at
WHERE account_id = @account_id AND updated_at = @seen;
