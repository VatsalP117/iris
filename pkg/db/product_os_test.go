package db

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
)

func TestProductOS_FunnelsFlagsAnnotationsPropertiesErrorsAndSQL(t *testing.T) {
	repo := newTestRepo(t)
	ctx := context.Background()

	if err := repo.CreateSite(ctx, &core.Site{
		ID: "acme", Name: "Acme", Timezone: "UTC", Domains: []string{"acme.dev"},
	}); err != nil {
		t.Fatalf("CreateSite: %v", err)
	}

	base := time.Date(2026, 8, 10, 10, 0, 0, 0, time.UTC)
	events := []*core.Event{
		// Visitor 1 completes full funnel: / -> /pricing -> signup_clicked
		{ID: "e1", EventName: "$pageview", SiteID: "acme", Domain: "acme.dev", URL: "https://acme.dev/", Pathname: "/", ReferrerHost: "github.com", ScreenWidth: 1440, SessionID: "s1", VisitorID: "v1", Timestamp: base, Properties: map[string]any{}},
		{ID: "e2", EventName: "$pageview", SiteID: "acme", Domain: "acme.dev", URL: "https://acme.dev/pricing", Pathname: "/pricing", ReferrerHost: "github.com", ScreenWidth: 1440, SessionID: "s1", VisitorID: "v1", Timestamp: base.Add(30 * time.Second), Properties: map[string]any{}},
		{ID: "e3", EventName: "signup_clicked", SiteID: "acme", Domain: "acme.dev", URL: "https://acme.dev/pricing", Pathname: "/pricing", ScreenWidth: 1440, SessionID: "s1", VisitorID: "v1", Timestamp: base.Add(90 * time.Second), Properties: map[string]any{"plan": "pro", "source": "hero"}},
		// Visitor 2 drops off at /pricing (bounces? no, 2 views)
		{ID: "e4", EventName: "$pageview", SiteID: "acme", Domain: "acme.dev", URL: "https://acme.dev/", Pathname: "/", ReferrerHost: "google.com", ScreenWidth: 390, SessionID: "s2", VisitorID: "v2", Timestamp: base.Add(time.Minute), Properties: map[string]any{}},
		{ID: "e5", EventName: "$pageview", SiteID: "acme", Domain: "acme.dev", URL: "https://acme.dev/pricing", Pathname: "/pricing", ReferrerHost: "google.com", ScreenWidth: 390, SessionID: "s2", VisitorID: "v2", Timestamp: base.Add(2 * time.Minute), Properties: map[string]any{}},
		// Visitor 3 bounces on /
		{ID: "e6", EventName: "$pageview", SiteID: "acme", Domain: "acme.dev", URL: "https://acme.dev/", Pathname: "/", ReferrerHost: "github.com", ScreenWidth: 1280, SessionID: "s3", VisitorID: "v3", Timestamp: base.Add(3 * time.Minute), Properties: map[string]any{}},
		// Visitor 3 hits a frontend JS exception
		{ID: "e7", EventName: "$exception", SiteID: "acme", Domain: "acme.dev", URL: "https://acme.dev/pricing", Pathname: "/pricing", ScreenWidth: 1280, SessionID: "s3", VisitorID: "v3", Timestamp: base.Add(4 * time.Minute), Properties: map[string]any{"$message": "Cannot read properties of undefined", "$type": "TypeError", "$fingerprint": "fp-1", "$stack": "at checkout.ts:42"}},
		// Visitor 2 triggers custom event with different plan
		{ID: "e8", EventName: "signup_clicked", SiteID: "acme", Domain: "acme.dev", URL: "https://acme.dev/docs", Pathname: "/docs", ScreenWidth: 390, SessionID: "s2", VisitorID: "v2", Timestamp: base.Add(40 * time.Minute), Properties: map[string]any{"plan": "enterprise", "source": "docs"}},
	}
	if err := repo.InsertBatch(ctx, events); err != nil {
		t.Fatalf("InsertBatch: %v", err)
	}

	// 1. Unlocked session metrics (bounce rate, avg duration) + cross-filter
	stats, err := repo.GetStats(ctx, "acme", "2026-08-10", "2026-08-10")
	if err != nil {
		t.Fatalf("GetStats: %v", err)
	}
	if stats.Pageviews != 5 || stats.Sessions != 3 || stats.BounceRate <= 30 || stats.BounceRate >= 35 {
		t.Fatalf("unexpected stats: %+v", stats)
	}
	filteredStats, err := repo.GetStatsFiltered(ctx, "acme", "2026-08-10", "2026-08-10", core.QueryFilter{Referrer: "github.com"})
	if err != nil {
		t.Fatalf("GetStatsFiltered: %v", err)
	}
	if filteredStats.Pageviews != 3 || filteredStats.UniqueVisitors != 2 {
		t.Fatalf("unexpected filtered stats: %+v", filteredStats)
	}

	// 2. Hybrid projection fast-path (project half, leave lag > 0, assert exact result)
	if _, err := repo.ProjectPending(ctx, 3); err != nil {
		t.Fatalf("ProjectPending: %v", err)
	}
	pages, err := repo.GetTopPages(ctx, "acme", "2026-08-10", "2026-08-10", 10)
	if err != nil {
		t.Fatalf("GetTopPages hybrid: %v", err)
	}
	if len(pages) != 2 || pages[0].URL != "/" || pages[0].Pageviews != 3 || pages[1].Pageviews != 2 {
		t.Fatalf("hybrid projection mismatch: %+v", pages)
	}

	// 3. Multi-step Funnel (30 min window: v1 converts all 3 steps; v2 reaches step 2 only since e8 is +39m)
	funnel, err := repo.QueryFunnel(ctx, core.FunnelQuery{
		SiteID:        "acme",
		From:          "2026-08-10",
		To:            "2026-08-10",
		WindowMinutes: 30,
		Steps: []core.FunnelStep{
			{Type: "pageview", Match: "/", Label: "Landing"},
			{Type: "pageview", Match: "/pricing", Label: "Pricing"},
			{Type: "event", Match: "signup_clicked", Label: "Signup"},
		},
	})
	if err != nil {
		t.Fatalf("QueryFunnel: %v", err)
	}
	if len(funnel.Steps) != 3 || funnel.Steps[0].Count != 3 || funnel.Steps[1].Count != 2 || funnel.Steps[2].Count != 1 {
		t.Fatalf("unexpected funnel counts: %+v", funnel.Steps)
	}

	// 4. Event Property Breakdowns
	props, err := repo.GetCustomEventProperties(ctx, "acme", "signup_clicked", "2026-08-10", "2026-08-10")
	if err != nil {
		t.Fatalf("GetCustomEventProperties: %v", err)
	}
	if len(props) != 2 {
		t.Fatalf("expected 2 property keys (plan, source), got %+v", props)
	}

	// 5. Feature Flags (deterministic rollout + allow/deny)
	if err := repo.UpsertFeatureFlag(ctx, &core.FeatureFlag{
		SiteID:         "acme",
		Key:            "new-checkout",
		Name:           "New Checkout",
		Enabled:        true,
		RolloutPercent: 50,
		Rules: core.FeatureFlagRules{
			AllowID: []string{"vip-user"},
			DenyID:  []string{"blocked-user"},
		},
	}); err != nil {
		t.Fatalf("UpsertFeatureFlag: %v", err)
	}
	vipEval, err := repo.EvaluateFeatureFlags(ctx, "acme", "vip-user", "/pricing")
	if err != nil || !vipEval.Flags["new-checkout"] {
		t.Fatalf("expected vip-user true, got %+v (err=%v)", vipEval, err)
	}
	blockedEval, err := repo.EvaluateFeatureFlags(ctx, "acme", "blocked-user", "/pricing")
	if err != nil || blockedEval.Flags["new-checkout"] {
		t.Fatalf("expected blocked-user false, got %+v (err=%v)", blockedEval, err)
	}

	// 6. Deploy Annotations
	ann := &core.Annotation{SiteID: "acme", Label: "v2.0.0", Category: "deploy", OccurredAt: base.Add(2 * time.Minute)}
	if err := repo.CreateAnnotation(ctx, ann); err != nil {
		t.Fatalf("CreateAnnotation: %v", err)
	}
	anns, err := repo.ListAnnotations(ctx, "acme", "2026-08-10", "2026-08-10")
	if err != nil || len(anns) != 1 || anns[0].Label != "v2.0.0" {
		t.Fatalf("unexpected annotations: %+v (err=%v)", anns, err)
	}

	// 7. Frontend Error Groups
	errGroups, err := repo.GetErrorGroups(ctx, "acme", "2026-08-10", "2026-08-10", 10)
	if err != nil || len(errGroups) != 1 || errGroups[0].Occurrences != 1 {
		t.Fatalf("unexpected error groups: %+v (err=%v)", errGroups, err)
	}

	// 8. IrisQL Read-Only SQL Explorer (allows SELECT, blocks DELETE/DROP)
	sqlRes, err := repo.ExecuteReadOnlySQL(ctx, "SELECT event_name, COUNT(*) AS cnt FROM events GROUP BY event_name ORDER BY cnt DESC", 10)
	if err != nil || sqlRes.RowCount == 0 {
		t.Fatalf("ExecuteReadOnlySQL SELECT failed: %+v (err=%v)", sqlRes, err)
	}
	if _, err := repo.ExecuteReadOnlySQL(ctx, "DELETE FROM events", 10); err == nil {
		t.Fatal("expected ExecuteReadOnlySQL to reject DELETE")
	}

	// 9. Hourly combined timeseries for 24h windows
	hourly, gran, err := repo.GetCombinedTimeSeries(ctx, "acme", "2026-08-10", "2026-08-10", core.QueryFilter{Granularity: "hour"})
	if err != nil || gran != "hour" || len(hourly) != 1 || hourly[0].Pageviews != 5 {
		t.Fatalf("unexpected hourly timeseries: gran=%s data=%+v err=%v", gran, hourly, err)
	}
}

func BenchmarkInsertBatch50(b *testing.B) {
	repo, err := NewSqliteDB(filepath.Join(b.TempDir(), "bench.db"))
	if err != nil {
		b.Fatal(err)
	}
	defer repo.Close()
	ctx := context.Background()
	if err := repo.CreateSite(ctx, &core.Site{
		ID: "bench", Name: "Bench", Timezone: "UTC", Domains: []string{"bench.dev"},
	}); err != nil {
		b.Fatal(err)
	}

	now := time.Now().UTC()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		batch := make([]*core.Event, 50)
		for j := 0; j < 50; j++ {
			batch[j] = &core.Event{
				ID:          fmt.Sprintf("ev-%d-%d", i, j),
				EventName:   "$pageview",
				SiteID:      "bench",
				Domain:      "bench.dev",
				URL:         "https://bench.dev/docs",
				Pathname:    "/docs",
				ScreenWidth: 1440,
				SessionID:   fmt.Sprintf("s-%d", j%10),
				VisitorID:   fmt.Sprintf("v-%d", j%10),
				Timestamp:   now,
				Properties:  map[string]any{},
			}
		}
		if err := repo.InsertBatch(ctx, batch); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkEvaluateFeatureFlags(b *testing.B) {
	repo, err := NewSqliteDB(filepath.Join(b.TempDir(), "bench-flags.db"))
	if err != nil {
		b.Fatal(err)
	}
	defer repo.Close()
	ctx := context.Background()
	_ = repo.CreateSite(ctx, &core.Site{ID: "bench", Name: "Bench", Domains: []string{"bench.dev"}})
	for i := 0; i < 10; i++ {
		_ = repo.UpsertFeatureFlag(ctx, &core.FeatureFlag{
			SiteID: "bench", Key: fmt.Sprintf("flag-%d", i), Enabled: true, RolloutPercent: 50,
		})
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := repo.EvaluateFeatureFlags(ctx, "bench", "visitor-123", "/pricing"); err != nil {
			b.Fatal(err)
		}
	}
}

func TestExecuteReadOnlySQL_LimitsMemory(t *testing.T) {
	repo, err := NewSqliteDB(filepath.Join(t.TempDir(), "limits.db"))
	if err != nil {
		t.Fatalf("NewSqliteDB: %v", err)
	}
	defer repo.Close()

	if _, err := repo.ExecuteReadOnlySQL(context.Background(), "SELECT randomblob(900000000)", 10); !errors.Is(err, core.ErrInvalidQuery) {
		t.Errorf("huge value error = %v, want ErrInvalidQuery", err)
	}
	result, err := repo.ExecuteReadOnlySQL(context.Background(),
		"WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < 100) SELECT randomblob(1000000) FROM c", 500)
	if err != nil {
		t.Fatalf("ExecuteReadOnlySQL: %v", err)
	}
	if !result.Truncated || result.RowCount > 5 {
		t.Errorf("rows = %d, truncated = %t, want a small truncated result", result.RowCount, result.Truncated)
	}
}
