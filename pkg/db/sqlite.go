package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
	_ "github.com/mattn/go-sqlite3"
)

type cachedSite struct {
	timezone      string
	location      *time.Location
	retentionDays int
	domains       map[string]struct{}
}

type SqliteRepository struct {
	db            *sql.DB
	writer        *sql.DB
	dbPath        string
	notifyProject chan struct{}

	siteCacheMu sync.RWMutex
	siteCache   map[string]*cachedSite

	flagCacheMu sync.RWMutex
	flagCache   map[string][]core.FeatureFlag
}

// ProjectionNotify returns a channel signaled whenever new raw events are stored.
func (r *SqliteRepository) ProjectionNotify() <-chan struct{} {
	return r.notifyProject
}

func (r *SqliteRepository) signalProjection() {
	if r.notifyProject == nil {
		return
	}
	select {
	case r.notifyProject <- struct{}{}:
	default:
	}
}

func (r *SqliteRepository) invalidateSiteCache(siteID string) {
	r.siteCacheMu.Lock()
	if siteID == "" {
		r.siteCache = map[string]*cachedSite{}
	} else {
		delete(r.siteCache, siteID)
	}
	r.siteCacheMu.Unlock()
}

func (r *SqliteRepository) invalidateFlagCache(siteID string) {
	r.flagCacheMu.Lock()
	if siteID == "" {
		r.flagCache = map[string][]core.FeatureFlag{}
	} else {
		delete(r.flagCache, siteID)
	}
	r.flagCacheMu.Unlock()
}

// ConstrainGrowthPages limits this database to its current size plus extraPages.
// It exists for the isolated reliability lab's disk-exhaustion scenario.
func (r *SqliteRepository) ConstrainGrowthPages(ctx context.Context, extraPages int) (int, error) {
	if extraPages < 0 {
		return 0, fmt.Errorf("extra pages must be non-negative")
	}
	var pageCount int
	if err := r.writer.QueryRowContext(ctx, "PRAGMA page_count").Scan(&pageCount); err != nil {
		return 0, err
	}
	var appliedLimit int
	if err := r.writer.QueryRowContext(
		ctx,
		fmt.Sprintf("PRAGMA max_page_count = %d", pageCount+extraPages),
	).Scan(&appliedLimit); err != nil {
		return 0, err
	}
	return appliedLimit, nil
}

func (r *SqliteRepository) ResetGrowthPageLimit(ctx context.Context) error {
	var appliedLimit int
	return r.writer.QueryRowContext(
		ctx,
		"PRAGMA max_page_count = 1073741823",
	).Scan(&appliedLimit)
}

func applySQLitePragmas(database *sql.DB) {
	pragmas := []string{
		"PRAGMA temp_store = MEMORY",
		"PRAGMA cache_size = -64000",
		"PRAGMA mmap_size = 268435456",
		"PRAGMA wal_autocheckpoint = 1000",
		"PRAGMA journal_size_limit = 67108864",
	}
	for _, pragma := range pragmas {
		_, _ = database.Exec(pragma)
	}
}

func NewSqliteDB(filepath string) (*SqliteRepository, error) {
	separator := "?"
	if strings.Contains(filepath, "?") {
		separator = "&"
	}
	baseParams := "_foreign_keys=on&_journal_mode=WAL&_busy_timeout=5000&_synchronous=NORMAL"
	writerDSN := filepath + separator + baseParams + "&_txlock=immediate"
	readerDSN := filepath + separator + baseParams

	writer, err := sql.Open("sqlite3", writerDSN)
	if err != nil {
		return nil, err
	}
	writer.SetMaxOpenConns(1)
	writer.SetMaxIdleConns(1)
	if err := writer.Ping(); err != nil {
		writer.Close()
		return nil, err
	}
	applySQLitePragmas(writer)
	if err := migrate(context.Background(), writer); err != nil {
		writer.Close()
		return nil, err
	}

	reader, err := sql.Open("sqlite3", readerDSN)
	if err != nil {
		writer.Close()
		return nil, err
	}
	readerConns := runtime.NumCPU()
	if readerConns < 4 {
		readerConns = 4
	}
	if readerConns > 16 {
		readerConns = 16
	}
	reader.SetMaxOpenConns(readerConns)
	reader.SetMaxIdleConns(readerConns)
	if err := reader.Ping(); err != nil {
		reader.Close()
		writer.Close()
		return nil, err
	}
	applySQLitePragmas(reader)

	return &SqliteRepository{
		db:            reader,
		writer:        writer,
		dbPath:        filepath,
		notifyProject: make(chan struct{}, 1),
		siteCache:     map[string]*cachedSite{},
		flagCache:     map[string][]core.FeatureFlag{},
	}, nil
}

func (r *SqliteRepository) loadSiteCached(ctx context.Context, siteID string) (*cachedSite, error) {
	r.siteCacheMu.RLock()
	cached, ok := r.siteCache[siteID]
	r.siteCacheMu.RUnlock()
	if ok {
		return cached, nil
	}

	var timezone string
	var retentionDays int
	err := r.db.QueryRowContext(ctx, `
		SELECT timezone, retention_days FROM sites WHERE id = ? AND disabled_at_us IS NULL
	`, siteID).Scan(&timezone, &retentionDays)
	if err == sql.ErrNoRows {
		return nil, fmt.Errorf("%w: %s", core.ErrSiteNotFound, siteID)
	}
	if err != nil {
		return nil, err
	}
	if timezone == "" {
		timezone = "UTC"
	}
	location, err := time.LoadLocation(timezone)
	if err != nil {
		return nil, fmt.Errorf("load site timezone %q: %w", timezone, err)
	}

	rows, err := r.db.QueryContext(ctx, `
		SELECT hostname FROM site_domains WHERE site_id = ?
	`, siteID)
	if err != nil {
		return nil, err
	}
	domains := map[string]struct{}{}
	for rows.Next() {
		var hostname string
		if scanErr := rows.Scan(&hostname); scanErr != nil {
			rows.Close()
			return nil, scanErr
		}
		domains[hostname] = struct{}{}
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	entry := &cachedSite{
		timezone:      timezone,
		location:      location,
		retentionDays: retentionDays,
		domains:       domains,
	}
	r.siteCacheMu.Lock()
	r.siteCache[siteID] = entry
	r.siteCacheMu.Unlock()
	return entry, nil
}

func (r *SqliteRepository) Insert(ctx context.Context, e *core.Event) error {
	if e == nil {
		return fmt.Errorf("event is required")
	}
	site, err := r.loadSiteCached(ctx, e.SiteID)
	if err != nil {
		return err
	}
	propsJSON, err := json.Marshal(e.Properties)
	if err != nil {
		return fmt.Errorf("encode event properties: %w", err)
	}
	prepareEventTimes(e)
	if e.LocalDay == "" {
		e.LocalDay = e.Timestamp.In(site.location).Format(time.DateOnly)
	}

	const query = `
	INSERT INTO events (
		id, event_name, site_id, occurred_at_us, received_at_us, timestamp,
		url, domain, pathname, referrer, referrer_host, screen_width,
		session_id, visitor_id, properties, schema_version, sdk_version, local_day
	)
	VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	ON CONFLICT(id) DO NOTHING
	`

	_, err = r.writer.ExecContext(ctx, query,
		e.ID,
		e.EventName,
		e.SiteID,
		e.Timestamp.UnixMicro(),
		e.ReceivedAt.UnixMicro(),
		e.Timestamp,
		e.URL,
		e.Domain,
		e.Pathname,
		e.Referrer,
		e.ReferrerHost,
		e.ScreenWidth,
		e.SessionID,
		e.VisitorID,
		string(propsJSON),
		e.SchemaVersion,
		e.SDKVersion,
		e.LocalDay,
	)
	if err == nil {
		r.signalProjection()
	}
	return err
}

func (r *SqliteRepository) Close() error {
	readerErr := r.db.Close()
	writerErr := r.writer.Close()
	if readerErr != nil {
		return readerErr
	}
	return writerErr
}

func (r *SqliteRepository) InsertBatch(ctx context.Context, events []*core.Event) error {
	if len(events) == 0 {
		return nil
	}
	properties := make([][]byte, len(events))
	sites := make(map[string]*cachedSite, 4)
	for index, event := range events {
		if event == nil {
			return fmt.Errorf("event is required")
		}
		site := sites[event.SiteID]
		if site == nil {
			var err error
			site, err = r.loadSiteCached(ctx, event.SiteID)
			if err != nil {
				return err
			}
			sites[event.SiteID] = site
		}
		propsJSON, err := json.Marshal(event.Properties)
		if err != nil {
			return fmt.Errorf("encode event properties: %w", err)
		}
		prepareEventTimes(event)
		if event.LocalDay == "" {
			event.LocalDay = event.Timestamp.In(site.location).Format(time.DateOnly)
		}
		properties[index] = propsJSON
	}

	tx, err := r.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	stmt, err := tx.PrepareContext(ctx, `
	INSERT INTO events (
		id, event_name, site_id, occurred_at_us, received_at_us, timestamp,
		url, domain, pathname, referrer, referrer_host, screen_width,
		session_id, visitor_id, properties, schema_version, sdk_version, local_day
	)
	VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	ON CONFLICT(id) DO NOTHING
	`)
	if err != nil {
		return err
	}
	defer stmt.Close()

	for index, e := range events {
		_, err = stmt.ExecContext(ctx,
			e.ID,
			e.EventName,
			e.SiteID,
			e.Timestamp.UnixMicro(),
			e.ReceivedAt.UnixMicro(),
			e.Timestamp,
			e.URL,
			e.Domain,
			e.Pathname,
			e.Referrer,
			e.ReferrerHost,
			e.ScreenWidth,
			e.SessionID,
			e.VisitorID,
			string(properties[index]),
			e.SchemaVersion,
			e.SDKVersion,
			e.LocalDay,
		)
		if err != nil {
			return err
		}
	}

	if err := tx.Commit(); err != nil {
		return err
	}
	r.signalProjection()
	return nil
}

func prepareEventTimes(event *core.Event) {
	now := time.Now().UTC()
	if event.Timestamp.IsZero() {
		event.Timestamp = now
	} else {
		event.Timestamp = event.Timestamp.UTC()
	}
	if event.ReceivedAt.IsZero() {
		event.ReceivedAt = now
	} else {
		event.ReceivedAt = event.ReceivedAt.UTC()
	}
	if event.SchemaVersion <= 0 {
		event.SchemaVersion = 1
	}
}

func (r *SqliteRepository) GetSiteLocation(ctx context.Context, siteID string) (*time.Location, error) {
	site, err := r.loadSiteCached(ctx, siteID)
	if err != nil {
		return time.UTC, nil
	}
	return site.location, nil
}
