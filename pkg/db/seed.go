package db

import (
	"context"
	"fmt"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
)

// SeedDemo populates realistic multi-site Product OS telemetry (traffic, sessions,
// custom events with JSON properties, funnels, Web Vitals, feature flags,
// deploy annotations, and frontend exceptions) for visual QA and local demos.
func (r *SqliteRepository) SeedDemo(ctx context.Context) error {
	sites := []*core.Site{
		{
			ID:            "iris-demo",
			Name:          "Iris Demo",
			Timezone:      "UTC",
			RetentionDays: 365,
			Domains:       []string{"iris.dev", "localhost"},
		},
		{
			ID:            "side-project",
			Name:          "Acme SaaS",
			Timezone:      "UTC",
			RetentionDays: 180,
			Domains:       []string{"acme.app", "www.acme.app"},
		},
	}
	for _, s := range sites {
		if err := r.CreateSite(ctx, s); err != nil {
			return fmt.Errorf("seed site %s: %w", s.ID, err)
		}
	}

	now := time.Now().UTC().Truncate(time.Minute)
	paths := []string{"/", "/docs", "/pricing", "/changelog", "/blog/sqlite-wal", "/signup"}
	referrers := []string{"", "https://news.ycombinator.com/item?id=42", "https://github.com/VatsalP117/iris", "https://x.com/vatsal", "https://www.google.com/search?q=iris"}
	refHosts := []string{"", "news.ycombinator.com", "github.com", "x.com", "google.com"}
	widths := []int{1440, 1280, 1512, 820, 390, 412}

	var batch []*core.Event
	seq := 0
	nextID := func(prefix string) string {
		seq++
		return fmt.Sprintf("demo-%s-%d", prefix, seq)
	}

	// Generate 30 days of realistic traffic for iris-demo + acme-saas
	for dayOffset := 29; dayOffset >= 0; dayOffset-- {
		dayBase := now.AddDate(0, 0, -dayOffset).Truncate(24 * time.Hour).Add(7 * time.Hour)
		if dayOffset == 0 {
			dayBase = now.Add(-6 * time.Hour)
		}
		// Traffic ramps up toward launch day
		sessionsToday := 120 + (30-dayOffset)*6 + (dayOffset*37)%41
		if weekday := dayBase.Weekday(); weekday == time.Saturday || weekday == time.Sunday {
			sessionsToday = sessionsToday * 6 / 10
		}
		for s := 0; s < sessionsToday; s++ {
			vid := fmt.Sprintf("demo-vis-%d-%d", dayOffset, s%(sessionsToday*4/5))
			sid := fmt.Sprintf("demo-sess-%d-%d", dayOffset, s)
			refIdx := (dayOffset + s) % len(referrers)
			w := widths[(dayOffset*3+s)%len(widths)]
			startT := dayBase.Add(time.Duration((s*19)%840) * time.Minute)
			if startT.After(now) {
				startT = now.Add(-time.Duration((s%45)+1) * time.Minute)
			}

			// Step 1: Landing pageview
			entryPath := paths[0]
			if s%5 == 1 {
				entryPath = "/docs"
			} else if s%5 == 2 {
				entryPath = "/blog/sqlite-wal"
			}
			batch = append(batch, &core.Event{
				ID: nextID("pv"), EventName: "$pageview", SiteID: "iris-demo", Domain: "iris.dev",
				URL: "https://iris.dev" + entryPath, Pathname: entryPath,
				Referrer: referrers[refIdx], ReferrerHost: refHosts[refIdx],
				ScreenWidth: w, SessionID: sid, VisitorID: vid, Timestamp: startT, Properties: map[string]any{},
			})

			// ~62% of sessions continue to a second page (38% bounce rate)
			if s%10 < 6 {
				secondPath := "/pricing"
				if s%3 == 0 {
					secondPath = "/docs"
				} else if s%4 == 0 {
					secondPath = "/changelog"
				}
				t2 := startT.Add(time.Duration(45+s%90) * time.Second)
				if !t2.After(now) {
					batch = append(batch, &core.Event{
						ID: nextID("pv"), EventName: "$pageview", SiteID: "iris-demo", Domain: "iris.dev",
						URL: "https://iris.dev" + secondPath, Pathname: secondPath,
						Referrer: referrers[refIdx], ReferrerHost: refHosts[refIdx],
						ScreenWidth: w, SessionID: sid, VisitorID: vid, Timestamp: t2, Properties: map[string]any{},
					})
				}

				// Funnel progression: / -> /pricing -> signup_clicked
				if entryPath == "/" && secondPath == "/pricing" && s%2 == 0 {
					t3 := t2.Add(35 * time.Second)
					if !t3.After(now) {
						plans := []string{"pro", "enterprise", "indie"}
						sources := []string{"hero", "pricing_table", "docs_cta"}
						batch = append(batch, &core.Event{
							ID: nextID("ev"), EventName: "signup_clicked", SiteID: "iris-demo", Domain: "iris.dev",
							URL: "https://iris.dev/pricing", Pathname: "/pricing",
							ScreenWidth: w, SessionID: sid, VisitorID: vid, Timestamp: t3,
							Properties: map[string]any{
								"plan":    plans[s%len(plans)],
								"source":  sources[(dayOffset+s)%len(sources)],
								"billing": map[bool]string{true: "annual", false: "monthly"}[s%3 != 0],
							},
						})
					}
				}
			}

			// Additional custom events
			if s%4 == 0 {
				batch = append(batch, &core.Event{
					ID: nextID("ev"), EventName: "docs_searched", SiteID: "iris-demo", Domain: "iris.dev",
					URL: "https://iris.dev/docs", Pathname: "/docs",
					ScreenWidth: w, SessionID: sid, VisitorID: vid, Timestamp: startT.Add(20 * time.Second),
					Properties: map[string]any{
						"query":   []string{"mcp", "sqlite backup", "feature flags", "docker"}[(dayOffset+s)%4],
						"results": 4 + (s % 6),
					},
				})
			}
			if s%7 == 0 {
				batch = append(batch, &core.Event{
					ID: nextID("ev"), EventName: "checkout_completed", SiteID: "iris-demo", Domain: "iris.dev",
					URL: "https://iris.dev/signup", Pathname: "/signup",
					ScreenWidth: w, SessionID: sid, VisitorID: vid, Timestamp: startT.Add(90 * time.Second),
					Properties: map[string]any{
						"plan":     []string{"pro", "enterprise"}[s%2],
						"currency": "USD",
					},
				})
			}

			// Core Web Vitals samples
			if s%3 == 0 {
				lcp := 1350.0 + float64((s*137)%900)
				inp := 65.0 + float64((s*43)%110)
				cls := 0.015 + float64((s*7)%60)/1000.0
				// Make /blog/sqlite-wal intentionally slower so Vitals page shows warn/poor badges
				if entryPath == "/blog/sqlite-wal" {
					lcp = 3400.0 + float64((s*191)%1200)
					inp = 240.0 + float64((s*59)%220)
					cls = 0.14 + float64((s*9)%140)/1000.0
				}
				for _, v := range []struct {
					name string
					val  float64
				}{{"LCP", lcp}, {"INP", inp}, {"CLS", cls}} {
					batch = append(batch, &core.Event{
						ID: nextID("wv"), EventName: "$web_vital", SiteID: "iris-demo", Domain: "iris.dev",
						URL: "https://iris.dev" + entryPath, Pathname: entryPath,
						ScreenWidth: w, SessionID: sid, VisitorID: vid, Timestamp: startT.Add(4 * time.Second),
						Properties: map[string]any{"$name": v.name, "$val": v.val},
					})
				}
			}

			// Secondary site traffic (side-project)
			if s%3 == 0 {
				acmePath := []string{"/", "/dashboard", "/billing"}[(s/3)%3]
				batch = append(batch, &core.Event{
					ID: nextID("acme"), EventName: "$pageview", SiteID: "side-project", Domain: "acme.app",
					URL: "https://acme.app" + acmePath, Pathname: acmePath,
					Referrer: "https://google.com/search", ReferrerHost: "google.com",
					ScreenWidth: w, SessionID: "acme-" + sid, VisitorID: "acme-" + vid, Timestamp: startT,
					Properties: map[string]any{},
				})
				if s%6 == 0 {
					batch = append(batch, &core.Event{
						ID: nextID("acme-wv"), EventName: "$web_vital", SiteID: "side-project", Domain: "acme.app",
						URL: "https://acme.app" + acmePath, Pathname: acmePath,
						ScreenWidth: w, SessionID: "acme-" + sid, VisitorID: "acme-" + vid, Timestamp: startT.Add(3 * time.Second),
						Properties: map[string]any{"$name": "LCP", "$val": 1620.0},
					})
				}
			}
		}
	}

	// Seed a few frontend exceptions
	for i := 0; i < 6; i++ {
		batch = append(batch, &core.Event{
			ID: nextID("err"), EventName: "$exception", SiteID: "iris-demo", Domain: "iris.dev",
			URL: "https://iris.dev/pricing", Pathname: "/pricing",
			ScreenWidth: 1440, SessionID: fmt.Sprintf("err-s-%d", i), VisitorID: fmt.Sprintf("err-v-%d", i%4),
			Timestamp: now.Add(-time.Duration(i*3+1) * time.Hour),
			Properties: map[string]any{
				"$type":        "TypeError",
				"$message":     "Cannot read properties of undefined (reading 'annualPrice')",
				"$fingerprint": "TypeError:annualPrice",
				"$stack":       "TypeError: Cannot read properties of undefined (reading 'annualPrice')\n    at PricingCard (pricing.tsx:84:21)\n    at renderWithHooks (react-dom.js:14985:18)",
			},
		})
	}
	for i := 0; i < 3; i++ {
		batch = append(batch, &core.Event{
			ID: nextID("err2"), EventName: "$exception", SiteID: "iris-demo", Domain: "iris.dev",
			URL: "https://iris.dev/signup", Pathname: "/signup",
			ScreenWidth: 390, SessionID: fmt.Sprintf("err2-s-%d", i), VisitorID: fmt.Sprintf("err2-v-%d", i),
			Timestamp: now.Add(-time.Duration(i*5+2) * time.Hour),
			Properties: map[string]any{
				"$type":        "NetworkError",
				"$message":     "Failed to fetch /api/checkout-session (502 Bad Gateway)",
				"$fingerprint": "NetworkError:checkout-502",
				"$stack":       "NetworkError: Failed to fetch /api/checkout-session\n    at createSession (checkout.ts:31:11)",
			},
		})
	}

	// Insert in 250-event chunks
	for i := 0; i < len(batch); i += 250 {
		end := i + 250
		if end > len(batch) {
			end = len(batch)
		}
		if err := r.InsertBatch(ctx, batch[i:end]); err != nil {
			return fmt.Errorf("seed batch: %w", err)
		}
	}

	// Project all seeded events so rollups are warm immediately
	if err := r.RebuildProjections(ctx); err != nil {
		return fmt.Errorf("rebuild demo projections: %w", err)
	}

	// Seed Saved Funnel
	existingFunnels, _ := r.ListSavedFunnels(ctx, "iris-demo")
	if len(existingFunnels) == 0 {
		_ = r.SaveFunnel(ctx, &core.SavedFunnel{
			SiteID:        "iris-demo",
			Name:          "Launch Signup Funnel",
			WindowMinutes: 30,
			Steps: []core.FunnelStep{
				{Type: "pageview", Match: "/", Label: "Landing Page"},
				{Type: "pageview", Match: "/pricing", Label: "Pricing Page"},
				{Type: "event", Match: "signup_clicked", Label: "Signup Clicked"},
			},
		})
	}

	// Seed Feature Flags
	flags := []*core.FeatureFlag{
		{
			SiteID: "iris-demo", Key: "new-pricing-v2", Name: "New Pricing Table",
			Description: "50% rollout of annual-first pricing cards on /pricing",
			Enabled: true, RolloutPercent: 50,
			Rules: core.FeatureFlagRules{Paths: []string{"/pricing"}},
		},
		{
			SiteID: "iris-demo", Key: "ink-dark-mode", Name: "Ink Dark Mode",
			Description: "Ship Editorial Ink Dark theme to 100% of users",
			Enabled: true, RolloutPercent: 100,
		},
		{
			SiteID: "iris-demo", Key: "beta-sql-copilot", Name: "IrisQL Copilot",
			Description: "Internal beta natural-language query bar",
			Enabled: false, RolloutPercent: 10,
			Rules: core.FeatureFlagRules{AllowID: []string{"vatsal"}},
		},
	}
	for _, f := range flags {
		if err := r.UpsertFeatureFlag(ctx, f); err != nil {
			return fmt.Errorf("seed flag %s: %w", f.Key, err)
		}
	}

	// Seed Deploy Annotations
	existingAnns, _ := r.ListAnnotations(ctx, "iris-demo", "", "")
	if len(existingAnns) == 0 {
		for _, ann := range []*core.Annotation{
			{SiteID: "iris-demo", Label: "v1.9 Cache", Category: "deploy", OccurredAt: now.AddDate(0, 0, -14)},
			{SiteID: "iris-demo", Label: "v2.0 Launch", Category: "release", OccurredAt: now.AddDate(0, 0, -4)},
			{SiteID: "iris-demo", Label: "HN Post", Category: "marketing", OccurredAt: now.AddDate(0, 0, -1)},
		} {
			_ = r.CreateAnnotation(ctx, ann)
		}
	}

	return nil
}
