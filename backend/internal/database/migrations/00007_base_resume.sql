-- +goose Up
-- What a person says about themselves, and the résumé the others are adapted from. No row means they never saved it.
CREATE TABLE base_resume (
    account_id uuid PRIMARY KEY REFERENCES account ON DELETE CASCADE,
    name text NOT NULL,
    role text NOT NULL,
    -- Encrypted by the API. key_id says which key of CHAVES_DADOS opens it.
    sealed_resume bytea NOT NULL,
    key_id text NOT NULL,
    updated_at timestamptz NOT NULL
);

-- +goose Down
DROP TABLE base_resume;
