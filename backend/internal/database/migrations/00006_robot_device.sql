-- +goose Up
-- The code a person types into the robot. An account has one at a time, so a new code cancels the one before.
CREATE TABLE robot_pairing_code (
    account_id uuid PRIMARY KEY REFERENCES account ON DELETE CASCADE,
    code_hash bytea NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL
);

-- A robot on a person's computer. Revoking keeps the row, so what the robot did can still be told.
CREATE TABLE robot_device (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    account_id uuid NOT NULL REFERENCES account ON DELETE CASCADE,
    name text NOT NULL,
    credential_hash bytea NOT NULL UNIQUE,
    version text NOT NULL DEFAULT '',
    gmail_connected boolean NOT NULL DEFAULT false,
    paired_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz,
    revoked_at timestamptz,
    UNIQUE (id, account_id)
);

CREATE INDEX robot_device_newest_first ON robot_device (account_id, paired_at DESC, id DESC) WHERE revoked_at IS NULL;

-- Only the robot that reserved a contact may say how it ended.
ALTER TABLE recruiter_contact
    ADD COLUMN robot_device_id uuid,
    ADD FOREIGN KEY (robot_device_id, account_id) REFERENCES robot_device (id, account_id);

-- +goose Down
ALTER TABLE recruiter_contact DROP COLUMN robot_device_id;
DROP TABLE robot_device;
DROP TABLE robot_pairing_code;
