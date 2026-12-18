-- +goose Up
-- Lets an event point at its interview and account together, so the two can never differ.
ALTER TABLE interview ADD CONSTRAINT interview_id_account_id_key UNIQUE (id, account_id);

-- One per account. The credential stays after a disconnect, so a reconnect needs no new consent.
CREATE TABLE google_connection (
    account_id uuid PRIMARY KEY REFERENCES account ON DELETE CASCADE,
    connected boolean NOT NULL,
    -- 0x01, the first 8 bytes of the key's SHA-256, then the AES-GCM nonce and ciphertext.
    credential bytea,
    -- The calendar in use, one of google_calendar.
    calendar_id uuid,
    -- Only a person's action may create a calendar: connecting, reconnecting or syncing.
    may_create_calendar boolean NOT NULL,
    problem text CHECK (problem IN ('reconectar', 'agenda_apagada')),
    sending boolean NOT NULL DEFAULT true,
    reminder_minutes integer NOT NULL DEFAULT 30 CHECK (reminder_minutes IN (10, 30, 60)),
    -- Whoever changes what Google must show adds 1 here; a sync is due while it is ahead of synced_count.
    change_count bigint NOT NULL DEFAULT 0,
    synced_count bigint NOT NULL DEFAULT 0,
    synced_at timestamptz,
    failures integer NOT NULL DEFAULT 0,
    retry_at timestamptz,
    -- Only the holder of the lease calls Google for this account.
    lease_token uuid,
    lease_until timestamptz
);

-- Every calendar the API created for the account, so going back to a Google account finds its calendar again.
CREATE TABLE google_calendar (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    account_id uuid NOT NULL REFERENCES google_connection ON DELETE CASCADE,
    google_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (account_id, google_id),
    UNIQUE (id, account_id)
);

ALTER TABLE google_connection ADD CONSTRAINT google_connection_calendar_fkey
    FOREIGN KEY (calendar_id, account_id) REFERENCES google_calendar (id, account_id);

-- One per interview in each calendar. The row is written before the first call, so a lost answer is never a second event.
CREATE TABLE google_event (
    interview_id uuid NOT NULL,
    calendar_id uuid NOT NULL,
    account_id uuid NOT NULL,
    -- Part of the event id: a new generation is a new event, so a deleted one is never restored.
    generation integer NOT NULL DEFAULT 0,
    -- The event may exist in Google. False only after Google confirmed it gone.
    present boolean NOT NULL,
    -- The interview's updated_at that Google confirmed; null while the outcome is unknown.
    sent_version timestamptz,
    sent_reminder integer,
    -- The interview's updated_at that Google refused with 400.
    refused_version timestamptz,
    PRIMARY KEY (interview_id, calendar_id),
    FOREIGN KEY (interview_id, account_id) REFERENCES interview (id, account_id) ON DELETE CASCADE,
    FOREIGN KEY (calendar_id, account_id) REFERENCES google_calendar (id, account_id) ON DELETE CASCADE
);

-- +goose Down
DROP TABLE google_event;
ALTER TABLE google_connection DROP CONSTRAINT google_connection_calendar_fkey;
DROP TABLE google_calendar;
DROP TABLE google_connection;
ALTER TABLE interview DROP CONSTRAINT interview_id_account_id_key;
