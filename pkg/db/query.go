package db

import (
	"context"
	"database/sql"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
)

func (r *SqliteRepository) siteLocationOrUTC(ctx context.Context, siteID string) (*time.Location, error) {
	site, err := r.loadSiteCached(ctx, siteID)
	if err == nil {
		return site.location, nil
	}
	// Fallback for queries against sites not yet registered (e.g. empty results)
	var timezone string
	queryErr := r.db.QueryRowContext(ctx, `
		SELECT COALESCE((SELECT NULLIF(timezone, '') FROM sites WHERE id = ?), 'UTC')
	`, siteID).Scan(&timezone)
	if queryErr != nil {
		return nil, fmt.Errorf("get site timezone: %w", queryErr)
	}
	location, loadErr := time.LoadLocation(timezone)
	if loadErr != nil {
		return nil, fmt.Errorf("load site timezone %q: %w", timezone, loadErr)
	}
	return location, nil
}

func (r *SqliteRepository) analyticsWindow(
	ctx context.Context,
	siteID, from, to string,
) (string, []any, error) {
	location := time.UTC
	if isDateOnly(from) || isDateOnly(to) {
		var err error
		location, err = r.siteLocationOrUTC(ctx, siteID)
		if err != nil {
			return "", nil, err
		}
	}

	clause := ""
	args := []any{}
	if from != "" {
		value, err := parseAnalyticsTime(from, false, location)
		if err != nil {
			return "", nil, fmt.Errorf("%w: parse from time: %v", core.ErrInvalidQuery, err)
		}
		clause += "\n\t  AND occurred_at_us >= ?"
		args = append(args, value.UnixMicro())
	}
	if to != "" {
		value, err := parseAnalyticsTime(to, true, location)
		if err != nil {
			return "", nil, fmt.Errorf("%w: parse to time: %v", core.ErrInvalidQuery, err)
		}
		clause += "\n\t  AND occurred_at_us <= ?"
		args = append(args, value.UnixMicro())
	}
	return clause, args, nil
}

func (r *SqliteRepository) filterClause(filter core.QueryFilter) (string, []any) {
	var clause strings.Builder
	var args []any
	if filter.Page != "" {
		clause.WriteString("\n\t  AND pathname = ?")
		args = append(args, filter.Page)
	}
	if filter.Referrer != "" {
		clause.WriteString("\n\t  AND referrer_host = ?")
		args = append(args, strings.TrimPrefix(strings.ToLower(strings.TrimSpace(filter.Referrer)), "www."))
	}
	switch strings.ToLower(strings.TrimSpace(filter.Device)) {
	case "mobile":
		clause.WriteString("\n\t  AND screen_width < 768")
	case "tablet":
		clause.WriteString("\n\t  AND screen_width >= 768 AND screen_width < 1024")
	case "desktop":
		clause.WriteString("\n\t  AND screen_width >= 1024")
	}
	return clause.String(), args
}

func isDateOnly(value string) bool {
	return len(value) == len("2006-01-02")
}

func parseAnalyticsTime(value string, endOfDay bool, location *time.Location) (time.Time, error) {
	if isDateOnly(value) {
		parsed, err := time.ParseInLocation("2006-01-02", value, location)
		if err != nil {
			return time.Time{}, err
		}
		if endOfDay {
			return parsed.AddDate(0, 0, 1).Add(-time.Microsecond), nil
		}
		return parsed, nil
	}

	for _, layout := range []string{time.RFC3339Nano, "2006-01-02 15:04:05"} {
		parsed, err := time.ParseInLocation(layout, value, time.UTC)
		if err == nil {
			return parsed.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("unsupported time %q", value)
}

type projectionWindow struct {
	dayClause      string
	dayArgs        []any
	localDayClause string
	localDayArgs   []any
	lastSeq        int64
	lag            int64
	usable         bool
}

func (r *SqliteRepository) projectionDayWindow(
	ctx context.Context,
	from, to string,
) (projectionWindow, error) {
	if (from != "" && !isDateOnly(from)) || (to != "" && !isDateOnly(to)) {
		return projectionWindow{}, nil
	}
	status, err := r.GetSystemStatus(ctx)
	if err != nil {
		return projectionWindow{}, err
	}
	if status.EventLastSeq == 0 || status.ProjectionLastSeq == 0 ||
		status.ProjectionVersion != analyticsProjectionVersion ||
		status.ProjectionLag < 0 || status.ProjectionLag > 5000 {
		return projectionWindow{}, nil
	}
	pw := projectionWindow{
		lastSeq: status.ProjectionLastSeq,
		lag:     status.ProjectionLag,
		usable:  true,
	}
	if from != "" {
		pw.dayClause += " AND day >= ?"
		pw.dayArgs = append(pw.dayArgs, from)
		pw.localDayClause += " AND local_day >= ?"
		pw.localDayArgs = append(pw.localDayArgs, from)
	}
	if to != "" {
		pw.dayClause += " AND day <= ?"
		pw.dayArgs = append(pw.dayArgs, to)
		pw.localDayClause += " AND local_day <= ?"
		pw.localDayArgs = append(pw.localDayArgs, to)
	}
	return pw, nil
}

func (r *SqliteRepository) GetStats(ctx context.Context, siteKey, from, to string) (*core.StatsResult, error) {
	return r.GetStatsFiltered(ctx, siteKey, from, to, core.QueryFilter{})
}

func (r *SqliteRepository) GetStatsFiltered(
	ctx context.Context,
	siteKey, from, to string,
	filter core.QueryFilter,
) (*core.StatsResult, error) {
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	dimClause, dimArgs := r.filterClause(filter)

	query := `
	WITH filtered AS (
		SELECT visitor_id, session_id, occurred_at_us
		FROM events
		WHERE event_name = '$pageview'
		  AND site_id = ?` + timeClause + dimClause + `
	),
	sess AS (
		SELECT
			session_id,
			COUNT(*) AS pv_count,
			MAX(occurred_at_us) - MIN(occurred_at_us) AS duration_us
		FROM filtered
		WHERE session_id != ''
		GROUP BY session_id
	)
	SELECT
		(SELECT COUNT(*) FROM filtered) AS pageviews,
		(SELECT COUNT(DISTINCT visitor_id) FROM filtered) AS unique_visitors,
		(SELECT COUNT(DISTINCT session_id) FROM filtered) AS sessions,
		COALESCE((SELECT AVG(CASE WHEN pv_count <= 1 THEN 100.0 ELSE 0.0 END) FROM sess), 0.0) AS bounce_rate,
		COALESCE((SELECT AVG(duration_us) / 1000000.0 FROM sess), 0.0) AS avg_duration_sec
	`
	args := make([]any, 0, 1+len(timeArgs)+len(dimArgs))
	args = append(args, siteKey)
	args = append(args, timeArgs...)
	args = append(args, dimArgs...)

	var res core.StatsResult
	if err := r.db.QueryRowContext(ctx, query, args...).Scan(
		&res.Pageviews,
		&res.UniqueVisitors,
		&res.Sessions,
		&res.BounceRate,
		&res.AvgDurationSec,
	); err != nil {
		return nil, err
	}
	res.BounceRate = round1(res.BounceRate)
	res.AvgDurationSec = round1(res.AvgDurationSec)
	if res.Sessions > 0 {
		res.ViewsPerSession = round1(float64(res.Pageviews) / float64(res.Sessions))
	}
	return &res, nil
}

func (r *SqliteRepository) GetTopPages(ctx context.Context, siteKey, from, to string, limit int) ([]core.PageStat, error) {
	return r.GetTopPagesFiltered(ctx, siteKey, from, to, limit, core.QueryFilter{})
}

func (r *SqliteRepository) GetTopPagesFiltered(
	ctx context.Context,
	siteKey, from, to string,
	limit int,
	filter core.QueryFilter,
) ([]core.PageStat, error) {
	if limit <= 0 {
		limit = 50
	}
	if !filter.HasDimensionFilter() {
		pw, err := r.projectionDayWindow(ctx, from, to)
		if err != nil {
			return nil, err
		}
		if pw.usable {
			if pw.lag == 0 {
				query := `
					SELECT pathname, SUM(pageviews)
					FROM daily_page_metrics
					WHERE site_id = ?` + pw.dayClause + `
					GROUP BY pathname
					ORDER BY SUM(pageviews) DESC, pathname ASC
					LIMIT ?
				`
				args := append([]any{siteKey}, pw.dayArgs...)
				args = append(args, limit)
				return r.scanPageStats(ctx, query, args)
			}
			// Hybrid projection + unprojected tail union (100% exact even under live traffic)
			query := `
				SELECT pathname, SUM(cnt) AS total_views
				FROM (
					SELECT pathname, SUM(pageviews) AS cnt
					FROM daily_page_metrics
					WHERE site_id = ?` + pw.dayClause + `
					GROUP BY pathname
					UNION ALL
					SELECT pathname, COUNT(*) AS cnt
					FROM events
					WHERE seq > ?
					  AND event_name = '$pageview'
					  AND site_id = ?` + pw.localDayClause + `
					GROUP BY pathname
				)
				GROUP BY pathname
				ORDER BY total_views DESC, pathname ASC
				LIMIT ?
			`
			args := make([]any, 0, 4+len(pw.dayArgs)+len(pw.localDayArgs))
			args = append(args, siteKey)
			args = append(args, pw.dayArgs...)
			args = append(args, pw.lastSeq, siteKey)
			args = append(args, pw.localDayArgs...)
			args = append(args, limit)
			return r.scanPageStats(ctx, query, args)
		}
	}

	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	dimClause, dimArgs := r.filterClause(filter)
	query := `
	SELECT pathname, COUNT(*) AS pageviews
	FROM events
	WHERE event_name = '$pageview'
	  AND site_id = ?` + timeClause + dimClause + `
	GROUP BY pathname
	ORDER BY pageviews DESC, pathname ASC
	LIMIT ?
	`
	args := make([]any, 0, 2+len(timeArgs)+len(dimArgs))
	args = append(args, siteKey)
	args = append(args, timeArgs...)
	args = append(args, dimArgs...)
	args = append(args, limit)
	return r.scanPageStats(ctx, query, args)
}

func (r *SqliteRepository) scanPageStats(ctx context.Context, query string, args []any) ([]core.PageStat, error) {
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := []core.PageStat{}
	for rows.Next() {
		var s core.PageStat
		if err := rows.Scan(&s.URL, &s.Pageviews); err != nil {
			return nil, err
		}
		results = append(results, s)
	}
	return results, rows.Err()
}

func (r *SqliteRepository) GetEntryExitPages(
	ctx context.Context,
	siteKey, from, to string,
	limit int,
	filter core.QueryFilter,
) ([]core.PageStat, []core.PageStat, error) {
	if limit <= 0 {
		limit = 10
	}
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, nil, err
	}
	dimClause, dimArgs := r.filterClause(filter)

	baseCTE := `
	WITH ordered AS (
		SELECT
			session_id,
			pathname,
			ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY occurred_at_us ASC, seq ASC) AS rn_first,
			ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY occurred_at_us DESC, seq DESC) AS rn_last
		FROM events
		WHERE event_name = '$pageview'
		  AND session_id != ''
		  AND site_id = ?` + timeClause + dimClause + `
	)
	`
	args := make([]any, 0, 2+len(timeArgs)+len(dimArgs))
	args = append(args, siteKey)
	args = append(args, timeArgs...)
	args = append(args, dimArgs...)
	args = append(args, limit)

	entries, err := r.scanPageStats(ctx, baseCTE+`
		SELECT pathname, COUNT(*) AS cnt
		FROM ordered
		WHERE rn_first = 1
		GROUP BY pathname
		ORDER BY cnt DESC, pathname ASC
		LIMIT ?
	`, args)
	if err != nil {
		return nil, nil, err
	}

	exits, err := r.scanPageStats(ctx, baseCTE+`
		SELECT pathname, COUNT(*) AS cnt
		FROM ordered
		WHERE rn_last = 1
		GROUP BY pathname
		ORDER BY cnt DESC, pathname ASC
		LIMIT ?
	`, args)
	if err != nil {
		return nil, nil, err
	}
	return entries, exits, nil
}

func (r *SqliteRepository) GetTopReferrers(ctx context.Context, siteKey, from, to string, limit int) ([]core.ReferrerStat, error) {
	return r.GetTopReferrersFiltered(ctx, siteKey, from, to, limit, core.QueryFilter{})
}

func (r *SqliteRepository) GetTopReferrersFiltered(
	ctx context.Context,
	siteKey, from, to string,
	limit int,
	filter core.QueryFilter,
) ([]core.ReferrerStat, error) {
	if limit <= 0 {
		limit = -1
	}
	// Use projected daily_referrer_visitors fast path when exact and unfiltered.
	if !filter.HasDimensionFilter() {
		pw, err := r.projectionDayWindow(ctx, from, to)
		if err != nil {
			return nil, err
		}
		if pw.usable && pw.lag == 0 {
			query := `
				SELECT referrer_host, COUNT(DISTINCT visitor_id) AS visitors
				FROM daily_referrer_visitors
				WHERE site_id = ?` + pw.dayClause + `
				GROUP BY referrer_host
				ORDER BY visitors DESC, referrer_host ASC
				LIMIT ?
			`
			args := append([]any{siteKey}, pw.dayArgs...)
			args = append(args, limit)
			return r.scanReferrerStats(ctx, query, args)
		}
	}

	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	dimClause, dimArgs := r.filterClause(filter)
	query := `
	SELECT referrer_host, COUNT(DISTINCT NULLIF(visitor_id, '')) AS visitors
	FROM events
	WHERE event_name = '$pageview'
	  AND site_id = ?
	  AND referrer_host != ''` + timeClause + dimClause + `
	GROUP BY referrer_host
	ORDER BY visitors DESC, referrer_host ASC
	LIMIT ?
	`
	args := make([]any, 0, 2+len(timeArgs)+len(dimArgs))
	args = append(args, siteKey)
	args = append(args, timeArgs...)
	args = append(args, dimArgs...)
	args = append(args, limit)
	return r.scanReferrerStats(ctx, query, args)
}

func (r *SqliteRepository) scanReferrerStats(ctx context.Context, query string, args []any) ([]core.ReferrerStat, error) {
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := []core.ReferrerStat{}
	for rows.Next() {
		var result core.ReferrerStat
		if err := rows.Scan(&result.Referrer, &result.Visitors); err != nil {
			return nil, err
		}
		results = append(results, result)
	}
	return results, rows.Err()
}

// Single-pass vitals scanner shared by GetVitals, GetVitalDistributions, and GetPerformanceScore.
func (r *SqliteRepository) scanVitals(
	ctx context.Context,
	siteKey, from, to string,
) ([]core.VitalStat, []core.VitalDistribution, error) {
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, nil, err
	}
	query := `
	SELECT
		json_extract(properties, '$.$name') AS name,
		CAST(json_extract(properties, '$.$val') AS REAL) AS value
	FROM events
	WHERE event_name = '$web_vital'
	  AND site_id = ?` + timeClause + `
	`
	args := append([]any{siteKey}, timeArgs...)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	valuesByMetric := map[string][]float64{}
	byName := map[string]*core.VitalDistribution{}

	for rows.Next() {
		var name sql.NullString
		var value sql.NullFloat64
		if err := rows.Scan(&name, &value); err != nil {
			return nil, nil, err
		}
		if !name.Valid || !value.Valid {
			continue
		}
		metricName := name.String
		metricVal := value.Float64
		valuesByMetric[metricName] = append(valuesByMetric[metricName], metricVal)

		if vitalThresholds[metricName] != [2]float64{} {
			dist := byName[metricName]
			if dist == nil {
				dist = &core.VitalDistribution{Name: metricName}
				byName[metricName] = dist
			}
			dist.Total++
			switch classifyVital(metricName, metricVal) {
			case "good":
				dist.Good++
			case "needs-improvement":
				dist.NeedsImprovement++
			case "poor":
				dist.Poor++
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	names := make([]string, 0, len(valuesByMetric))
	for name := range valuesByMetric {
		names = append(names, name)
	}
	sort.Strings(names)

	vitals := make([]core.VitalStat, 0, len(names))
	for _, name := range names {
		values := valuesByMetric[name]
		sort.Float64s(values)
		vitals = append(vitals, core.VitalStat{
			Name:  name,
			Value: percentile75(values),
		})
	}

	distributions := make([]core.VitalDistribution, 0, len(byName))
	for _, name := range []string{"LCP", "INP", "CLS"} {
		if dist := byName[name]; dist != nil {
			distributions = append(distributions, *dist)
		}
	}
	return vitals, distributions, nil
}

func (r *SqliteRepository) GetVitals(ctx context.Context, siteKey, from, to string) ([]core.VitalStat, error) {
	vitals, _, err := r.scanVitals(ctx, siteKey, from, to)
	return vitals, err
}

func (r *SqliteRepository) GetVitalDistributions(ctx context.Context, siteKey, from, to string) ([]core.VitalDistribution, error) {
	_, distributions, err := r.scanVitals(ctx, siteKey, from, to)
	return distributions, err
}

func (r *SqliteRepository) GetPagePerformance(ctx context.Context, siteKey, from, to string, limit int) ([]core.PagePerformanceStat, error) {
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	vitalsQuery := `
	SELECT
		pathname,
		json_extract(properties, '$.$name') AS name,
		CAST(json_extract(properties, '$.$val') AS REAL) AS value
	FROM events
	WHERE event_name = '$web_vital'
	  AND pathname != ''
	  AND site_id = ?` + timeClause + `
	`
	args := append([]any{siteKey}, timeArgs...)
	rows, err := r.db.QueryContext(ctx, vitalsQuery, args...)
	if err != nil {
		return nil, err
	}

	valuesByURL := map[string]map[string][]float64{}
	for rows.Next() {
		var pageURL string
		var name sql.NullString
		var value sql.NullFloat64
		if err := rows.Scan(&pageURL, &name, &value); err != nil {
			rows.Close()
			return nil, err
		}
		if !name.Valid || !value.Valid || vitalThresholds[name.String] == [2]float64{} {
			continue
		}
		if valuesByURL[pageURL] == nil {
			valuesByURL[pageURL] = map[string][]float64{}
		}
		valuesByURL[pageURL][name.String] = append(valuesByURL[pageURL][name.String], value.Float64)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	trafficByURL := map[string]int{}
	pages, err := r.GetTopPages(ctx, siteKey, from, to, 1000)
	if err != nil {
		return nil, err
	}
	for _, p := range pages {
		trafficByURL[p.URL] = p.Pageviews
	}

	results := make([]core.PagePerformanceStat, 0, len(valuesByURL))
	for pageURL, metrics := range valuesByURL {
		result := core.PagePerformanceStat{
			URL:     pageURL,
			Traffic: trafficByURL[pageURL],
		}
		for name, values := range metrics {
			sort.Float64s(values)
			value := percentile75(values)
			switch name {
			case "LCP":
				result.LCP = float64Pointer(value)
			case "INP":
				result.INP = float64Pointer(value)
			case "CLS":
				result.CLS = float64Pointer(value)
			}
		}
		results = append(results, result)
	}

	sort.Slice(results, func(i, j int) bool {
		leftSeverity := pagePerformanceSeverity(results[i])
		rightSeverity := pagePerformanceSeverity(results[j])
		if leftSeverity != rightSeverity {
			return leftSeverity > rightSeverity
		}
		if results[i].Traffic != results[j].Traffic {
			return results[i].Traffic > results[j].Traffic
		}
		return results[i].URL < results[j].URL
	})

	if limit > 0 && len(results) > limit {
		results = results[:limit]
	}
	return results, nil
}

// GetPerformanceScore runs a single scan over $web_vital instead of two redundant scans.
func (r *SqliteRepository) GetPerformanceScore(ctx context.Context, siteKey, from, to string) (*core.PerformanceScore, error) {
	vitals, distributions, err := r.scanVitals(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}

	metricScores := map[string]int{}
	scoreTotal := 0
	for _, vital := range vitals {
		if vitalThresholds[vital.Name] == [2]float64{} {
			continue
		}
		score := vitalMetricScore(vital.Name, vital.Value)
		metricScores[vital.Name] = score
		scoreTotal += score
	}

	sampleSize := 0
	for _, distribution := range distributions {
		sampleSize += distribution.Total
	}

	overall := 0
	if len(metricScores) > 0 {
		overall = int(math.Round(float64(scoreTotal) / float64(len(metricScores))))
	}
	return &core.PerformanceScore{
		Score:        overall,
		Rating:       scoreRating(overall, len(metricScores) > 0),
		MetricScores: metricScores,
		SampleSize:   sampleSize,
	}, nil
}

func (r *SqliteRepository) GetCustomEvents(ctx context.Context, siteKey, from, to string) (*core.CustomEventsResult, error) {
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	// Uses partial index idx_events_custom_site_time for fast narrow scan.
	summaryQuery := `
	SELECT
		COUNT(*) AS total_events,
		COUNT(DISTINCT NULLIF(visitor_id, '')) AS unique_users,
		COUNT(DISTINCT NULLIF(session_id, '')) AS event_sessions
	FROM events
	WHERE event_name != ''
	  AND event_name NOT LIKE '$%'
	  AND site_id = ?` + timeClause + `
	`
	var summary core.CustomEventSummary
	var eventSessions int
	args := append([]any{siteKey}, timeArgs...)
	if err := r.db.QueryRowContext(ctx, summaryQuery, args...).Scan(
		&summary.TotalEvents, &summary.UniqueUsers, &eventSessions,
	); err != nil {
		return nil, err
	}

	stats, err := r.GetStats(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	if stats.Sessions > 0 {
		summary.ConversionRate = math.Round((float64(eventSessions)/float64(stats.Sessions))*1000) / 10
	}

	eventsQuery := `
	SELECT
		event_name,
		COUNT(*) AS total_count,
		COUNT(DISTINCT NULLIF(visitor_id, '')) AS unique_users
	FROM events
	WHERE event_name != ''
	  AND event_name NOT LIKE '$%'
	  AND site_id = ?` + timeClause + `
	GROUP BY event_name
	ORDER BY total_count DESC, event_name ASC
	`
	rows, err := r.db.QueryContext(ctx, eventsQuery, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	events := []core.CustomEventStat{}
	for rows.Next() {
		var event core.CustomEventStat
		if err := rows.Scan(&event.EventName, &event.TotalCount, &event.UniqueUsers); err != nil {
			return nil, err
		}
		events = append(events, event)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return &core.CustomEventsResult{Summary: summary, Events: events}, nil
}

func (r *SqliteRepository) GetCustomEventTimeSeries(
	ctx context.Context,
	siteKey, eventName, from, to string,
) ([]core.CustomEventTimeSeriesBucket, error) {
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	query := `
	SELECT
		local_day AS day,
		COUNT(*) AS count
	FROM events
	WHERE event_name = ?
	  AND event_name NOT LIKE '$%'
	  AND site_id = ?` + timeClause + `
	GROUP BY day
	ORDER BY day ASC
	`
	args := append([]any{eventName, siteKey}, timeArgs...)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := []core.CustomEventTimeSeriesBucket{}
	for rows.Next() {
		var bucket core.CustomEventTimeSeriesBucket
		if err := rows.Scan(&bucket.Date, &bucket.Count); err != nil {
			return nil, err
		}
		results = append(results, bucket)
	}
	return results, rows.Err()
}

// GetCustomEventProperties inspects JSON event properties via json_each(properties).
func (r *SqliteRepository) GetCustomEventProperties(
	ctx context.Context,
	siteKey, eventName, from, to string,
) ([]core.PropertyBreakdown, error) {
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	query := `
	SELECT
		je.key AS prop_key,
		COALESCE(CAST(je.value AS TEXT), 'null') AS prop_val,
		COUNT(*) AS cnt,
		COUNT(DISTINCT NULLIF(e.visitor_id, '')) AS unique_users
	FROM events e, json_each(e.properties) je
	WHERE e.event_name = ?
	  AND e.site_id = ?
	  AND je.type IN ('text', 'integer', 'real', 'true', 'false')` + timeClause + `
	GROUP BY je.key, prop_val
	ORDER BY je.key ASC, cnt DESC, prop_val ASC
	`
	args := append([]any{eventName, siteKey}, timeArgs...)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byKey := map[string]*core.PropertyBreakdown{}
	keyOrder := []string{}
	for rows.Next() {
		var key, val string
		var cnt, uniqueUsers int
		if err := rows.Scan(&key, &val, &cnt, &uniqueUsers); err != nil {
			return nil, err
		}
		if strings.HasPrefix(key, "$") {
			continue
		}
		b := byKey[key]
		if b == nil {
			b = &core.PropertyBreakdown{Key: key}
			byKey[key] = b
			keyOrder = append(keyOrder, key)
		}
		b.Total += cnt
		if len(b.Values) < 12 {
			b.Values = append(b.Values, core.PropertyValueStat{
				Value:       val,
				Count:       cnt,
				UniqueUsers: uniqueUsers,
			})
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	results := make([]core.PropertyBreakdown, 0, len(keyOrder))
	for _, k := range keyOrder {
		b := byKey[k]
		if b.Total > 0 {
			for i := range b.Values {
				b.Values[i].Share = round1(float64(b.Values[i].Count) / float64(b.Total) * 100)
			}
		}
		results = append(results, *b)
	}
	sort.Slice(results, func(i, j int) bool {
		if results[i].Total != results[j].Total {
			return results[i].Total > results[j].Total
		}
		return results[i].Key < results[j].Key
	})
	if len(results) > 12 {
		results = results[:12]
	}
	return results, nil
}

func (r *SqliteRepository) GetErrorGroups(
	ctx context.Context,
	siteKey, from, to string,
	limit int,
) ([]core.ErrorGroup, error) {
	if limit <= 0 {
		limit = 25
	}
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	query := `
	SELECT
		COALESCE(NULLIF(json_extract(properties, '$.$fingerprint'), ''), COALESCE(json_extract(properties, '$.$message'), 'Unknown error')) AS fp,
		COALESCE(json_extract(properties, '$.$message'), 'Unknown error') AS msg,
		COALESCE(json_extract(properties, '$.$type'), 'Error') AS err_type,
		pathname,
		COALESCE(json_extract(properties, '$.$stack'), '') AS stack_sample,
		COUNT(*) AS occurrences,
		COUNT(DISTINCT NULLIF(visitor_id, '')) AS unique_users,
		MIN(occurred_at_us) AS first_seen,
		MAX(occurred_at_us) AS last_seen
	FROM events
	WHERE event_name = '$exception'
	  AND site_id = ?` + timeClause + `
	GROUP BY fp
	ORDER BY occurrences DESC, last_seen DESC
	LIMIT ?
	`
	args := append([]any{siteKey}, timeArgs...)
	args = append(args, limit)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := []core.ErrorGroup{}
	for rows.Next() {
		var g core.ErrorGroup
		var firstUS, lastUS int64
		if err := rows.Scan(
			&g.Fingerprint, &g.Message, &g.ErrorType, &g.TopURL, &g.StackSample,
			&g.Occurrences, &g.UniqueUsers, &firstUS, &lastUS,
		); err != nil {
			return nil, err
		}
		g.FirstSeen = time.UnixMicro(firstUS).UTC()
		g.LastSeen = time.UnixMicro(lastUS).UTC()
		results = append(results, g)
	}
	return results, rows.Err()
}

func (r *SqliteRepository) GetPageviewsTimeSeries(ctx context.Context, siteKey, from, to string) ([]core.TimeSeriesBucket, error) {
	pw, err := r.projectionDayWindow(ctx, from, to)
	if err != nil {
		return nil, err
	}
	if pw.usable {
		if pw.lag == 0 {
			return r.projectedTimeSeries(ctx, "daily_site_metrics", "SUM(pageviews)", siteKey, pw.dayClause, pw.dayArgs)
		}
		query := `
			SELECT day, SUM(cnt) AS total_views
			FROM (
				SELECT day, SUM(pageviews) AS cnt
				FROM daily_site_metrics
				WHERE site_id = ?` + pw.dayClause + `
				GROUP BY day
				UNION ALL
				SELECT local_day AS day, COUNT(*) AS cnt
				FROM events
				WHERE seq > ?
				  AND event_name = '$pageview'
				  AND site_id = ?` + pw.localDayClause + `
				GROUP BY local_day
			)
			GROUP BY day
			ORDER BY day ASC
		`
		args := make([]any, 0, 3+len(pw.dayArgs)+len(pw.localDayArgs))
		args = append(args, siteKey)
		args = append(args, pw.dayArgs...)
		args = append(args, pw.lastSeq, siteKey)
		args = append(args, pw.localDayArgs...)
		rows, queryErr := r.db.QueryContext(ctx, query, args...)
		if queryErr != nil {
			return nil, queryErr
		}
		defer rows.Close()
		var results []core.TimeSeriesBucket
		for rows.Next() {
			var b core.TimeSeriesBucket
			if scanErr := rows.Scan(&b.Date, &b.Pageviews); scanErr != nil {
				return nil, scanErr
			}
			results = append(results, b)
		}
		return results, rows.Err()
	}

	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	query := `
	SELECT
		local_day AS day,
		COUNT(*) AS pageviews
	FROM events
	WHERE event_name = '$pageview'
	  AND site_id = ?` + timeClause + `
	GROUP BY day
	ORDER BY day ASC
	`
	args := append([]any{siteKey}, timeArgs...)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []core.TimeSeriesBucket
	for rows.Next() {
		var b core.TimeSeriesBucket
		if err := rows.Scan(&b.Date, &b.Pageviews); err != nil {
			return nil, err
		}
		results = append(results, b)
	}
	return results, rows.Err()
}

func (r *SqliteRepository) GetUniqueVisitorsTimeSeries(ctx context.Context, siteKey, from, to string) ([]core.TimeSeriesBucket, error) {
	pw, err := r.projectionDayWindow(ctx, from, to)
	if err != nil {
		return nil, err
	}
	if pw.usable && pw.lag == 0 {
		return r.projectedTimeSeries(ctx, "daily_visitors", "COUNT(*)", siteKey, pw.dayClause, pw.dayArgs)
	}
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	query := `
	SELECT
		local_day AS day,
		COUNT(DISTINCT visitor_id) AS unique_visitors
	FROM events
	WHERE event_name = '$pageview'
	  AND site_id = ?` + timeClause + `
	GROUP BY day
	ORDER BY day ASC
	`
	args := append([]any{siteKey}, timeArgs...)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []core.TimeSeriesBucket
	for rows.Next() {
		var b core.TimeSeriesBucket
		if err := rows.Scan(&b.Date, &b.UniqueVisitors); err != nil {
			return nil, err
		}
		results = append(results, b)
	}
	return results, rows.Err()
}

func (r *SqliteRepository) GetSessionsTimeSeries(ctx context.Context, siteKey, from, to string) ([]core.TimeSeriesBucket, error) {
	pw, err := r.projectionDayWindow(ctx, from, to)
	if err != nil {
		return nil, err
	}
	if pw.usable && pw.lag == 0 {
		return r.projectedTimeSeries(ctx, "daily_sessions", "COUNT(*)", siteKey, pw.dayClause, pw.dayArgs)
	}
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	query := `
	SELECT
		local_day AS day,
		COUNT(DISTINCT session_id) AS sessions
	FROM events
	WHERE event_name = '$pageview'
	  AND site_id = ?` + timeClause + `
	GROUP BY day
	ORDER BY day ASC
	`
	args := append([]any{siteKey}, timeArgs...)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []core.TimeSeriesBucket
	for rows.Next() {
		var b core.TimeSeriesBucket
		if err := rows.Scan(&b.Date, &b.Sessions); err != nil {
			return nil, err
		}
		results = append(results, b)
	}
	return results, rows.Err()
}

// GetCombinedTimeSeries returns pageviews, uniqueVisitors, and sessions in a single pass
// and supports hourly granularity for <=48h windows (fixing the 24h chart bug).
func (r *SqliteRepository) GetCombinedTimeSeries(
	ctx context.Context,
	siteKey, from, to string,
	filter core.QueryFilter,
) ([]core.TimeSeriesBucket, string, error) {
	granularity := strings.ToLower(strings.TrimSpace(filter.Granularity))
	loc, err := r.siteLocationOrUTC(ctx, siteKey)
	if err != nil {
		return nil, "day", err
	}
	if granularity == "" && from != "" && to != "" {
		startT, err1 := parseAnalyticsTime(from, false, loc)
		endT, err2 := parseAnalyticsTime(to, true, loc)
		if err1 == nil && err2 == nil && endT.Sub(startT) <= 48*time.Hour {
			granularity = "hour"
		}
	}
	if granularity != "hour" {
		granularity = "day"
	}

	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, granularity, err
	}
	dimClause, dimArgs := r.filterClause(filter)

	if granularity == "hour" {
		query := `
		SELECT occurred_at_us, visitor_id, session_id
		FROM events
		WHERE event_name = '$pageview'
		  AND site_id = ?` + timeClause + dimClause + `
		ORDER BY occurred_at_us ASC
		`
		args := make([]any, 0, 1+len(timeArgs)+len(dimArgs))
		args = append(args, siteKey)
		args = append(args, timeArgs...)
		args = append(args, dimArgs...)

		rows, err := r.db.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, granularity, err
		}
		defer rows.Close()

		type hourAgg struct {
			pageviews int
			visitors  map[string]struct{}
			sessions  map[string]struct{}
		}
		buckets := map[string]*hourAgg{}
		keys := []string{}
		for rows.Next() {
			var tsUS int64
			var vid, sid string
			if err := rows.Scan(&tsUS, &vid, &sid); err != nil {
				return nil, granularity, err
			}
			hourKey := time.UnixMicro(tsUS).In(loc).Format("2006-01-02 15:00")
			agg := buckets[hourKey]
			if agg == nil {
				agg = &hourAgg{visitors: map[string]struct{}{}, sessions: map[string]struct{}{}}
				buckets[hourKey] = agg
				keys = append(keys, hourKey)
			}
			agg.pageviews++
			if vid != "" {
				agg.visitors[vid] = struct{}{}
			}
			if sid != "" {
				agg.sessions[sid] = struct{}{}
			}
		}
		if err := rows.Err(); err != nil {
			return nil, granularity, err
		}
		sort.Strings(keys)
		out := make([]core.TimeSeriesBucket, 0, len(keys))
		for _, k := range keys {
			agg := buckets[k]
			out = append(out, core.TimeSeriesBucket{
				Date:           k,
				Pageviews:      agg.pageviews,
				UniqueVisitors: len(agg.visitors),
				Sessions:       len(agg.sessions),
			})
		}
		return out, "hour", nil
	}

	// Daily combined query (fast single scan or projection join when lag == 0 and unfiltered).
	if !filter.HasDimensionFilter() {
		pw, err := r.projectionDayWindow(ctx, from, to)
		if err != nil {
			return nil, "day", err
		}
		if pw.usable && pw.lag == 0 {
			pvRows, err := r.projectedTimeSeries(ctx, "daily_site_metrics", "SUM(pageviews)", siteKey, pw.dayClause, pw.dayArgs)
			if err != nil {
				return nil, "day", err
			}
			uvRows, err := r.projectedTimeSeries(ctx, "daily_visitors", "COUNT(*)", siteKey, pw.dayClause, pw.dayArgs)
			if err != nil {
				return nil, "day", err
			}
			ssRows, err := r.projectedTimeSeries(ctx, "daily_sessions", "COUNT(*)", siteKey, pw.dayClause, pw.dayArgs)
			if err != nil {
				return nil, "day", err
			}
			merged := map[string]*core.TimeSeriesBucket{}
			for _, b := range pvRows {
				merged[b.Date] = &core.TimeSeriesBucket{Date: b.Date, Pageviews: b.Pageviews}
			}
			for _, b := range uvRows {
				if merged[b.Date] == nil {
					merged[b.Date] = &core.TimeSeriesBucket{Date: b.Date}
				}
				merged[b.Date].UniqueVisitors = b.UniqueVisitors
			}
			for _, b := range ssRows {
				if merged[b.Date] == nil {
					merged[b.Date] = &core.TimeSeriesBucket{Date: b.Date}
				}
				merged[b.Date].Sessions = b.Sessions
			}
			days := make([]string, 0, len(merged))
			for d := range merged {
				days = append(days, d)
			}
			sort.Strings(days)
			out := make([]core.TimeSeriesBucket, 0, len(days))
			for _, d := range days {
				out = append(out, *merged[d])
			}
			return out, "day", nil
		}
	}

	query := `
	SELECT
		local_day AS day,
		COUNT(*) AS pageviews,
		COUNT(DISTINCT visitor_id) AS unique_visitors,
		COUNT(DISTINCT session_id) AS sessions
	FROM events
	WHERE event_name = '$pageview'
	  AND site_id = ?` + timeClause + dimClause + `
	GROUP BY day
	ORDER BY day ASC
	`
	args := make([]any, 0, 1+len(timeArgs)+len(dimArgs))
	args = append(args, siteKey)
	args = append(args, timeArgs...)
	args = append(args, dimArgs...)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, "day", err
	}
	defer rows.Close()

	results := []core.TimeSeriesBucket{}
	for rows.Next() {
		var b core.TimeSeriesBucket
		if err := rows.Scan(&b.Date, &b.Pageviews, &b.UniqueVisitors, &b.Sessions); err != nil {
			return nil, "day", err
		}
		results = append(results, b)
	}
	return results, "day", rows.Err()
}

func (r *SqliteRepository) projectedTimeSeries(
	ctx context.Context,
	table, aggregate, siteID, dayClause string,
	dayArgs []any,
) ([]core.TimeSeriesBucket, error) {
	query := "SELECT day, " + aggregate + " FROM " + table +
		" WHERE site_id = ?" + dayClause + " GROUP BY day ORDER BY day ASC"
	args := append([]any{siteID}, dayArgs...)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var results []core.TimeSeriesBucket
	for rows.Next() {
		var bucket core.TimeSeriesBucket
		var value int
		if err := rows.Scan(&bucket.Date, &value); err != nil {
			return nil, err
		}
		switch table {
		case "daily_site_metrics":
			bucket.Pageviews = value
		case "daily_visitors":
			bucket.UniqueVisitors = value
		case "daily_sessions":
			bucket.Sessions = value
		}
		results = append(results, bucket)
	}
	return results, rows.Err()
}

func (r *SqliteRepository) GetDevices(ctx context.Context, siteKey, from, to string) ([]core.DeviceStat, error) {
	return r.GetDevicesFiltered(ctx, siteKey, from, to, core.QueryFilter{})
}

func (r *SqliteRepository) GetDevicesFiltered(
	ctx context.Context,
	siteKey, from, to string,
	filter core.QueryFilter,
) ([]core.DeviceStat, error) {
	timeClause, timeArgs, err := r.analyticsWindow(ctx, siteKey, from, to)
	if err != nil {
		return nil, err
	}
	dimClause, dimArgs := r.filterClause(filter)
	query := `
	SELECT
		CASE
			WHEN screen_width < 768  THEN 'Mobile'
			WHEN screen_width < 1024 THEN 'Tablet'
			ELSE 'Desktop'
		END AS device,
		COUNT(*) AS count
	FROM events
	WHERE event_name = '$pageview'
	  AND site_id = ?` + timeClause + dimClause + `
	GROUP BY device
	ORDER BY count DESC
	`
	args := make([]any, 0, 1+len(timeArgs)+len(dimArgs))
	args = append(args, siteKey)
	args = append(args, timeArgs...)
	args = append(args, dimArgs...)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := []core.DeviceStat{}
	for rows.Next() {
		var s core.DeviceStat
		if err := rows.Scan(&s.Device, &s.Count); err != nil {
			return nil, err
		}
		results = append(results, s)
	}
	return results, rows.Err()
}

func (r *SqliteRepository) GetSites(ctx context.Context) ([]core.SiteStat, error) {
	query := `
	SELECT
		s.id,
		s.name,
		COALESCE(MAX(CASE WHEN d.is_primary = 1 THEN d.hostname END), MIN(d.hostname), ''),
		COALESCE(GROUP_CONCAT(d.hostname), ''),
		s.timezone,
		s.retention_days
	FROM sites s
	LEFT JOIN site_domains d ON d.site_id = s.id
	WHERE s.disabled_at_us IS NULL
	GROUP BY s.id, s.name, s.timezone, s.retention_days
	ORDER BY s.id ASC
	`
	rows, err := r.db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := []core.SiteStat{}
	for rows.Next() {
		var s core.SiteStat
		var domainsCSV string
		if err := rows.Scan(
			&s.SiteID, &s.Name, &s.Domain, &domainsCSV, &s.Timezone, &s.RetentionDays,
		); err != nil {
			return nil, err
		}
		s.Domains = splitDomains(domainsCSV)
		results = append(results, s)
	}
	return results, rows.Err()
}

func percentile75(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}

	index := int(math.Ceil(0.75*float64(len(values)))) - 1
	if index < 0 {
		index = 0
	}
	if index >= len(values) {
		index = len(values) - 1
	}
	return values[index]
}

var vitalThresholds = map[string][2]float64{
	"LCP": {2500, 4000},
	"INP": {200, 500},
	"CLS": {0.1, 0.25},
}

func classifyVital(name string, value float64) string {
	thresholds, ok := vitalThresholds[name]
	if !ok {
		return ""
	}
	if value <= thresholds[0] {
		return "good"
	}
	if value <= thresholds[1] {
		return "needs-improvement"
	}
	return "poor"
}

func pagePerformanceSeverity(page core.PagePerformanceStat) int {
	severity := 0
	for name, value := range map[string]*float64{
		"LCP": page.LCP,
		"INP": page.INP,
		"CLS": page.CLS,
	} {
		if value == nil {
			continue
		}
		switch classifyVital(name, *value) {
		case "poor":
			severity += 2
		case "needs-improvement":
			severity++
		}
	}
	return severity
}

func vitalMetricScore(name string, value float64) int {
	thresholds, ok := vitalThresholds[name]
	if !ok || value < 0 {
		return 0
	}

	good := thresholds[0]
	poor := thresholds[1]
	var score float64
	switch {
	case value <= good:
		score = 100 - 10*(value/good)
	case value <= poor:
		score = 90 - 40*((value-good)/(poor-good))
	default:
		score = 50 - 50*((value-poor)/poor)
	}
	return int(math.Round(math.Max(0, math.Min(100, score))))
}

func scoreRating(score int, hasData bool) string {
	if !hasData {
		return "unknown"
	}
	if score >= 90 {
		return "good"
	}
	if score >= 50 {
		return "needs-improvement"
	}
	return "poor"
}

func float64Pointer(value float64) *float64 {
	return &value
}

func splitDomains(csv string) []string {
	if csv == "" {
		return nil
	}

	parts := strings.Split(csv, ",")
	domains := make([]string, 0, len(parts))
	seen := map[string]struct{}{}
	for _, part := range parts {
		domain := strings.TrimSpace(part)
		if domain == "" {
			continue
		}
		if _, ok := seen[domain]; ok {
			continue
		}
		seen[domain] = struct{}{}
		domains = append(domains, domain)
	}
	sort.Strings(domains)
	return domains
}
