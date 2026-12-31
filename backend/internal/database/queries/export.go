// Written by hand: sqlc's :many keeps every row in memory, and an export must not.

package queries

import "context"

// ExportSection is one key of the exported file. Single is an object, or null without a row; the others are lists.
type ExportSection struct {
	Key    string
	Single bool
	query  string
}

// ExportSections are in the order of the file.
var ExportSections = []ExportSection{
	{"conta", true, exportAccount},
	{"sessoes", false, exportSessions},
	{"candidaturas", false, exportApplications},
	{"entrevistas", false, exportInterviews},
	{"contatos", false, exportContacts},
	{"robos", false, exportRobots},
	{"googleAgenda", true, exportGoogleConnection},
	{"agendasGoogle", false, exportGoogleCalendars},
	{"eventosGoogle", false, exportGoogleEvents},
}

// EachExported hands over the section's rows as they arrive from the database.
func (q *Queries) EachExported(ctx context.Context, section ExportSection, accountID string, each func(row []byte) error) error {
	rows, err := q.db.Query(ctx, section.query, accountID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var row []byte
		if err := rows.Scan(&row); err != nil {
			return err
		}
		if err := each(row); err != nil {
			return err
		}
	}
	return rows.Err()
}
