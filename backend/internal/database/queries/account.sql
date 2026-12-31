-- Every table that hangs on the account cascades from here.
-- name: DeleteAccount :execrows
DELETE FROM account WHERE id = $1;

-- name: RecordAudit :exec
INSERT INTO audit_log (event, result) VALUES ($1, $2);

-- name: PurgeAuditLog :exec
DELETE FROM audit_log WHERE day <= (now() AT TIME ZONE 'UTC')::date - 90;

-- The export: one JSON object per row, read one at a time by EachExported. Hashes, credentials and lease tokens never
-- appear here. Each resource keeps the names and date format of its own responses.

-- name: ExportAccount :many
SELECT json_build_object(
    'id', id, 'discord_id', discord_id, 'usuario', username, 'nome', display_name, 'avatar', avatar,
    'criada_em', created_at,
    'contato', json_build_object('automacao', contact_automation, 'consentimento', contact_consent,
        'limiteDiario', contact_daily_limit, 'fuso', time_zone)
)::text
FROM account WHERE id = $1;

-- name: ExportSessions :many
SELECT json_build_object('id', id, 'navegador', user_agent, 'criada_em', created_at, 'expira_em', expires_at)::text
FROM session WHERE account_id = $1
ORDER BY created_at DESC, id DESC;

-- name: ExportApplications :many
SELECT json_build_object(
    'id', a.id, 'empresa', a.company, 'cargo', a.role, 'plataforma', a.platform,
    'etapa', (SELECT s.stage FROM application_stage s WHERE s.application_id = a.id ORDER BY s.position DESC LIMIT 1),
    'historico', (SELECT COALESCE(json_agg(json_build_object(
            'etapa', s.stage, 'em', floor(extract(epoch FROM s.entered_at) * 1000)::bigint
        ) ORDER BY s.position), '[]') FROM application_stage s WHERE s.application_id = a.id),
    'notas', a.notes, 'arquivada', a.archived,
    'enviadaEm', floor(extract(epoch FROM a.sent_at) * 1000)::bigint,
    'atualizadaEm', floor(extract(epoch FROM a.updated_at) * 1000)::bigint
)::text
FROM application a WHERE a.account_id = $1
ORDER BY a.sent_at DESC, a.id DESC;

-- name: ExportInterviews :many
SELECT json_build_object(
    'id', id, 'candidaturaId', application_id, 'titulo', title,
    'inicio', floor(extract(epoch FROM starts_at) * 1000)::bigint,
    'minutos', minutes, 'fuso', time_zone, 'cancelada', cancelled,
    'atualizadaEm', floor(extract(epoch FROM updated_at) * 1000)::bigint
)::text
FROM interview WHERE account_id = $1
ORDER BY starts_at, id;

-- name: ExportContacts :many
SELECT json_build_object(
    'id', id, 'candidaturaId', application_id, 'roboId', robot_device_id, 'situacao', status,
    'reservadoEm', floor(extract(epoch FROM reserved_at) * 1000)::bigint,
    'atualizadoEm', floor(extract(epoch FROM updated_at) * 1000)::bigint
)::text
FROM recruiter_contact WHERE account_id = $1
ORDER BY reserved_at DESC, id DESC;

-- name: ExportRobots :many
SELECT json_build_object(
    'id', id, 'nome', name, 'versao', version, 'gmail_conectado', gmail_connected,
    'pareado_em', paired_at, 'visto_em', last_seen_at, 'desconectado_em', revoked_at
)::text
FROM robot_device WHERE account_id = $1
ORDER BY paired_at DESC, id DESC;

-- name: ExportGoogleConnection :many
SELECT json_build_object(
    'conectada', connected, 'problema', problem, 'enviarEntrevistas', sending, 'lembrete', reminder_minutes,
    'agendaEmUso', calendar_id, 'sincronizadaEm', floor(extract(epoch FROM synced_at) * 1000)::bigint
)::text
FROM google_connection WHERE account_id = $1;

-- name: ExportGoogleCalendars :many
SELECT json_build_object('id', id, 'idNoGoogle', google_id, 'criada_em', created_at)::text
FROM google_calendar WHERE account_id = $1
ORDER BY created_at, id;

-- name: ExportGoogleEvents :many
SELECT json_build_object(
    'entrevistaId', interview_id, 'agendaId', calendar_id, 'geracao', generation, 'noGoogle', present,
    'versaoEnviada', floor(extract(epoch FROM sent_version) * 1000)::bigint, 'lembreteEnviado', sent_reminder,
    'versaoRecusada', floor(extract(epoch FROM refused_version) * 1000)::bigint
)::text
FROM google_event WHERE account_id = $1
ORDER BY interview_id, calendar_id;
