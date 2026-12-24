-- +goose Up
-- The robot may only contact recruiters while both are on. Revoking the consent leaves the rest as it was.
ALTER TABLE account
    ADD COLUMN contact_automation boolean NOT NULL DEFAULT false,
    ADD COLUMN contact_consent boolean NOT NULL DEFAULT false,
    ADD COLUMN contact_daily_limit integer NOT NULL DEFAULT 10 CHECK (contact_daily_limit > 0),
    -- The daily limit starts over at midnight here.
    ADD COLUMN time_zone text NOT NULL DEFAULT 'America/Sao_Paulo';

-- One attempt to e-mail a recruiter. It is written before the e-mail leaves, so a lost answer is never a second e-mail.
CREATE TABLE recruiter_contact (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    account_id uuid NOT NULL REFERENCES account ON DELETE CASCADE,
    application_id uuid NOT NULL,
    idempotency_key text NOT NULL,
    status text NOT NULL CHECK (status IN ('reservado', 'enviado', 'nao_enviado', 'falha_confirmada', 'desconhecido')),
    reserved_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    UNIQUE (account_id, idempotency_key),
    FOREIGN KEY (application_id, account_id) REFERENCES application (id, account_id) ON DELETE CASCADE
);

-- Only an attempt that surely sent nothing makes room for another one.
CREATE UNIQUE INDEX recruiter_contact_one_per_application ON recruiter_contact (application_id)
    WHERE status NOT IN ('nao_enviado', 'falha_confirmada');
CREATE INDEX recruiter_contact_newest_first ON recruiter_contact (account_id, reserved_at DESC, id DESC);
CREATE INDEX recruiter_contact_by_application ON recruiter_contact (application_id, reserved_at DESC, id DESC);

-- +goose Down
DROP TABLE recruiter_contact;
ALTER TABLE account
    DROP COLUMN contact_automation,
    DROP COLUMN contact_consent,
    DROP COLUMN contact_daily_limit,
    DROP COLUMN time_zone;
