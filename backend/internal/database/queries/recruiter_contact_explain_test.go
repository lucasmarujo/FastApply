package queries

import (
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/lucasmarujo/FastApply/backend/internal/database/databasetest"
)

// 20 accounts have 500 applications each, with one contact an hour.
const manyContacts = `
WITH owner AS (
    INSERT INTO account (discord_id, username, display_name)
    SELECT n::text, 'user' || n, 'User ' || n FROM generate_series(1, 20) n
    RETURNING id
), applied AS (
    INSERT INTO application (account_id, idempotency_key, company, role, platform, search_text, sent_at, updated_at)
    SELECT owner.id, i::text, 'Company', 'Dev', 'Gupy', 'company dev', now(), now() FROM owner, generate_series(1, 500) i
    RETURNING id, account_id, idempotency_key
)
INSERT INTO recruiter_contact (account_id, application_id, idempotency_key, status, reserved_at, updated_at)
SELECT account_id, id, idempotency_key, 'enviado', now() - idempotency_key::integer * interval '1 hour', now() FROM applied`

func TestContactQueriesUseTheirIndexes(t *testing.T) {
	ctx, pool := t.Context(), databasetest.New(t)
	for _, statement := range []string{manyContacts, "VACUUM ANALYZE"} {
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatal(err)
		}
	}
	var account, application string
	if err := pool.QueryRow(ctx, "SELECT account_id, application_id FROM recruiter_contact LIMIT 1").Scan(&account, &application); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name, query, index string
		args               []any
	}{
		{"account's page", listContacts, "recruiter_contact_newest_first", []any{account, "", int32(0), int32(20)}},
		{"application's page", listContacts, "recruiter_contact_by_application", []any{account, application, int32(0), int32(20)}},
		{"day's count", countContactsSince, "recruiter_contact_newest_first", nil},
		{"application's contact", hasContact, "recruiter_contact_one_per_application", []any{application}},
	} {
		t.Run(test.name, func(t *testing.T) {
			if test.args == nil {
				var since any
				if err := pool.QueryRow(ctx, "SELECT now() - interval '1 day'").Scan(&since); err != nil {
					t.Fatal(err)
				}
				test.args = []any{account, since}
			}
			rows, err := pool.Query(ctx, "EXPLAIN "+test.query, test.args...)
			if err != nil {
				t.Fatal(err)
			}
			lines, err := pgx.CollectRows(rows, pgx.RowTo[string])
			if err != nil {
				t.Fatal(err)
			}
			if plan := strings.Join(lines, "\n"); !strings.Contains(plan, test.index) {
				t.Errorf("the query does not use %s:\n%s", test.index, plan)
			}
		})
	}
}
