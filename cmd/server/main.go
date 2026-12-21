package main

import (
	"context"
	"errors"
	"io/fs"
	"log"
	"net/http"
	_ "net/http/pprof"
	"os"
	"os/signal"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	dashboardembed "github.com/VatsalP117/iris/dashboard"
	"github.com/VatsalP117/iris/pkg/api"
	"github.com/VatsalP117/iris/pkg/db"
	"github.com/VatsalP117/iris/pkg/mcp"
	sdkembed "github.com/VatsalP117/iris/web"
)

func main() {
	port := getEnv("PORT", "8080")
	dbPath := getEnv("DB_PATH", "./data/iris.db")

	dbDir := filepath.Dir(dbPath)
	if dbDir != "" && dbDir != "." {
		if err := os.MkdirAll(dbDir, 0755); err != nil {
			log.Fatal("Failed to create database directory:", err)
		}
	}

	sqliteRepo, err := db.NewSqliteDB(dbPath)
	if err != nil {
		log.Fatal("Failed to initialize database:", err)
	}
	defer sqliteRepo.Close()

	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "rebuild-projections":
			if err := sqliteRepo.RebuildProjections(context.Background()); err != nil {
				log.Fatalf("Failed to rebuild projections: %v", err)
			}
			log.Print("Iris analytics projections rebuilt")
			return
		case "apply-retention":
			deleted, err := sqliteRepo.ApplyRetention(context.Background(), time.Now().UTC())
			if err != nil {
				log.Fatalf("Failed to apply retention: %v", err)
			}
			log.Printf("Iris retention removed %d expired raw events", deleted)
			return
		case "mcp":
			mcpCtx, mcpStop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
			defer mcpStop()
			if err := mcp.NewServer(sqliteRepo).ServeStdio(mcpCtx, os.Stdin, os.Stdout); err != nil && !errors.Is(err, context.Canceled) {
				log.Fatalf("Iris MCP server error: %v", err)
			}
			return
		case "seed-demo":
			if err := sqliteRepo.SeedDemo(context.Background()); err != nil {
				log.Fatalf("Failed to seed demo data: %v", err)
			}
			log.Print("Iris demo dataset seeded successfully")
			return
		default:
			log.Fatalf("Unknown command %q", os.Args[1])
		}
	}

	if _, err := sqliteRepo.ProjectPending(context.Background(), 1000); err != nil {
		if errors.Is(err, db.ErrProjectionVersionMismatch) {
			log.Printf("Iris projection version changed; rebuilding derived analytics")
			if rebuildErr := sqliteRepo.RebuildProjections(context.Background()); rebuildErr != nil {
				log.Fatalf("Failed to rebuild stale projections: %v", rebuildErr)
			}
		} else {
			log.Fatalf("Failed to initialize analytics projections: %v", err)
		}
	}

	if os.Getenv("IRIS_LAB_PPROF") == "1" {
		if rawExtraPages := os.Getenv("IRIS_LAB_DB_EXTRA_PAGES"); rawExtraPages != "" {
			extraPages, parseErr := strconv.Atoi(rawExtraPages)
			if parseErr != nil {
				log.Fatalf("Invalid IRIS_LAB_DB_EXTRA_PAGES: %v", parseErr)
			}
			appliedLimit, limitErr := sqliteRepo.ConstrainGrowthPages(context.Background(), extraPages)
			if limitErr != nil {
				log.Fatalf("Failed to constrain lab database: %v", limitErr)
			}
			log.Printf("Iris Reliability Lab database page limit: %d", appliedLimit)
		} else if resetErr := sqliteRepo.ResetGrowthPageLimit(context.Background()); resetErr != nil {
			log.Fatalf("Failed to reset lab database page limit: %v", resetErr)
		}
	}

	var allowedOrigins []string
	if raw := strings.TrimSpace(os.Getenv("IRIS_ALLOWED_ORIGINS")); raw != "" {
		allowedOrigins = strings.Split(raw, ",")
	}
	productCORS := func(h http.HandlerFunc) http.HandlerFunc {
		return api.NewProductCORSMiddleware(allowedOrigins, h)
	}

	handler := api.NewHandlerWithAdminToken(sqliteRepo, os.Getenv("IRIS_ADMIN_TOKEN"))
	mux := http.NewServeMux()

	// Event ingestion + public flag evaluation
	mux.HandleFunc("/api/event", api.NewCORSMiddleware(handler.TrackEvent))
	mux.HandleFunc("/api/events", api.NewCORSMiddleware(handler.TrackBatchEvents))
	mux.HandleFunc("/api/flags/evaluate", api.NewCORSMiddleware(handler.EvaluateFeatureFlags))

	// Core analytics reads (v2 compatible + cross-filter enabled)
	mux.HandleFunc("/api/stats", api.NewCORSMiddleware(handler.GetStats))
	mux.HandleFunc("/api/site-trends", api.NewCORSMiddleware(handler.GetSiteTrends))
	mux.HandleFunc("/api/pages", api.NewCORSMiddleware(handler.GetPages))
	mux.HandleFunc("/api/referrers", api.NewCORSMiddleware(handler.GetReferrers))
	mux.HandleFunc("/api/vitals", api.NewCORSMiddleware(handler.GetVitals))
	mux.HandleFunc("/api/vitals/distribution", api.NewCORSMiddleware(handler.GetVitalDistributions))
	mux.HandleFunc("/api/vitals/pages", api.NewCORSMiddleware(handler.GetPagePerformance))
	mux.HandleFunc("/api/vitals/score", api.NewCORSMiddleware(handler.GetPerformanceScore))
	mux.HandleFunc("/api/custom-events", api.NewCORSMiddleware(handler.GetCustomEvents))
	mux.HandleFunc("/api/custom-events/timeseries", api.NewCORSMiddleware(handler.GetCustomEventTimeSeries))
	mux.HandleFunc("/api/custom-events/properties", productCORS(handler.GetCustomEventProperties))
	mux.HandleFunc("/api/devices", api.NewCORSMiddleware(handler.GetDevices))
	mux.HandleFunc("/api/timeseries", api.NewCORSMiddleware(handler.GetTimeSeries))
	mux.HandleFunc("/api/timeseries/visitors", api.NewCORSMiddleware(handler.GetUniqueVisitorsTimeSeries))
	mux.HandleFunc("/api/timeseries/sessions", api.NewCORSMiddleware(handler.GetSessionsTimeSeries))

	// Product OS v3 endpoints
	mux.HandleFunc("/api/overview", productCORS(handler.GetOverview))
	mux.HandleFunc("/api/sites/summary", productCORS(handler.GetSitesSummary))
	mux.HandleFunc("/api/sites", productCORS(handler.Sites))
	mux.HandleFunc("/api/funnels/query", productCORS(handler.QueryFunnel))
	mux.HandleFunc("/api/funnels", productCORS(handler.Funnels))
	mux.HandleFunc("/api/flags", productCORS(handler.FeatureFlags))
	mux.HandleFunc("/api/annotations", productCORS(handler.Annotations))
	mux.HandleFunc("/api/errors", productCORS(handler.GetErrors))
	mux.HandleFunc("/api/sql", productCORS(handler.ExecuteSQL))
	mux.HandleFunc("/api/live", productCORS(handler.StreamLive))
	mux.HandleFunc("/api/live/active", productCORS(handler.GetLiveActive))

	// Health & status
	mux.HandleFunc("/api/status", api.NewCORSMiddleware(handler.Status))
	mux.HandleFunc("/healthz", handler.Status)

	if os.Getenv("IRIS_LAB_PPROF") == "1" {
		mux.Handle("/debug/pprof/", http.DefaultServeMux)
		log.Printf("Iris Reliability Lab profiling enabled on /debug/pprof/")
	}

	// Drop-in zero-bundler tracker script (embedded in -tags embedassets or read from disk)
	mux.HandleFunc("/t.js", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		payload := sdkembed.TrackerJS
		if len(payload) == 0 {
			diskPath := getEnv("TRACKER_JS_PATH", "./web/dist/script.global.js")
			data, readErr := os.ReadFile(diskPath)
			if readErr != nil {
				http.NotFound(w, r)
				return
			}
			payload = data
		}
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "public, max-age=3600")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		_, _ = w.Write(payload)
	})

	// Serve embedded dashboard (single-binary default) or DASHBOARD_DIR override.
	mux.Handle("/", buildDashboardHandler(os.Getenv("DASHBOARD_DIR")))

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		runMaintenance(ctx, sqliteRepo)
	}()

	server := &http.Server{
		Addr:              ":" + port,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}
	serverErrors := make(chan error, 1)
	go func() {
		log.Printf("Iris Analytics listening on :%s (DB: %s)", port, dbPath)
		serverErrors <- server.ListenAndServe()
	}()

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			log.Printf("Iris shutdown error: %v", err)
		}
	case err := <-serverErrors:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Printf("Iris server error: %v", err)
		}
		stop()
	}

	// Wait cleanly for background projector/retention before defer sqliteRepo.Close().
	wg.Wait()
}

func buildDashboardHandler(overrideDir string) http.Handler {
	var fileSystem fs.FS
	if strings.TrimSpace(overrideDir) != "" {
		fileSystem = os.DirFS(overrideDir)
	} else if embedded := dashboardembed.DistFS(); embedded != nil {
		fileSystem = embedded
	} else {
		fileSystem = os.DirFS("./dashboard/dist")
	}

	fileServer := http.FileServer(http.FS(fileSystem))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cleanPath := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if cleanPath == "" || cleanPath == "." {
			cleanPath = "index.html"
		}
		if strings.HasPrefix(cleanPath, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		if f, err := fileSystem.Open(cleanPath); err == nil {
			_ = f.Close()
			fileServer.ServeHTTP(w, r)
			return
		}
		// SPA fallback for client-side routes (/sites, /funnels, /flags, /sql, etc.)
		if idx, err := fs.ReadFile(fileSystem, "index.html"); err == nil {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Cache-Control", "no-cache")
			_, _ = w.Write(idx)
			return
		}
		http.NotFound(w, r)
	})
}

func runMaintenance(ctx context.Context, repo *db.SqliteRepository) {
	projectorTicker := time.NewTicker(250 * time.Millisecond)
	retentionTicker := time.NewTicker(24 * time.Hour)
	defer projectorTicker.Stop()
	defer retentionTicker.Stop()

	project := func() {
		for {
			count, err := repo.ProjectPending(ctx, 500)
			if err != nil {
				if ctx.Err() == nil {
					log.Printf("[Projector] error: %v", err)
				}
				return
			}
			if count < 500 {
				return
			}
		}
	}
	applyRetention := func() {
		deleted, err := repo.ApplyRetention(ctx, time.Now().UTC())
		if err != nil {
			if ctx.Err() == nil {
				log.Printf("[Retention] error: %v", err)
			}
			return
		}
		if deleted > 0 {
			log.Printf("[Retention] removed %d expired raw events", deleted)
		}
	}

	project()
	applyRetention()
	notify := repo.ProjectionNotify()
	for {
		select {
		case <-ctx.Done():
			return
		case <-notify:
			project()
		case <-projectorTicker.C:
			project()
		case <-retentionTicker.C:
			applyRetention()
		}
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
