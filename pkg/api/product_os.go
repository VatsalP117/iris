package api

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
)

// GetOverview is a combined BFF endpoint replacing the 11-request dashboard storm.
func (h *Handler) GetOverview(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	ctx := r.Context()

	current, err := h.Repo.GetStatsFiltered(ctx, q.SiteID, q.From, q.To, q.Filter)
	if err != nil {
		writeQueryError(w, "GetOverview", err)
		return
	}
	trends := core.SiteTrendResult{Current: *current}

	loc, _ := h.Repo.GetSiteLocation(ctx, q.SiteID)
	prevFrom, prevTo, hasPrev := previousPeriodInLocation(q.From, q.To, loc)
	var prevSeries []core.TimeSeriesBucket
	if hasPrev {
		prev, err := h.Repo.GetStatsFiltered(ctx, q.SiteID, prevFrom, prevTo, q.Filter)
		if err != nil {
			writeQueryError(w, "GetOverview", err)
			return
		}
		trends.Previous = *prev
		trends.Change = core.StatsChange{
			Pageviews:      percentChange(current.Pageviews, prev.Pageviews),
			UniqueVisitors: percentChange(current.UniqueVisitors, prev.UniqueVisitors),
			Sessions:       percentChange(current.Sessions, prev.Sessions),
			BounceRate:     math.Round((current.BounceRate-prev.BounceRate)*10) / 10,
			AvgDurationSec: percentChangeFloat(current.AvgDurationSec, prev.AvgDurationSec),
		}
		if r.URL.Query().Get("compare") == "1" {
			prevSeries, _, _ = h.Repo.GetCombinedTimeSeries(ctx, q.SiteID, prevFrom, prevTo, q.Filter)
		}
	}

	series, granularity, err := h.Repo.GetCombinedTimeSeries(ctx, q.SiteID, q.From, q.To, q.Filter)
	if err != nil {
		writeQueryError(w, "GetOverview", err)
		return
	}
	pages, err := h.Repo.GetTopPagesFiltered(ctx, q.SiteID, q.From, q.To, 25, q.Filter)
	if err != nil {
		writeQueryError(w, "GetOverview", err)
		return
	}
	entries, exits, err := h.Repo.GetEntryExitPages(ctx, q.SiteID, q.From, q.To, 15, q.Filter)
	if err != nil {
		writeQueryError(w, "GetOverview", err)
		return
	}
	referrers, err := h.Repo.GetTopReferrersFiltered(ctx, q.SiteID, q.From, q.To, 25, q.Filter)
	if err != nil {
		writeQueryError(w, "GetOverview", err)
		return
	}
	devices, err := h.Repo.GetDevicesFiltered(ctx, q.SiteID, q.From, q.To, q.Filter)
	if err != nil {
		writeQueryError(w, "GetOverview", err)
		return
	}
	annotations, err := h.Repo.ListAnnotations(ctx, q.SiteID, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetOverview", err)
		return
	}

	writeJSON(w, http.StatusOK, core.OverviewResult{
		Trends:         trends,
		TimeSeries:     series,
		PreviousSeries: prevSeries,
		Pages:          pages,
		EntryPages:     entries,
		ExitPages:      exits,
		Referrers:      referrers,
		Devices:        devices,
		Annotations:    annotations,
		ActiveNow:      h.Live.ActiveCount(q.SiteID),
		Granularity:    granularity,
	})
}

// GetSitesSummary returns all sites with real 7-day sparklines, trends, and real vitals health.
func (h *Handler) GetSitesSummary(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	ctx := r.Context()
	from := strings.TrimSpace(r.URL.Query().Get("from"))
	to := strings.TrimSpace(r.URL.Query().Get("to"))
	if from == "" || to == "" {
		now := time.Now().UTC()
		to = now.Format("2006-01-02")
		from = now.AddDate(0, 0, -29).Format("2006-01-02")
	}

	sites, err := h.Repo.GetSites(ctx)
	if err != nil {
		writeQueryError(w, "GetSitesSummary", err)
		return
	}

	summaries := make([]core.SiteSummaryStat, 0, len(sites))
	for _, s := range sites {
		cur, err := h.Repo.GetStats(ctx, s.SiteID, from, to)
		if err != nil {
			writeQueryError(w, "GetSitesSummary", err)
			return
		}
		trends := core.SiteTrendResult{Current: *cur}
		loc, _ := h.Repo.GetSiteLocation(ctx, s.SiteID)
		if prevFrom, prevTo, ok := previousPeriodInLocation(from, to, loc); ok {
			if prev, pErr := h.Repo.GetStats(ctx, s.SiteID, prevFrom, prevTo); pErr == nil {
				trends.Previous = *prev
				trends.Change = core.StatsChange{
					Pageviews:      percentChange(cur.Pageviews, prev.Pageviews),
					UniqueVisitors: percentChange(cur.UniqueVisitors, prev.UniqueVisitors),
					Sessions:       percentChange(cur.Sessions, prev.Sessions),
				}
			}
		}

		// Real 7-day sparkline buckets
		sparkline := make([]int, 7)
		today := time.Now().In(loc)
		sparkFrom := today.AddDate(0, 0, -6).Format("2006-01-02")
		sparkTo := today.Format("2006-01-02")
		if ts, tsErr := h.Repo.GetPageviewsTimeSeries(ctx, s.SiteID, sparkFrom, sparkTo); tsErr == nil {
			byDay := make(map[string]int, len(ts))
			for _, b := range ts {
				byDay[b.Date] = b.Pageviews
			}
			for i := 0; i < 7; i++ {
				dayKey := today.AddDate(0, 0, -(6 - i)).Format("2006-01-02")
				sparkline[i] = byDay[dayKey]
			}
		}

		// Real vitals status per site
		vitalsSummary := map[string]string{"LCP": "unknown", "INP": "unknown", "CLS": "unknown"}
		if vitals, vErr := h.Repo.GetVitals(ctx, s.SiteID, from, to); vErr == nil {
			for _, v := range vitals {
				vitalsSummary[v.Name] = classifyVitalLabel(v.Name, v.Value)
			}
		}

		summaries = append(summaries, core.SiteSummaryStat{
			SiteStat:      s,
			Trends:        trends,
			Sparkline:     sparkline,
			VitalsSummary: vitalsSummary,
			ActiveNow:     h.Live.ActiveCount(s.SiteID),
		})
	}

	writeJSON(w, http.StatusOK, summaries)
}

func classifyVitalLabel(name string, value float64) string {
	switch name {
	case "LCP":
		if value <= 2500 {
			return "good"
		}
		if value <= 4000 {
			return "needs-improvement"
		}
		return "poor"
	case "INP":
		if value <= 200 {
			return "good"
		}
		if value <= 500 {
			return "needs-improvement"
		}
		return "poor"
	case "CLS":
		if value <= 0.1 {
			return "good"
		}
		if value <= 0.25 {
			return "needs-improvement"
		}
		return "poor"
	default:
		return "unknown"
	}
}

func (h *Handler) GetCustomEventProperties(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	eventName := strings.TrimSpace(r.URL.Query().Get("event_name"))
	if eventName == "" {
		http.Error(w, "event_name is required", http.StatusBadRequest)
		return
	}
	result, err := h.Repo.GetCustomEventProperties(r.Context(), q.SiteID, eventName, q.From, q.To)
	if err != nil {
		writeQueryError(w, "GetCustomEventProperties", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// --- Funnels ---

func (h *Handler) QueryFunnel(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodPost) {
		return
	}
	var req core.FunnelQuery
	if !decodeJSONBody(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.SiteID) == "" {
		http.Error(w, "site_id is required", http.StatusBadRequest)
		return
	}
	res, err := h.Repo.QueryFunnel(r.Context(), req)
	if err != nil {
		writeQueryError(w, "QueryFunnel", err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) Funnels(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
		if siteID == "" {
			http.Error(w, "site_id is required", http.StatusBadRequest)
			return
		}
		funnels, err := h.Repo.ListSavedFunnels(r.Context(), siteID)
		if err != nil {
			writeQueryError(w, "Funnels", err)
			return
		}
		writeJSON(w, http.StatusOK, funnels)
	case http.MethodPost:
		var funnel core.SavedFunnel
		if !decodeJSONBody(w, r, &funnel) {
			return
		}
		if err := h.Repo.SaveFunnel(r.Context(), &funnel); err != nil {
			writeQueryError(w, "Funnels", err)
			return
		}
		writeJSON(w, http.StatusCreated, funnel)
	case http.MethodDelete:
		siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
		id, err := strconv.ParseInt(r.URL.Query().Get("id"), 10, 64)
		if siteID == "" || err != nil || id <= 0 {
			http.Error(w, "site_id and valid id are required", http.StatusBadRequest)
			return
		}
		if err := h.Repo.DeleteFunnel(r.Context(), siteID, id); err != nil {
			writeQueryError(w, "Funnels", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	default:
		w.Header().Set("Allow", "GET, POST, DELETE")
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	}
}

// --- Feature Flags ---

func (h *Handler) FeatureFlags(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
		if siteID == "" {
			http.Error(w, "site_id is required", http.StatusBadRequest)
			return
		}
		flags, err := h.Repo.ListFeatureFlags(r.Context(), siteID)
		if err != nil {
			writeQueryError(w, "FeatureFlags", err)
			return
		}
		writeJSON(w, http.StatusOK, flags)
	case http.MethodPost, http.MethodPut:
		var flag core.FeatureFlag
		if !decodeJSONBody(w, r, &flag) {
			return
		}
		if err := h.Repo.UpsertFeatureFlag(r.Context(), &flag); err != nil {
			writeQueryError(w, "FeatureFlags", err)
			return
		}
		writeJSON(w, http.StatusOK, flag)
	case http.MethodDelete:
		siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
		key := strings.TrimSpace(r.URL.Query().Get("key"))
		if siteID == "" || key == "" {
			http.Error(w, "site_id and key are required", http.StatusBadRequest)
			return
		}
		if err := h.Repo.DeleteFeatureFlag(r.Context(), siteID, key); err != nil {
			writeQueryError(w, "FeatureFlags", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	default:
		w.Header().Set("Allow", "GET, POST, PUT, DELETE")
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	}
}

func (h *Handler) EvaluateFeatureFlags(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q := r.URL.Query()
	siteID := strings.TrimSpace(q.Get("site_id"))
	if siteID == "" {
		http.Error(w, "site_id is required", http.StatusBadRequest)
		return
	}
	distinctID := strings.TrimSpace(q.Get("distinct_id"))
	if distinctID == "" {
		distinctID = strings.TrimSpace(q.Get("vid"))
	}
	pathname := strings.TrimSpace(q.Get("pathname"))

	res, err := h.Repo.EvaluateFeatureFlags(r.Context(), siteID, distinctID, pathname)
	if err != nil {
		writeQueryError(w, "EvaluateFeatureFlags", err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, res)
}

// --- Deploy / Release Annotations ---

func (h *Handler) Annotations(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		q, ok := parseStatsQuery(w, r)
		if !ok {
			return
		}
		items, err := h.Repo.ListAnnotations(r.Context(), q.SiteID, q.From, q.To)
		if err != nil {
			writeQueryError(w, "Annotations", err)
			return
		}
		writeJSON(w, http.StatusOK, items)
	case http.MethodPost:
		var ann core.Annotation
		if !decodeJSONBody(w, r, &ann) {
			return
		}
		if err := h.Repo.CreateAnnotation(r.Context(), &ann); err != nil {
			writeQueryError(w, "Annotations", err)
			return
		}
		writeJSON(w, http.StatusCreated, ann)
	case http.MethodDelete:
		siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
		id, err := strconv.ParseInt(r.URL.Query().Get("id"), 10, 64)
		if siteID == "" || err != nil || id <= 0 {
			http.Error(w, "site_id and valid id are required", http.StatusBadRequest)
			return
		}
		if err := h.Repo.DeleteAnnotation(r.Context(), siteID, id); err != nil {
			writeQueryError(w, "Annotations", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	default:
		w.Header().Set("Allow", "GET, POST, DELETE")
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	}
}

// --- Frontend Error Tracking ---

func (h *Handler) GetErrors(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	q, ok := parseStatsQuery(w, r)
	if !ok {
		return
	}
	groups, err := h.Repo.GetErrorGroups(r.Context(), q.SiteID, q.From, q.To, 50)
	if err != nil {
		writeQueryError(w, "GetErrors", err)
		return
	}
	writeJSON(w, http.StatusOK, groups)
}

// --- Read-Only IrisQL Explorer ---

func (h *Handler) ExecuteSQL(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodPost) {
		return
	}
	var req struct {
		Query   string `json:"query"`
		MaxRows int    `json:"max_rows,omitempty"`
	}
	if !decodeJSONBody(w, r, &req) {
		return
	}
	res, err := h.Repo.ExecuteReadOnlySQL(r.Context(), req.Query, req.MaxRows)
	if err != nil {
		writeQueryError(w, "ExecuteSQL", err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// --- Real-Time SSE Live Stream ---

func (h *Handler) GetLiveActive(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
	if siteID == "" {
		http.Error(w, "site_id is required", http.StatusBadRequest)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"site_id":    siteID,
		"active_now": h.Live.ActiveCount(siteID),
	})
}

func (h *Handler) StreamLive(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	siteID := strings.TrimSpace(r.URL.Query().Get("site_id"))
	if siteID == "" {
		http.Error(w, "site_id is required", http.StatusBadRequest)
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "Streaming unsupported", http.StatusInternalServerError)
		return
	}
	// Disable server WriteTimeout for this long-lived SSE stream.
	rc := http.NewResponseController(w)
	_ = rc.SetWriteDeadline(time.Time{})

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	ch, snapshot, unsub := h.Live.Subscribe(siteID)
	defer unsub()

	sendFrame := func(eventType string, payload any) bool {
		b, err := json.Marshal(payload)
		if err != nil {
			return false
		}
		if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", eventType, b); err != nil {
			return false
		}
		flusher.Flush()
		return true
	}

	if !sendFrame("init", map[string]any{
		"site_id":    siteID,
		"active_now": h.Live.ActiveCount(siteID),
		"recent":     snapshot,
	}) {
		return
	}

	heartbeat := time.NewTicker(10 * time.Second)
	defer heartbeat.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case evt := <-ch:
			if !sendFrame("event", map[string]any{
				"event":      evt,
				"active_now": h.Live.ActiveCount(siteID),
			}) {
				return
			}
		case <-heartbeat.C:
			if !sendFrame("pulse", map[string]any{
				"active_now": h.Live.ActiveCount(siteID),
				"ts":         time.Now().UTC(),
			}) {
				return
			}
		}
	}
}
