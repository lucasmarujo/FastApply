-- name: SavePairingCode :one
INSERT INTO robot_pairing_code (account_id, code_hash, expires_at)
VALUES ($1, $2, now() + interval '10 minutes')
ON CONFLICT (account_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at
RETURNING expires_at;

-- Deleting is what makes the code work only once, even for two robots at the same time.
-- name: UsePairingCode :one
DELETE FROM robot_pairing_code WHERE code_hash = $1 AND expires_at > now() RETURNING account_id;

-- name: PairRobot :one
INSERT INTO robot_device (account_id, name, credential_hash) VALUES ($1, $2, $3) RETURNING id;

-- name: CountRobots :one
SELECT count(*) FROM robot_device WHERE account_id = $1 AND revoked_at IS NULL;

-- A robot sends a pulse every 30 seconds, and is online while the last one is less than 90 seconds old.
-- name: ListRobots :many
SELECT id, name, version, gmail_connected, paired_at, last_seen_at,
    COALESCE(last_seen_at > now() - interval '90 seconds', false)::boolean AS online
FROM robot_device
WHERE account_id = $1 AND revoked_at IS NULL
ORDER BY paired_at DESC, id DESC;

-- name: FindRobot :one
SELECT id, account_id FROM robot_device WHERE credential_hash = $1 AND revoked_at IS NULL;

-- name: RecordPulse :exec
UPDATE robot_device SET last_seen_at = now(), version = $2, gmail_connected = $3 WHERE id = $1 AND revoked_at IS NULL;

-- The account is part of the condition, so nobody can revoke a robot that is not theirs.
-- name: RevokeRobot :execrows
UPDATE robot_device SET revoked_at = now() WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL;
