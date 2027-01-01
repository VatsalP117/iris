package db

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
	sqlite3 "github.com/mattn/go-sqlite3"
)

// --- Multi-Step Funnels ---

func (r *SqliteRepository) QueryFunnel(ctx context.Context, q core.FunnelQuery) (*core.FunnelResult, error) {
	if len(q.Steps) < 2 {
		return nil, fmt.Errorf("%w: funnel requires at least 2 steps", core.ErrInvalidQuery)
	}
	if len(q.Steps) > 10 {
		return nil, fmt.Errorf("%w: funnel supports at most 10 steps", core.ErrInvalidQuery)
	}
	windowMinutes := q.WindowMinutes
	if windowMinutes <= 0 {
		windowMinutes = 30
	}
	if windowMinutes > 43200 { // 30 days max
		windowMinutes = 43200
	}
	windowUS := int64(windowMinutes) * 60 * 1_000_000

	timeClause, timeArgs, err := r.analyticsWindow(ctx, q.SiteID, q.From, q.To)
	if err != nil {
		return nil, err
	}

	// Build OR predicates for only events that can match at least one step.
	stepClauses := make([]string, 0, len(q.Steps))
	stepArgs := make([]any, 0, len(q.Steps)*2)
	for i := range q.Steps {
		q.Steps[i].Type = strings.TrimSpace(strings.ToLower(q.Steps[i].Type))
		q.Steps[i].Match = strings.TrimSpace(q.Steps[i].Match)
		if q.Steps[i].Match == "" {
			return nil, fmt.Errorf("%w: step %d match is required", core.ErrInvalidQuery, i+1)
		}
		if q.Steps[i].Label == "" {
			q.Steps[i].Label = q.Steps[i].Match
		}
		switch q.Steps[i].Type {
		case "pageview", "":
			q.Steps[i].Type = "pageview"
			stepClauses = append(stepClauses, "(event_name = '$pageview' AND pathname = ?)")
			stepArgs = append(stepArgs, q.Steps[i].Match)
		case "event":
			stepClauses = append(stepClauses, "(event_name = ?)")
			stepArgs = append(stepArgs, q.Steps[i].Match)
		default:
			return nil, fmt.Errorf("%w: unsupported step type %q", core.ErrInvalidQuery, q.Steps[i].Type)
		}
	}

	query := `
		SELECT COALESCE(NULLIF(visitor_id, ''), session_id) AS actor,
		       event_name, pathname, occurred_at_us
		FROM events
		WHERE site_id = ?
		  AND (` + strings.Join(stepClauses, " OR ") + `)` + timeClause + `
		ORDER BY actor ASC, occurred_at_us ASC, seq ASC
	`
	args := make([]any, 0, 1+len(stepArgs)+len(timeArgs))
	args = append(args, q.SiteID)
	args = append(args, stepArgs...)
	args = append(args, timeArgs...)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type actorEvent struct {
		eventName    string
		pathname     string
		occurredAtUS int64
	}

	stepCounts := make([]int, len(q.Steps))
	stepDeltas := make([][]float64, len(q.Steps))

	evaluateActor := func(evts []actorEvent) {
		if len(evts) == 0 {
			return
		}
		// Find the deepest progression reached by this actor within windowUS from step 0.
		bestDepth := -1
		var bestTimes []int64
		for startIdx, ev := range evts {
			if !funnelStepMatches(q.Steps[0], ev.eventName, ev.pathname) {
				continue
			}
			times := make([]int64, 1, len(q.Steps))
			times[0] = ev.occurredAtUS
			deadline := ev.occurredAtUS + windowUS
			stepIdx := 1
			for j := startIdx + 1; j < len(evts) && stepIdx < len(q.Steps); j++ {
				if evts[j].occurredAtUS > deadline {
					break
				}
				if funnelStepMatches(q.Steps[stepIdx], evts[j].eventName, evts[j].pathname) {
					times = append(times, evts[j].occurredAtUS)
					stepIdx++
				}
			}
			if len(times)-1 > bestDepth {
				bestDepth = len(times) - 1
				bestTimes = times
				if bestDepth == len(q.Steps)-1 {
					break
				}
			}
		}
		if bestDepth < 0 {
			return
		}
		for i := 0; i <= bestDepth; i++ {
			stepCounts[i]++
			if i > 0 {
				sec := float64(bestTimes[i]-bestTimes[i-1]) / 1_000_000.0
				if sec < 0 {
					sec = 0
				}
				stepDeltas[i] = append(stepDeltas[i], sec)
			}
		}
	}

	var currentActor string
	var actorEvents []actorEvent
	for rows.Next() {
		var actor, eventName, pathname string
		var occurredAtUS int64
		if err := rows.Scan(&actor, &eventName, &pathname, &occurredAtUS); err != nil {
			return nil, err
		}
		if actor == "" {
			continue
		}
		if actor != currentActor {
			evaluateActor(actorEvents)
			currentActor = actor
			actorEvents = actorEvents[:0]
		}
		actorEvents = append(actorEvents, actorEvent{
			eventName:    eventName,
			pathname:     pathname,
			occurredAtUS: occurredAtUS,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	evaluateActor(actorEvents)

	results := make([]core.FunnelStepResult, len(q.Steps))
	baseCount := stepCounts[0]
	for i, step := range q.Steps {
		count := stepCounts[i]
		overallPct := 0.0
		stepPct := 100.0
		dropOff := 0
		if baseCount > 0 {
			overallPct = round1(float64(count) / float64(baseCount) * 100)
		}
		if i > 0 {
			prev := stepCounts[i-1]
			dropOff = prev - count
			if prev > 0 {
				stepPct = round1(float64(count) / float64(prev) * 100)
			} else {
				stepPct = 0
			}
		} else if count == 0 {
			stepPct = 0
		}
		results[i] = core.FunnelStepResult{
			Index:           i,
			Label:           step.Label,
			Type:            step.Type,
			Match:           step.Match,
			Count:           count,
			ConversionRate:  overallPct,
			StepConversion:  stepPct,
			DropOffCount:    dropOff,
			MedianSecondsTo: round1(medianFloat64(stepDeltas[i])),
		}
	}

	overall := 0.0
	if baseCount > 0 {
		overall = results[len(results)-1].ConversionRate
	}
	return &core.FunnelResult{
		Steps:             results,
		OverallConversion: overall,
		WindowMinutes:     windowMinutes,
	}, nil
}

func funnelStepMatches(step core.FunnelStep, eventName, pathname string) bool {
	if step.Type == "pageview" {
		return eventName == "$pageview" && pathname == step.Match
	}
	return eventName == step.Match
}

func (r *SqliteRepository) ListSavedFunnels(ctx context.Context, siteID string) ([]core.SavedFunnel, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, site_id, name, steps_json, window_minutes, created_at_us, updated_at_us
		FROM saved_funnels
		WHERE site_id = ?
		ORDER BY updated_at_us DESC, id DESC
	`, siteID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := []core.SavedFunnel{}
	for rows.Next() {
		var f core.SavedFunnel
		var stepsJSON string
		var createdUS, updatedUS int64
		if err := rows.Scan(&f.ID, &f.SiteID, &f.Name, &stepsJSON, &f.WindowMinutes, &createdUS, &updatedUS); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(stepsJSON), &f.Steps)
		f.CreatedAt = time.UnixMicro(createdUS).UTC()
		f.UpdatedAt = time.UnixMicro(updatedUS).UTC()
		results = append(results, f)
	}
	return results, rows.Err()
}

func (r *SqliteRepository) SaveFunnel(ctx context.Context, funnel *core.SavedFunnel) error {
	if funnel == nil || strings.TrimSpace(funnel.SiteID) == "" || strings.TrimSpace(funnel.Name) == "" {
		return fmt.Errorf("%w: site_id and name are required", core.ErrInvalidQuery)
	}
	if len(funnel.Steps) < 2 || len(funnel.Steps) > 10 {
		return fmt.Errorf("%w: funnel must have between 2 and 10 steps", core.ErrInvalidQuery)
	}
	if funnel.WindowMinutes <= 0 {
		funnel.WindowMinutes = 30
	}
	stepsJSON, err := json.Marshal(funnel.Steps)
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	nowUS := now.UnixMicro()
	res, err := r.writer.ExecContext(ctx, `
		INSERT INTO saved_funnels(site_id, name, steps_json, window_minutes, created_at_us, updated_at_us)
		VALUES (?, ?, ?, ?, ?, ?)
	`, funnel.SiteID, strings.TrimSpace(funnel.Name), string(stepsJSON), funnel.WindowMinutes, nowUS, nowUS)
	if err != nil {
		return err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return err
	}
	funnel.ID = id
	funnel.CreatedAt = now
	funnel.UpdatedAt = now
	return nil
}

func (r *SqliteRepository) DeleteFunnel(ctx context.Context, siteID string, id int64) error {
	res, err := r.writer.ExecContext(ctx, `DELETE FROM saved_funnels WHERE site_id = ? AND id = ?`, siteID, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return core.ErrNotFound
	}
	return nil
}

// --- Feature Flags (<0.1ms in-memory evaluation) ---

func (r *SqliteRepository) ListFeatureFlags(ctx context.Context, siteID string) ([]core.FeatureFlag, error) {
	r.flagCacheMu.RLock()
	cached, ok := r.flagCache[siteID]
	r.flagCacheMu.RUnlock()
	if ok {
		out := make([]core.FeatureFlag, len(cached))
		copy(out, cached)
		return out, nil
	}

	rows, err := r.db.QueryContext(ctx, `
		SELECT site_id, key, name, description, enabled, rollout_percent, rules_json, created_at_us, updated_at_us
		FROM feature_flags
		WHERE site_id = ?
		ORDER BY key ASC
	`, siteID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	flags := []core.FeatureFlag{}
	for rows.Next() {
		var f core.FeatureFlag
		var enabled int
		var rulesJSON string
		var createdUS, updatedUS int64
		if err := rows.Scan(
			&f.SiteID, &f.Key, &f.Name, &f.Description,
			&enabled, &f.RolloutPercent, &rulesJSON, &createdUS, &updatedUS,
		); err != nil {
			return nil, err
		}
		f.Enabled = enabled == 1
		_ = json.Unmarshal([]byte(rulesJSON), &f.Rules)
		f.CreatedAt = time.UnixMicro(createdUS).UTC()
		f.UpdatedAt = time.UnixMicro(updatedUS).UTC()
		flags = append(flags, f)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	r.flagCacheMu.Lock()
	r.flagCache[siteID] = flags
	r.flagCacheMu.Unlock()

	out := make([]core.FeatureFlag, len(flags))
	copy(out, flags)
	return out, nil
}

func (r *SqliteRepository) UpsertFeatureFlag(ctx context.Context, flag *core.FeatureFlag) error {
	if flag == nil || strings.TrimSpace(flag.SiteID) == "" || strings.TrimSpace(flag.Key) == "" {
		return fmt.Errorf("%w: site_id and key are required", core.ErrInvalidQuery)
	}
	flag.SiteID = strings.TrimSpace(flag.SiteID)
	flag.Key = strings.TrimSpace(strings.ToLower(flag.Key))
	if flag.Name == "" {
		flag.Name = flag.Key
	}
	if flag.RolloutPercent < 0 {
		flag.RolloutPercent = 0
	}
	if flag.RolloutPercent > 100 {
		flag.RolloutPercent = 100
	}
	rulesJSON, err := json.Marshal(flag.Rules)
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	nowUS := now.UnixMicro()
	_, err = r.writer.ExecContext(ctx, `
		INSERT INTO feature_flags(site_id, key, name, description, enabled, rollout_percent, rules_json, created_at_us, updated_at_us)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(site_id, key) DO UPDATE SET
			name = excluded.name,
			description = excluded.description,
			enabled = excluded.enabled,
			rollout_percent = excluded.rollout_percent,
			rules_json = excluded.rules_json,
			updated_at_us = excluded.updated_at_us
	`, flag.SiteID, flag.Key, flag.Name, flag.Description, boolToInt(flag.Enabled), flag.RolloutPercent, string(rulesJSON), nowUS, nowUS)
	if err != nil {
		return err
	}
	flag.UpdatedAt = now
	r.invalidateFlagCache(flag.SiteID)
	return nil
}

func (r *SqliteRepository) DeleteFeatureFlag(ctx context.Context, siteID, key string) error {
	res, err := r.writer.ExecContext(ctx, `DELETE FROM feature_flags WHERE site_id = ? AND key = ?`, siteID, strings.ToLower(strings.TrimSpace(key)))
	if err != nil {
		return err
	}
	r.invalidateFlagCache(siteID)
	if n, _ := res.RowsAffected(); n == 0 {
		return core.ErrNotFound
	}
	return nil
}

func (r *SqliteRepository) EvaluateFeatureFlags(ctx context.Context, siteID, distinctID, pathname string) (*core.FlagEvaluationResult, error) {
	flags, err := r.ListFeatureFlags(ctx, siteID)
	if err != nil {
		return nil, err
	}
	evaluated := make(map[string]bool, len(flags))
	for _, f := range flags {
		evaluated[f.Key] = evaluateSingleFlag(f, distinctID, pathname)
	}
	return &core.FlagEvaluationResult{SiteID: siteID, Flags: evaluated}, nil
}

func evaluateSingleFlag(f core.FeatureFlag, distinctID, pathname string) bool {
	if !f.Enabled {
		return false
	}
	for _, denied := range f.Rules.DenyID {
		if distinctID != "" && denied == distinctID {
			return false
		}
	}
	for _, allowed := range f.Rules.AllowID {
		if distinctID != "" && allowed == distinctID {
			return true
		}
	}
	if len(f.Rules.Paths) > 0 && pathname != "" {
		matched := false
		for _, prefix := range f.Rules.Paths {
			if strings.HasPrefix(pathname, prefix) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}
	if f.RolloutPercent >= 100 {
		return true
	}
	if f.RolloutPercent <= 0 {
		return false
	}
	sum := sha256.Sum256([]byte(f.SiteID + ":" + f.Key + ":" + distinctID))
	bucket := int(binary.BigEndian.Uint32(sum[:4]) % 100)
	return bucket < f.RolloutPercent
}

// --- Deploy / Release Annotations ---

func (r *SqliteRepository) ListAnnotations(ctx context.Context, siteID, from, to string) ([]core.Annotation, error) {
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteID, from, to)
	if err != nil {
		return nil, err
	}
	query := `
		SELECT id, site_id, label, description, category, occurred_at_us, created_at_us
		FROM annotations
		WHERE site_id = ?` + timeClause + `
		ORDER BY occurred_at_us ASC
	`
	args := append([]any{siteID}, timeArgs...)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := []core.Annotation{}
	for rows.Next() {
		var a core.Annotation
		var occurredUS, createdUS int64
		if err := rows.Scan(&a.ID, &a.SiteID, &a.Label, &a.Description, &a.Category, &occurredUS, &createdUS); err != nil {
			return nil, err
		}
		a.OccurredAt = time.UnixMicro(occurredUS).UTC()
		a.CreatedAt = time.UnixMicro(createdUS).UTC()
		results = append(results, a)
	}
	return results, rows.Err()
}

func (r *SqliteRepository) CreateAnnotation(ctx context.Context, ann *core.Annotation) error {
	if ann == nil || strings.TrimSpace(ann.SiteID) == "" || strings.TrimSpace(ann.Label) == "" {
		return fmt.Errorf("%w: site_id and label are required", core.ErrInvalidQuery)
	}
	if ann.Category == "" {
		ann.Category = "deploy"
	}
	now := time.Now().UTC()
	if ann.OccurredAt.IsZero() {
		ann.OccurredAt = now
	} else {
		ann.OccurredAt = ann.OccurredAt.UTC()
	}
	res, err := r.writer.ExecContext(ctx, `
		INSERT INTO annotations(site_id, label, description, category, occurred_at_us, created_at_us)
		VALUES (?, ?, ?, ?, ?, ?)
	`, strings.TrimSpace(ann.SiteID), strings.TrimSpace(ann.Label), strings.TrimSpace(ann.Description),
		strings.TrimSpace(ann.Category), ann.OccurredAt.UnixMicro(), now.UnixMicro())
	if err != nil {
		return err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return err
	}
	ann.ID = id
	ann.CreatedAt = now
	return nil
}

func (r *SqliteRepository) DeleteAnnotation(ctx context.Context, siteID string, id int64) error {
	res, err := r.writer.ExecContext(ctx, `DELETE FROM annotations WHERE site_id = ? AND id = ?`, siteID, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return core.ErrNotFound
	}
	return nil
}

// --- Read-Only IrisQL Explorer ---

var forbiddenSQLTokens = []string{
	"INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE",
	"REPLACE", "ATTACH", "DETACH", "VACUUM", "REINDEX", "PRAGMA",
}

const (
	maxSQLValueBytes  = 1 << 20
	maxSQLResultBytes = 4 << 20
)

func (r *SqliteRepository) ExecuteReadOnlySQL(ctx context.Context, rawQuery string, maxRows int) (*core.SQLQueryResult, error) {
	query := strings.TrimSpace(rawQuery)
	query = strings.TrimRight(query, "; \t\r\n")
	if query == "" {
		return nil, fmt.Errorf("%w: SQL query is required", core.ErrInvalidQuery)
	}
	if strings.Contains(query, ";") {
		return nil, fmt.Errorf("%w: multiple SQL statements are not allowed", core.ErrInvalidQuery)
	}
	upper := strings.ToUpper(query)
	if !strings.HasPrefix(upper, "SELECT ") && !strings.HasPrefix(upper, "WITH ") && !strings.HasPrefix(upper, "EXPLAIN ") {
		return nil, fmt.Errorf("%w: only SELECT, WITH, and EXPLAIN queries are allowed", core.ErrInvalidQuery)
	}
	for _, token := range forbiddenSQLTokens {
		if containsSQLWord(upper, token) {
			return nil, fmt.Errorf("%w: keyword %s is not permitted in IrisQL", core.ErrInvalidQuery, token)
		}
	}
	if maxRows <= 0 || maxRows > 500 {
		maxRows = 500
	}

	queryCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	// Use a dedicated read-only connection with PRAGMA query_only = ON.
	separator := "?"
	if strings.Contains(r.dbPath, "?") {
		separator = "&"
	}
	roDSN := r.dbPath + separator + "mode=ro&_busy_timeout=2000&_query_only=on"
	roDB, err := sql.Open("sqlite3", roDSN)
	if err != nil {
		return nil, err
	}
	defer roDB.Close()
	roDB.SetMaxOpenConns(1)
	conn, err := roDB.Conn(queryCtx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	if _, err := conn.ExecContext(queryCtx, "PRAGMA query_only = ON"); err != nil {
		return nil, err
	}
	// Without this, one query such as randomblob(900000000) can exhaust memory.
	if err := conn.Raw(func(driverConn any) error {
		sqliteConn, ok := driverConn.(*sqlite3.SQLiteConn)
		if !ok {
			return fmt.Errorf("unexpected SQLite driver connection %T", driverConn)
		}
		sqliteConn.SetLimit(sqlite3.SQLITE_LIMIT_LENGTH, maxSQLValueBytes)
		return nil
	}); err != nil {
		return nil, err
	}

	start := time.Now()
	rows, err := conn.QueryContext(queryCtx, query)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", core.ErrInvalidQuery, err)
	}
	defer rows.Close()

	cols, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	resultRows := make([][]any, 0, 64)
	truncated := false
	resultBytes := 0
	for rows.Next() {
		if len(resultRows) >= maxRows || resultBytes >= maxSQLResultBytes {
			truncated = true
			break
		}
		values := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range values {
			ptrs[i] = &values[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		for i, v := range values {
			if b, ok := v.([]byte); ok {
				values[i] = string(b)
			}
			if text, ok := values[i].(string); ok {
				resultBytes += len(text)
			}
		}
		resultRows = append(resultRows, values)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("%w: %v", core.ErrInvalidQuery, err)
	}

	return &core.SQLQueryResult{
		Columns:    cols,
		Rows:       resultRows,
		RowCount:   len(resultRows),
		Truncated:  truncated,
		DurationMs: round1(float64(time.Since(start).Microseconds()) / 1000.0),
	}, nil
}

func containsSQLWord(upper, word string) bool {
	idx := 0
	for {
		pos := strings.Index(upper[idx:], word)
		if pos < 0 {
			return false
		}
		start := idx + pos
		end := start + len(word)
		leftOK := start == 0 || !isSQLIdentChar(upper[start-1])
		rightOK := end == len(upper) || !isSQLIdentChar(upper[end])
		if leftOK && rightOK {
			return true
		}
		idx = start + 1
	}
}

func isSQLIdentChar(b byte) bool {
	return (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9') || b == '_'
}

func medianFloat64(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	sort.Float64s(values)
	mid := len(values) / 2
	if len(values)%2 == 1 {
		return values[mid]
	}
	return (values[mid-1] + values[mid]) / 2
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}
