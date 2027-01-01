package calendar

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
	"github.com/lucasmarujo/FastApply/backend/internal/interview"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

const (
	invitesPath = path + "/invites"
	// invitesAhead is how far the search looks.
	invitesAhead = 30 * 24 * time.Hour
	// maxInvitePages ends the search in a calendar with far more events than a person has in 30 days.
	maxInvitePages = 10
	// googleWait is how long a person waits for Google, under the server's write timeout.
	googleWait = 8 * time.Second
	// invitesAttempt marks the attempts that ask for the invites, which come back to the same address as the others.
	invitesAttempt = "convites-"

	maxInviteID     = 1024
	maxInviteTitle  = 200
	untitledInvite  = "Entrevista"
	shortestInvite  = 5 * time.Minute
	longestInvite   = 480 * time.Minute
	fallbackZone    = "UTC"
	statusCancelled = "cancelled"
)

var (
	errInvitesUnavailable = request.Refusal{Status: http.StatusServiceUnavailable, Code: problem.GoogleUnavailable, Detail: "A busca de convites não está liberada neste FastApply."}
	errInvitesOff         = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "Ligue a busca de convites antes."}
	errInvitesNotGranted  = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "Dê ao FastApply a permissão de ler seus convites antes."}
	errCalendarNotReady   = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "A agenda FastApply ainda não está pronta no Google. Com o envio ligado, sincronize e tente de novo."}
	errGoogleFailed       = request.Refusal{Status: http.StatusServiceUnavailable, Code: problem.GoogleFailed, Detail: "O Google não respondeu. Tente de novo em instantes."}
	errInviteGone         = request.Refusal{Status: http.StatusNotFound, Code: problem.NotFound, Detail: "Este convite não está mais na sua agenda."}
	errInviteTaken        = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "Este convite já virou uma entrevista em outra candidatura."}
)

// ourEventID is what eventID makes. Google's own ids are never like this.
var ourEventID = regexp.MustCompile(`^[0-9a-f]{32}(g[0-9]+)?$`)

// suggestion is all the person sees of an invite, and it is never saved unless they confirm it.
type suggestion struct {
	ID       string `json:"id"`
	Title    string `json:"titulo"`
	StartsAt int64  `json:"inicio"`
	Minutes  int32  `json:"minutos"`
	TimeZone string `json:"fuso"`

	startsAt time.Time
}

// suggest keeps what may be an interview: an event of someone else, at a time of day, that the person did not decline.
func suggest(invite google.Invite, calendarZone string) (suggestion, bool) {
	if invite.Status == statusCancelled || invite.Organizer.Self || ourEventID.MatchString(invite.ID) ||
		(invite.EventType != "" && invite.EventType != "default") {
		return suggestion{}, false
	}
	invited := false
	for _, guest := range invite.Attendees {
		invited = invited || guest.Self && guest.ResponseStatus != "declined"
	}
	if !invited || invite.Start.Time == nil || invite.End.Time == nil {
		return suggestion{}, false
	}
	length := invite.End.Time.Sub(*invite.Start.Time)
	if length < shortestInvite || length > longestInvite {
		return suggestion{}, false
	}
	start := *invite.Start.Time
	return suggestion{
		ID: invite.ID, Title: inviteTitle(invite.Summary), StartsAt: start.UnixMilli(), Minutes: int32(length / time.Minute),
		TimeZone: inviteZone(invite.Start.TimeZone, calendarZone), startsAt: start,
	}, true
}

// inviteTitle fits what someone else wrote in the rules of an interview's title.
func inviteTitle(summary string) string {
	clean := strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, strings.ToValidUTF8(summary, ""))), " ")
	if utf8.RuneCountInString(clean) > maxInviteTitle {
		clean = strings.TrimSpace(string([]rune(clean)[:maxInviteTitle]))
	}
	if clean == "" {
		return untitledInvite
	}
	return clean
}

func inviteZone(names ...string) string {
	for _, name := range names {
		if request.IsZone(name) {
			return name
		}
	}
	return fallbackZone
}

// digest stands for an invite without telling which one: without the API's key it cannot be found by guessing.
func (c *Calendar) digest(accountID, googleID string) []byte {
	mac := hmac.New(sha256.New, c.inviteKey)
	mac.Write([]byte(accountID + "\x00" + googleID))
	return mac.Sum(nil)
}

// connectInvites sends the person to Google to also allow reading invites. What they have stays until they accept.
func (c *Calendar) connectInvites(w http.ResponseWriter, r *http.Request, accountID string) {
	switch {
	case !c.enabled() || !c.invites:
		c.back(w, r, resultUnavailable)
		return
	case accountID == "":
		c.back(w, r, resultNoSession)
		return
	}
	row, err := c.queries.GoogleState(r.Context(), accountID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		c.log.ErrorContext(r.Context(), "o pedido falhou", "erro", err.Error())
		c.back(w, r, resultInternal)
		return
	}
	if err != nil || !c.usable(row) {
		c.back(w, r, resultNotConnected)
		return
	}
	state := invitesAttempt + rand.Text()
	c.cookies.SetAttempt(w, attemptCookie, state, attempt(state, accountID), attemptLifetime)
	http.Redirect(w, r, c.google.AuthorizeInvitesURL(state), http.StatusFound)
}

func (c *Calendar) usable(row queries.GoogleStateRow) bool {
	return row.Connected && row.Problem == nil && row.Credential != nil && c.sealer.mine(row.Credential)
}

// finishInvites swaps the credential for one that also reads invites. The person may have picked another Google
// account, where the FastApply calendar is not: then nothing changes, so the interviews stay where they are.
func (c *Calendar) finishInvites(r *http.Request, accountID, code string) result {
	if !c.invites {
		return resultUnavailable
	}
	row, err := c.queries.GoogleState(r.Context(), accountID)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && !c.usable(row) {
		return resultNotConnected
	}
	var calendarID string
	if err == nil && row.CalendarID != nil && !row.MayCreateCalendar {
		calendarID, err = c.queries.GoogleCalendarAddress(r.Context(), queries.GoogleCalendarAddressParams{ID: *row.CalendarID, AccountID: accountID})
	}
	if err != nil {
		c.log.ErrorContext(r.Context(), "a permissão de ler convites não foi salva", "erro", err.Error())
		return resultInternal
	}
	refresh, err := within(r.Context(), func(ctx context.Context) (string, error) {
		refresh, err := c.google.Exchange(ctx, code, google.Scope, google.InvitesScope)
		if err != nil || calendarID == "" || ctx.Err() != nil {
			return refresh, err
		}
		session, err := c.google.Open(ctx, refresh)
		if err != nil {
			return "", err
		}
		return refresh, session.CheckCalendar(ctx, calendarID)
	})
	switch {
	case errors.Is(err, google.ErrScopeDenied):
		return resultNoPermission
	case errors.Is(err, google.ErrCodeRefused):
		return resultCodeRefused
	case errors.Is(err, google.ErrNotFound), errors.Is(err, google.ErrForbidden):
		return resultOtherAccount
	case err != nil:
		c.log.WarnContext(r.Context(), "o Google não deu a permissão de ler convites", "erro", err.Error())
		return resultGoogleDown
	}
	saved, err := c.queries.GrantGoogleInvites(r.Context(), queries.GrantGoogleInvitesParams{
		Credential: c.sealer.seal(accountID, refresh), AccountID: accountID, Previous: row.Credential,
	})
	if err != nil {
		c.log.ErrorContext(r.Context(), "a permissão de ler convites não foi salva", "erro", err.Error())
		return resultInternal
	}
	if saved == 0 {
		return resultNotConnected // it changed in another tab
	}
	c.Wake()
	return resultInvites
}

// within stops waiting for Google in time to answer the person. work must only read: it may end after the answer.
func within[T any](ctx context.Context, work func(ctx context.Context) (T, error)) (T, error) {
	type outcome struct {
		value T
		err   error
	}
	ctx, cancel := context.WithTimeout(ctx, googleWait)
	defer cancel()
	done := make(chan outcome, 1)
	go func() {
		value, err := work(ctx)
		done <- outcome{value, err}
	}()
	select {
	case end := <-done:
		return end.value, end.err
	case <-ctx.Done():
		var zero T
		return zero, google.ErrUnavailable
	}
}

// reader reads the person's own calendar with the connection they had when the request came.
type reader struct {
	c          *Calendar
	accountID  string
	credential []byte
	calendarID string
}

// reader says why when the invites cannot be read now.
func (c *Calendar) reader(ctx context.Context, accountID string) (*reader, error) {
	if !c.enabled() {
		return nil, errUnavailable
	}
	if !c.invites {
		return nil, errInvitesUnavailable
	}
	row, err := c.queries.GoogleState(ctx, accountID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil, errDisconnected
	case err != nil:
		return nil, err
	case !row.Connected:
		return nil, errDisconnected
	case !c.sealer.mine(row.Credential) || row.Problem != nil && *row.Problem == stateReconnect:
		return nil, errReconnect
	case !row.ReadingInvites:
		return nil, errInvitesOff
	case row.Problem != nil || row.CalendarID == nil || row.MayCreateCalendar:
		return nil, errCalendarNotReady
	}
	return &reader{c, accountID, row.Credential, *row.CalendarID}, nil
}

// ready comes right before every call to Google, so none starts after the person turned the search off.
func (d *reader) ready(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return google.ErrUnavailable
	}
	may, err := d.c.queries.MayReadGoogleInvites(ctx, queries.MayReadGoogleInvitesParams{
		AccountID: d.accountID, Credential: d.credential, CalendarID: &d.calendarID,
	})
	if err == nil && !may {
		return errInvitesOff
	}
	return err
}

func (d *reader) open(ctx context.Context) (*google.Session, error) {
	refresh, err := d.c.sealer.open(d.accountID, d.credential)
	if err != nil {
		return nil, google.ErrRevoked
	}
	if err := d.ready(ctx); err != nil {
		return nil, err
	}
	return d.c.google.Open(ctx, refresh)
}

// explain turns a failure of Google into an answer for the person, and records the ones only they can fix.
func (d *reader) explain(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, google.ErrRevoked):
		problem := stateReconnect
		saved := d.c.queries.MarkGoogleCheckProblem(ctx, queries.MarkGoogleCheckProblemParams{
			Problem: &problem, AccountID: d.accountID, Credential: d.credential, CalendarID: &d.calendarID,
		})
		return errors.Join(saved, errReconnect)
	case errors.Is(err, google.ErrForbidden):
		saved := d.c.queries.LoseGoogleInvites(ctx, queries.LoseGoogleInvitesParams{AccountID: d.accountID, Credential: d.credential})
		return errors.Join(saved, errInvitesNotGranted)
	case errors.Is(err, google.ErrUnavailable), errors.Is(err, google.ErrRefused):
		d.c.log.WarnContext(ctx, "a leitura de convites falhou", "erro", err.Error())
		return errGoogleFailed
	}
	return err
}

// searchInvites reads the next 30 days now. Nothing of what it finds is saved.
func (c *Calendar) searchInvites(w http.ResponseWriter, r *http.Request, accountID string) {
	d, err := c.reader(r.Context(), accountID)
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	found, err := within(r.Context(), d.search)
	if err == nil {
		found, err = d.fresh(r.Context(), found)
	}
	if err != nil {
		request.Fail(w, r, c.log, d.explain(r.Context(), err))
		return
	}
	request.WriteJSON(w, http.StatusOK, found)
}

func (d *reader) search(ctx context.Context) ([]suggestion, error) {
	session, err := d.open(ctx)
	if err != nil {
		return nil, err
	}
	found, page, now := []suggestion{}, "", time.Now()
	for range maxInvitePages {
		if err := d.ready(ctx); err != nil {
			return nil, err
		}
		answer, err := session.Invites(ctx, now, now.Add(invitesAhead), page)
		if err != nil {
			return nil, err
		}
		for _, invite := range answer.Items {
			if item, ok := suggest(invite, answer.TimeZone); ok {
				found = append(found, item)
			}
		}
		if page = answer.Next; page == "" {
			break
		}
	}
	return found, nil
}

// fresh leaves out what the person already confirmed or ignored.
func (d *reader) fresh(ctx context.Context, found []suggestion) ([]suggestion, error) {
	ids, digests := make([]string, len(found)), make([][]byte, len(found))
	for n, item := range found {
		ids[n], digests[n] = item.ID, d.c.digest(d.accountID, item.ID)
	}
	known, err := d.c.queries.KnownGoogleInvites(ctx, queries.KnownGoogleInvitesParams{AccountID: d.accountID, GoogleIds: ids})
	if err != nil {
		return nil, err
	}
	ignored, err := d.c.queries.IgnoredGoogleInvites(ctx, queries.IgnoredGoogleInvitesParams{AccountID: d.accountID, Digests: digests})
	if err != nil {
		return nil, err
	}
	skip := map[string]bool{}
	for _, id := range known {
		skip[id] = true
	}
	for _, digest := range ignored {
		skip[string(digest)] = true
	}
	left := []suggestion{}
	for n, item := range found {
		if !skip[item.ID] && !skip[string(digests[n])] {
			left = append(left, item)
		}
	}
	return left, nil
}

func readInviteID(body request.Fields) (string, []problem.Field) {
	id, _ := request.Read[string](body, "conviteId")
	if id == "" || len(id) > maxInviteID || strings.ContainsFunc(id, func(r rune) bool { return r <= ' ' || r > '~' }) {
		return "", []problem.Field{{Name: "conviteId", Message: "Envie o id que veio na busca de convites."}}
	}
	return id, nil
}

// ignoreInvite keeps an invite out of the next searches. It works even with Google down.
func (c *Calendar) ignoreInvite(w http.ResponseWriter, r *http.Request, accountID string) {
	if _, err := c.reader(r.Context(), accountID); err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	body, ok := request.Body(w, r)
	if !ok {
		return
	}
	id, wrong := readInviteID(body)
	if len(wrong) > 0 {
		request.RefuseFields(w, wrong)
		return
	}
	err := c.queries.IgnoreGoogleInvite(r.Context(), queries.IgnoreGoogleInviteParams{AccountID: accountID, Digest: c.digest(accountID, id)})
	if err == nil {
		err = c.queries.ForgetOldIgnoredInvites(r.Context(), accountID)
	}
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// confirmInvite makes an invite an interview of the application the person chose. Confirming again gives the same one.
func (c *Calendar) confirmInvite(w http.ResponseWriter, r *http.Request, accountID string) {
	d, err := c.reader(r.Context(), accountID)
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	body, ok := request.Body(w, r)
	if !ok {
		return
	}
	id, wrong := readInviteID(body)
	applicationID, _ := request.Read[string](body, "candidaturaId")
	unknown := problem.Field{Name: "candidaturaId", Message: "Esta candidatura não existe."}
	if !request.IsUUID(applicationID) {
		wrong = append(wrong, unknown)
	}
	if len(wrong) > 0 {
		request.RefuseFields(w, wrong)
		return
	}
	// The time and the title come from Google again, and not from what the browser says they are.
	item, err := within(r.Context(), func(ctx context.Context) (suggestion, error) { return d.read(ctx, id) })
	if err != nil {
		request.Fail(w, r, c.log, d.explain(r.Context(), err))
		return
	}
	row, created, err := d.confirm(r.Context(), applicationID, item)
	if errors.Is(err, errUnknownApplication) {
		request.RefuseFields(w, []problem.Field{unknown})
		return
	}
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	request.WriteJSON(w, status, interview.Response(row))
}

var errUnknownApplication = errors.New("application of another account, or unknown")

func (d *reader) read(ctx context.Context, id string) (suggestion, error) {
	session, err := d.open(ctx)
	if err != nil {
		return suggestion{}, err
	}
	if err := d.ready(ctx); err != nil {
		return suggestion{}, err
	}
	invite, err := session.Invite(ctx, id)
	if errors.Is(err, google.ErrNotFound) {
		return suggestion{}, errInviteGone
	}
	if err != nil {
		return suggestion{}, err
	}
	item, ok := suggest(invite, "")
	now := time.Now()
	if !ok || item.ID != id || !invite.End.Time.After(now) || item.startsAt.After(now.Add(invitesAhead)) {
		return suggestion{}, errInviteGone
	}
	return item, nil
}

// confirm saves the interview and its link together, so the sync never sees it without the link and sends it twice.
func (d *reader) confirm(ctx context.Context, applicationID string, item suggestion) (row queries.FindInterviewRow, created bool, err error) {
	digest := d.c.digest(d.accountID, item.ID)
	key := "convite:" + hex.EncodeToString(digest)
	err = pgx.BeginFunc(ctx, d.c.pool, func(tx pgx.Tx) error {
		q := d.c.queries.WithTx(tx)
		may, err := q.MayReadGoogleInvites(ctx, queries.MayReadGoogleInvitesParams{AccountID: d.accountID, Credential: d.credential, CalendarID: &d.calendarID})
		if err != nil {
			return err
		}
		if !may {
			return errInvitesOff
		}
		owns, err := q.OwnsApplication(ctx, queries.OwnsApplicationParams{ID: applicationID, AccountID: d.accountID})
		if err != nil {
			return err
		}
		if !owns {
			return errUnknownApplication
		}
		// The key is the invite itself: two confirmations at once wait for each other here, and make one interview.
		id, err := q.CreateInterview(ctx, queries.CreateInterviewParams{
			AccountID: d.accountID, ApplicationID: applicationID, IdempotencyKey: key, RequestHash: digest,
			Title: item.Title, StartsAt: item.startsAt, Minutes: item.Minutes, TimeZone: item.TimeZone, UpdatedAt: request.Now(),
		})
		created = err == nil
		if errors.Is(err, pgx.ErrNoRows) {
			var first queries.FindInterviewByKeyRow
			first, err = q.FindInterviewByKey(ctx, queries.FindInterviewByKeyParams{AccountID: d.accountID, IdempotencyKey: key})
			id = first.ID
		}
		if err != nil {
			return err
		}
		row, err = q.FindInterview(ctx, queries.FindInterviewParams{ID: id, AccountID: d.accountID})
		if err != nil {
			return err
		}
		if row.ApplicationID != applicationID {
			return errInviteTaken
		}
		return q.LinkGoogleInvite(ctx, queries.LinkGoogleInviteParams{
			InterviewID: id, AccountID: d.accountID, CalendarID: d.calendarID, GoogleID: item.ID, StartsAt: item.startsAt, Minutes: item.Minutes,
		})
	})
	return row, created, err
}
