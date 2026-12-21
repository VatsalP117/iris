package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/VatsalP117/iris/pkg/core"
	"github.com/VatsalP117/iris/pkg/db"
)

func TestHandler_UTF8TruncationAndAuthAndProductOSEndpoints(t *testing.T) {
	repo, err := db.NewSqliteDB(filepath.Join(t.TempDir(), "iris.db"))
	if err != nil {
		t.Fatalf("NewSqliteDB: %v", err)
	}
	t.Cleanup(func() { _ = repo.Close() })

	if err := repo.CreateSite(context.Background(), &core.Site{
		ID: "site-a", Name: "Site A", Domains: []string{"example.com"},
	}); err != nil {
		t.Fatalf("CreateSite: %v", err)
	}

	h := NewHandlerWithAdminToken(repo, "super-secret")

	// 1. Strict Bearer prefix check (raw token without "Bearer " must fail)
	req := httptest.NewRequest(http.MethodPost, "/api/sites", strings.NewReader(`{"site_id":"s2","domains":["s2.example.com"]}`))
	req.Header.Set("Authorization", "super-secret")
	rec := httptest.NewRecorder()
	h.Sites(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without Bearer prefix, got %d", rec.Code)
	}

	// 2. UTF-8 rune-safe truncation (emoji/multibyte never corrupted)
	longEmoji := strings.Repeat("🔥", 250)
	truncated := truncateRunes(longEmoji, 200)
	if !utf8.ValidString(truncated) {
		t.Fatal("truncateRunes produced invalid UTF-8")
	}

	// 3. Invalid from timestamp returns 400 (not 500)
	badReq := httptest.NewRequest(http.MethodGet, "/api/stats?site_id=site-a&from=not-a-date", nil)
	badRec := httptest.NewRecorder()
	h.GetStats(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid from param, got %d", badRec.Code)
	}

	// 4. Method enforcement on read endpoints
	postStats := httptest.NewRequest(http.MethodPost, "/api/stats?site_id=site-a", nil)
	postStatsRec := httptest.NewRecorder()
	h.GetStats(postStatsRec, postStats)
	if postStatsRec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 on POST /api/stats, got %d", postStatsRec.Code)
	}

	// 5. Combined /api/overview returns complete payload in 1 request
	ingestBody := `{"id":"ev-1","n":"$pageview","u":"https://example.com/pricing","d":"example.com","w":1440,"s":"site-a","sid":"s1","vid":"v1"}`
	inReq := httptest.NewRequest(http.MethodPost, "/api/event", strings.NewReader(ingestBody))
	inRec := httptest.NewRecorder()
	h.TrackEvent(inRec, inReq)
	if inRec.Code != http.StatusAccepted {
		t.Fatalf("TrackEvent status = %d", inRec.Code)
	}

	ovReq := httptest.NewRequest(http.MethodGet, "/api/overview?site_id=site-a", nil)
	ovRec := httptest.NewRecorder()
	h.GetOverview(ovRec, ovReq)
	if ovRec.Code != http.StatusOK {
		t.Fatalf("GetOverview status = %d: %s", ovRec.Code, ovRec.Body.String())
	}
	var ov core.OverviewResult
	if err := json.Unmarshal(ovRec.Body.Bytes(), &ov); err != nil {
		t.Fatalf("decode overview: %v", err)
	}
	if ov.Trends.Current.Pageviews != 1 || ov.ActiveNow != 1 {
		t.Fatalf("unexpected overview payload: %+v", ov)
	}

	// 6. Feature Flags CRUD + Public Evaluation
	flagBody := `{"site_id":"site-a","key":"dark-mode","name":"Dark Mode","enabled":true,"rollout_percent":100}`
	fReq := httptest.NewRequest(http.MethodPost, "/api/flags", bytes.NewBufferString(flagBody))
	fRec := httptest.NewRecorder()
	h.FeatureFlags(fRec, fReq)
	if fRec.Code != http.StatusOK {
		t.Fatalf("FeatureFlags POST status = %d: %s", fRec.Code, fRec.Body.String())
	}

	evalReq := httptest.NewRequest(http.MethodGet, "/api/flags/evaluate?site_id=site-a&distinct_id=v1", nil)
	evalRec := httptest.NewRecorder()
	h.EvaluateFeatureFlags(evalRec, evalReq)
	if evalRec.Code != http.StatusOK {
		t.Fatalf("EvaluateFeatureFlags status = %d", evalRec.Code)
	}
	var evalRes core.FlagEvaluationResult
	if err := json.Unmarshal(evalRec.Body.Bytes(), &evalRes); err != nil {
		t.Fatalf("decode flag eval: %v", err)
	}
	if !evalRes.Flags["dark-mode"] {
		t.Fatalf("expected dark-mode=true, got %+v", evalRes.Flags)
	}

	// 7. IrisQL endpoint
	sqlReq := httptest.NewRequest(http.MethodPost, "/api/sql", strings.NewReader(`{"query":"SELECT COUNT(*) AS total FROM events"}`))
	sqlRec := httptest.NewRecorder()
	h.ExecuteSQL(sqlRec, sqlReq)
	if sqlRec.Code != http.StatusOK {
		t.Fatalf("ExecuteSQL status = %d: %s", sqlRec.Code, sqlRec.Body.String())
	}
}
