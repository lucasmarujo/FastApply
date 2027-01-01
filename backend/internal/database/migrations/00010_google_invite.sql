-- +goose Up
-- Looking for invites needs its own permission, and the person turns it on and off apart from the sends.
ALTER TABLE google_connection
    -- The credential in use may read the person's own calendar.
    ADD COLUMN invites_granted boolean NOT NULL DEFAULT false,
    ADD COLUMN reading_invites boolean NOT NULL DEFAULT false,
    -- The clock of the invites that became interviews, with the same rules as the one of the events the API sent.
    ADD COLUMN invites_check_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
    ADD COLUMN invites_began_at timestamptz,
    ADD COLUMN invites_failures integer NOT NULL DEFAULT 0,
    ADD CONSTRAINT google_connection_reads_only_when_granted CHECK (invites_granted OR NOT reading_invites);

-- An invite the person confirmed, and the interview it became. It is never sent to the FastApply calendar.
CREATE TABLE google_invite (
    interview_id uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    -- The FastApply calendar in use when it was confirmed. It tells which Google account has the invite.
    calendar_id uuid NOT NULL,
    google_id text NOT NULL,
    -- The time last seen in Google. Only a change from it moves the interview, so what the person edited stays.
    seen_starts_at timestamptz NOT NULL,
    seen_minutes integer NOT NULL,
    -- So a cancel the person undid in the FastApply is not made again.
    seen_cancelled boolean NOT NULL DEFAULT false,
    checked_at timestamptz,
    UNIQUE (account_id, google_id),
    FOREIGN KEY (interview_id, account_id) REFERENCES interview (id, account_id) ON DELETE CASCADE,
    FOREIGN KEY (calendar_id, account_id) REFERENCES google_calendar (id, account_id) ON DELETE CASCADE
);

-- An invite the person ignored. The digest cannot be turned back into the event, and nothing else is kept.
CREATE TABLE google_ignored_invite (
    account_id uuid NOT NULL REFERENCES account ON DELETE CASCADE,
    digest bytea NOT NULL,
    ignored_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, digest)
);

-- +goose Down
DROP TABLE google_ignored_invite;
DROP TABLE google_invite;
ALTER TABLE google_connection
    DROP COLUMN invites_granted,
    DROP COLUMN reading_invites,
    DROP COLUMN invites_check_at,
    DROP COLUMN invites_began_at,
    DROP COLUMN invites_failures;
