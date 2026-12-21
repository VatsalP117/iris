package api

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VatsalP117/iris/pkg/core"
)

type Handler struct {
	Repo       core.EventRepository
	Live       *LiveHub
	adminToken string
	debugLogs  bool
}

func NewHandler(repo core.EventRepository) *Handler {
	return &Handler{Repo: repo, Live: NewLiveHub()}
}

func NewHandlerWithAdminToken(repo core.EventRepository, adminToken string) *Handler {
	return &Handler{Repo: repo, Live: NewLiveHub(), adminToken: strings.TrimSpace(adminToken)}
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func requireMethod(w http.ResponseWriter, r *http.Request, allowed ...string) bool {
	for _, m := range allowed {
		if r.Method == m {
			return true
		}
	}
	w.Header().Set("Allow", strings.Join(allowed, ", "))
	http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	return false
}

func writeQueryError(w http.ResponseWriter, tag string, err error) {
	if errors.Is(err, core.ErrInvalidQuery) {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if errors.Is(err, core.ErrSiteNotFound) || errors.Is(err, core.ErrNotFound) {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	if errors.Is(err, core.ErrDomainTaken) {
		http.Error(w, err.Error(), http.StatusConflict)
		return
	}
	log.Printf("[%s] query error: %v", tag, err)
	http.Error(w, "Query failed", http.StatusInternalServerError)
}

type statsQuery struct {
	SiteID string
	From   string
	To     string
	Filter core.QueryFilter
}

func parseStatsQuery(w http.ResponseWriter, r *http.Request) (statsQuery, bool) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	if siteID == "" {
		siteID = q.Get("domain")
	}
	if siteID == "" {
		http.Error(w, "site_id is required", http.StatusBadRequest)
		return statsQuery{}, false
	}
	return statsQuery{
		SiteID: siteID,
		From:   q.Get("from"),
		To:     q.Get("to"),
		Filter: core.QueryFilter{
			Page:        strings.TrimSpace(q.Get("page")),
			Referrer:    strings.TrimSpace(q.Get("referrer")),
			Device:      strings.TrimSpace(q.Get("device")),
			Granularity: strings.TrimSpace(q.Get("granularity")),
		},
	}, true
}

const maxBodyBytes = 1 << 20 // 1 MiB

func decodeJSONBody(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			http.Error(w, "Request body too large", http.StatusRequestEntityTooLarge)
			return false
		}
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return false
	}
	return true
}

func (h *Handler) requireAdminAuth(w http.ResponseWriter, r *http.Request) bool {
	if h.adminToken == "" {
		http.Error(w, "Site management is disabled until IRIS_ADMIN_TOKEN is configured", http.StatusServiceUnavailable)
		return false
	}
	provided, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || len(provided) != len(h.adminToken) || subtle.ConstantTimeCompare([]byte(provided), []byte(h.adminToken)) != 1 {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return false
	}
	return true
}

func (h *Handler) TrackEvent(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodPost) {
		return
	}
	var event core.Event
	if !decodeJSONBody(w, r, &event) {
		return
	}

	if err := h.prepareIncomingEvent(
		r.Context(), &event, time.Now().UTC(), r.Header.Get("Origin"),
	); err != nil {
		writeIngestError(w, err)
		return
	}

	if err := h.Repo.Insert(r.Context(), &event); err != nil {
		log.Printf("[TrackEvent] DB Insert error: %v", err)
		http.Error(w, "Failed to save event", http.StatusInternalServerError)
		return
	}

	if h.Live != nil {
		h.Live.Publish(&event)
	}
	if h.debugLogs {
		log.Printf("[TrackEvent] OK: %s (site=%s)", event.EventName, event.SiteID)
	}
	w.WriteHeader(http.StatusAccepted)
}

const maxBatchSize = 50

func (h *Handler) TrackBatchEvents(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodPost) {
		return
	}
	var events []core.Event
	if !decodeJSONBody(w, r, &events) {
		return
	}

	if len(events) == 0 {
		w.WriteHeader(http.StatusAccepted)
		return
	}

	if len(events) > maxBatchSize {
		http.Error(w, "Batch too large", http.StatusRequestEntityTooLarge)
		return
	}

	now := time.Now().UTC()
	ptrs := make([]*core.Event, len(events))
	for i := range events {
		if err := h.prepareIncomingEvent(r.Context(), &events[i], now, r.Header.Get("Origin")); err != nil {
			writeIngestError(w, fmt.Errorf("event %d: %w", i, err))
			return
		}
		ptrs[i] = &events[i]
	}

	if err := h.Repo.InsertBatch(r.Context(), ptrs); err != nil {
		log.Printf("[TrackBatchEvents] DB InsertBatch error: %v", err)
		http.Error(w, "Failed to save events", http.StatusInternalServerError)
		return
	}

	if h.Live != nil {
		for _, evt := range ptrs {
			h.Live.Publish(evt)
		}
	}
	w.WriteHeader(http.StatusAccepted)
}

func writeIngestError(w http.ResponseWriter, err error) {
	status := http.StatusBadRequest
	if errors.Is(err, core.ErrSiteNotFound) {
		status = http.StatusNotFound
	} else if errors.Is(err, core.ErrDomainNotAllowed) {
		status = http.StatusForbidden
	}
	http.Error(w, err.Error(), status)
}

func (h *Handler) GetStats(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetStatsFiltered(r.Context(), q.SiteID, q.From, q.To, q.Filter)
	if err != nil {
		writeQueryError(w, "GetStats", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetSiteTrends(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}

	current, err := h.Repo.GetStatsFiltered(r.Context(), q.SiteID, q.From, q.To, q.Filter)
	if err != nil {
		writeQueryError(w, "GetSiteTrends", err)
		return
	}

	result := core.SiteTrendResult{Current: *current}
	loc, _ := h.Repo.GetSiteLocation(r.Context(), q.SiteID)
	previousFrom, previousTo, hasPrevious := previousPeriodInLocation(q.From, q.To, loc)
	if hasPrevious {
		previous, queryErr := h.Repo.GetStatsFiltered(r.Context(), q.SiteID, previousFrom, previousTo, q.Filter)
		if queryErr != nil {
			writeQueryError(w, "GetSiteTrends", queryErr)
			return
		}
		result.Previous = *previous
		result.Change = core.StatsChange{
			Pageviews:      percentChange(current.Pageviews, previous.Pageviews),
			UniqueVisitors: percentChange(current.UniqueVisitors, previous.UniqueVisitors),
			Sessions:       percentChange(current.Sessions, previous.Sessions),
			BounceRate:     math.Round((current.BounceRate-previous.BounceRate)*10) / 10,
			AvgDurationSec: percentChangeFloat(current.AvgDurationSec, previous.AvgDurationSec),
		}
	}

	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetPages(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	limit := 10
	if r.URL.Query().Get("all") == "1" {
		limit = 200
	}
	result, err := h.Repo.GetTopPagesFiltered(r.Context(), q.SiteID, q.From, q.To, limit, q.Filter)
	if err != nil {
		writeQueryError(w, "GetPages", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetReferrers(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	limit := 10
	if r.URL.Query().Get("all") == "1" {
		limit = 200
	}
	result, err := h.Repo.GetTopReferrersFiltered(r.Context(), q.SiteID, q.From, q.To, limit, q.Filter)
	if err != nil {
		writeQueryError(w, "GetReferrers", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetVitals(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetVitals(r.Context(), q.SiteID, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetVitals", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetVitalDistributions(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetVitalDistributions(r.Context(), q.SiteID, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetVitalDistributions", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetPagePerformance(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetPagePerformance(r.Context(), q.SiteID, q.From, q.To, 20)
	if err != nil {
		writeQueryError(w, "GetPagePerformance", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetPerformanceScore(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetPerformanceScore(r.Context(), q.SiteID, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetPerformanceScore", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetCustomEvents(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}

	result, err := h.Repo.GetCustomEvents(r.Context(), q.SiteID, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetCustomEvents", err)
		return
	}

	loc, _ := h.Repo.GetSiteLocation(r.Context(), q.SiteID)
	previousFrom, previousTo, hasPrevious := previousPeriodInLocation(q.From, q.To, loc)
	if hasPrevious {
		previous, queryErr := h.Repo.GetCustomEvents(r.Context(), q.SiteID, previousFrom, previousTo)
		if queryErr != nil {
			writeQueryError(w, "GetCustomEvents", queryErr)
			return
		}

		result.Summary.ChangePercent = percentChange(result.Summary.TotalEvents, previous.Summary.TotalEvents)
		previousCounts := make(map[string]int, len(previous.Events))
		for _, event := range previous.Events {
			previousCounts[event.EventName] = event.TotalCount
		}
		for i := range result.Events {
			result.Events[i].ChangePercent = percentChange(
				result.Events[i].TotalCount,
				previousCounts[result.Events[i].EventName],
			)
		}
	}

	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetCustomEventTimeSeries(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	eventName := strings.TrimSpace(r.URL.Query().Get("event_name"))
	if eventName == "" || strings.HasPrefix(eventName, "$") {
		http.Error(w, "valid custom event_name is required", http.StatusBadRequest)
		return
	}

	result, err := h.Repo.GetCustomEventTimeSeries(r.Context(), q.SiteID, eventName, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetCustomEventTimeSeries", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetDevices(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetDevicesFiltered(r.Context(), q.SiteID, q.From, q.To, q.Filter)
	if err != nil {
		writeQueryError(w, "GetDevices", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetTimeSeries(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetPageviewsTimeSeries(r.Context(), q.SiteID, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetTimeSeries", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetUniqueVisitorsTimeSeries(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetUniqueVisitorsTimeSeries(r.Context(), q.SiteID, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetUniqueVisitorsTimeSeries", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) GetSessionsTimeSeries(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	result, err := h.Repo.GetSessionsTimeSeries(r.Context(), q.SiteID, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetSessionsTimeSeries", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) ListSites(w http.ResponseWriter, r *http.Request) {
	result, err := h.Repo.GetSites(r.Context())
	if err != nil {
		writeQueryError(w, "ListSites", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (h *Handler) Sites(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		h.ListSites(w, r)
	case http.MethodPost:
		if !h.requireAdminAuth(w, r) {
			return
		}
		var site core.Site
		if !decodeJSONBody(w, r, &site) {
			return
		}
		if len(site.ID) > maxIdentifierLength || len(site.Name) > 200 || len(site.Domains) > 20 {
			http.Error(w, "Invalid site configuration", http.StatusBadRequest)
			return
		}
		if err := h.Repo.CreateSite(r.Context(), &site); err != nil {
			if errors.Is(err, core.ErrDomainTaken) {
				http.Error(w, err.Error(), http.StatusConflict)
				return
			}
			log.Printf("[Sites] create error: %v", err)
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		writeJSON(w, http.StatusCreated, site)
	case http.MethodDelete:
		if !h.requireAdminAuth(w, r) {
			return
		}
		siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
		if siteID == "" {
			http.Error(w, "site_id is required", http.StatusBadRequest)
			return
		}
		if err := h.Repo.DeleteSite(r.Context(), siteID); err != nil {
			writeQueryError(w, "Sites", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	default:
		w.Header().Set("Allow", "GET, POST, DELETE")
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	}
}

func (h *Handler) Status(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	status, err := h.Repo.GetSystemStatus(r.Context())
	if err != nil {
		log.Printf("[Status] database error: %v", err)
		http.Error(w, "Unavailable", http.StatusServiceUnavailable)
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func previousPeriod(from, to string) (string, string, bool) {
	return previousPeriodInLocation(from, to, time.UTC)
}

func previousPeriodInLocation(from, to string, loc *time.Location) (string, string, bool) {
	if loc == nil {
		loc = time.UTC
	}
	fromTrim := strings.TrimSpace(from)
	toTrim := strings.TrimSpace(to)
	// Preserve date-only symmetry in site-local timezone (no UTC offset skew, hits projection fast path).
	if len(fromTrim) == len("2006-01-02") && len(toTrim) == len("2006-01-02") {
		startDate, err1 := time.ParseInLocation("2006-01-02", fromTrim, loc)
		endDate, err2 := time.ParseInLocation("2006-01-02", toTrim, loc)
		if err1 == nil && err2 == nil && !endDate.Before(startDate) {
			days := int(endDate.Sub(startDate)/(24*time.Hour)) + 1
			prevEnd := startDate.AddDate(0, 0, -1)
			prevStart := prevEnd.AddDate(0, 0, -(days - 1))
			return prevStart.Format("2006-01-02"), prevEnd.Format("2006-01-02"), true
		}
	}

	start, ok := parsePeriodTime(fromTrim, false)
	if !ok {
		return "", "", false
	}
	end, ok := parsePeriodTime(toTrim, true)
	if !ok || !end.After(start) {
		return "", "", false
	}

	duration := end.Sub(start)
	previousEnd := start.Add(-time.Nanosecond)
	previousStart := previousEnd.Add(-duration)
	return previousStart.UTC().Format(time.RFC3339Nano), previousEnd.UTC().Format(time.RFC3339Nano), true
}

func parsePeriodTime(value string, endOfDate bool) (time.Time, bool) {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Time{}, false
	}

	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02T15:04:05-07:00"} {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed, true
		}
	}

	parsed, err := time.Parse("2006-01-02", value)
	if err != nil {
		return time.Time{}, false
	}
	if endOfDate {
		parsed = parsed.Add(24*time.Hour - time.Nanosecond)
	}
	return parsed, true
}

func percentChange(current, previous int) float64 {
	if previous == 0 {
		if current == 0 {
			return 0
		}
		return 100
	}
	change := (float64(current-previous) / float64(previous)) * 100
	return math.Round(change*10) / 10
}

func percentChangeFloat(current, previous float64) float64 {
	if previous == 0 {
		if current == 0 {
			return 0
		}
		return 100
	}
	change := ((current - previous) / previous) * 100
	return math.Round(change*10) / 10
}

// sanitizeProperties truncates strings on UTF-8 rune boundaries and enforces
// depth/key/slice bounds to prevent abusive payloads.
func sanitizeProperties(data any, maxLen, depth int) any {
	if depth > maxPropertyDepth {
		return nil
	}
	switch v := data.(type) {
	case string:
		return truncateRunes(v, maxLen)
	case map[string]any:
		out := make(map[string]any, min(len(v), maxPropertyKeys))
		count := 0
		for key, val := range v {
			if count >= maxPropertyKeys {
				break
			}
			cleanKey := truncateRunes(key, 64)
			sanitized := sanitizeProperties(val, maxLen, depth+1)
			if sanitized != nil {
				out[cleanKey] = sanitized
				count++
			}
		}
		return out
	case []any:
		limit := min(len(v), maxPropertySliceLen)
		out := make([]any, 0, limit)
		for i := 0; i < limit; i++ {
			sanitized := sanitizeProperties(v[i], maxLen, depth+1)
			if sanitized != nil {
				out = append(out, sanitized)
			}
		}
		return out
	default:
		return data
	}
}

func truncateRunes(s string, maxRunes int) string {
	if utf8.RuneCountInString(s) <= maxRunes {
		return s
	}
	runes := []rune(s)
	return string(runes[:maxRunes]) + "..."
}

func truncateStrings(data any, maxLen int) any {
	return sanitizeProperties(data, maxLen, 0)
}
