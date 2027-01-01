-- +goose Up
-- The check reads the events back from Google, on its own clock: it never makes a send wait or fail.
ALTER TABLE google_connection
    -- When the next check is due. A check in progress moves it ahead, so a copy of the API that dies only delays it.
    ADD COLUMN check_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
    -- When the round in progress began; null between rounds. A round that stops halfway goes on from there.
    ADD COLUMN check_began_at timestamptz,
    -- When a round last reached every event.
    ADD COLUMN checked_at timestamptz,
    ADD COLUMN check_failures integer NOT NULL DEFAULT 0;

-- How the event in Google differs from the last one sent. The interview itself never changes because of it.
ALTER TABLE google_event
    ADD COLUMN checked_at timestamptz,
    ADD COLUMN divergence text CHECK (divergence IN ('horario_alterado', 'removido')),
    -- The time in Google. Null when the event was removed or has no time of day.
    ADD COLUMN google_starts_at timestamptz,
    ADD COLUMN google_ends_at timestamptz,
    ADD COLUMN diverged_at timestamptz,
    ADD CONSTRAINT google_event_divergence_has_a_date CHECK ((divergence IS NULL) = (diverged_at IS NULL));

-- +goose Down
ALTER TABLE google_event
    DROP COLUMN checked_at,
    DROP COLUMN divergence,
    DROP COLUMN google_starts_at,
    DROP COLUMN google_ends_at,
    DROP COLUMN diverged_at;
ALTER TABLE google_connection
    DROP COLUMN check_at,
    DROP COLUMN check_began_at,
    DROP COLUMN checked_at,
    DROP COLUMN check_failures;
