-- +goose Up
-- What survives a deleted account (ADR-0016). No id, time of day or anything about who: only these three.
CREATE TABLE audit_log (
    event text NOT NULL CHECK (event IN ('conta_apagada', 'robo_pareado', 'robo_desconectado', 'bloqueio_por_tentativas')),
    result text NOT NULL CHECK (result IN ('concluido', 'bloqueado')),
    day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date
);

-- +goose Down
DROP TABLE audit_log;
