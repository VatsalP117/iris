package api

import (
	"crypto/subtle"
	"net/http"
	"strings"
)

// AccessMode decides who can use the dashboard API. Event ingestion, flag
// evaluation, and health checks have to work for anonymous browsers, so they
// stay open in every mode except AccessPublicDemo.
type AccessMode int

const (
	// AccessPrivate requires the admin token for all analytics and changes.
	AccessPrivate AccessMode = iota
	// AccessPublicDashboard lets anyone view reports. Changes and SQL need the token.
	AccessPublicDashboard
	// AccessLocalDemo leaves the API open for trying Iris with sample data.
	AccessLocalDemo
	// AccessPublicDemo lets anyone explore sample data but rejects all writes.
	AccessPublicDemo
)

// NewAccessMiddleware guards /api/ routes. Anything not listed as public needs
// the token, so new endpoints are private by default.
func NewAccessMiddleware(mode AccessMode, adminToken string, next http.Handler) http.Handler {
	token := strings.TrimSpace(adminToken)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodOptions || !strings.HasPrefix(r.URL.Path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}

		isRead := r.Method == http.MethodGet || r.Method == http.MethodHead
		isQuery := isRead || r.URL.Path == "/api/funnels/query"
		isSQL := r.URL.Path == "/api/sql"
		allowed := r.URL.Path == "/api/config" && isRead

		switch mode {
		case AccessPublicDemo:
			if !isQuery && !isSQL {
				http.Error(w, "This demo is read-only. Install Iris to make changes.", http.StatusForbidden)
				return
			}
			allowed = true
		case AccessLocalDemo:
			allowed = true
		case AccessPublicDashboard:
			allowed = allowed || isPublicAPI(r.URL.Path) || (isQuery && !isSQL)
		default:
			allowed = allowed || isPublicAPI(r.URL.Path)
		}

		if !allowed && !hasBearerToken(r, token) {
			w.Header().Set("Cache-Control", "no-store")
			if token == "" {
				http.Error(w, "Set IRIS_ADMIN_TOKEN to use the dashboard", http.StatusServiceUnavailable)
				return
			}
			http.Error(w, "Enter your admin token to continue", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func isPublicAPI(path string) bool {
	return path == "/api/event" || path == "/api/events" || path == "/api/flags/evaluate"
}

func hasBearerToken(r *http.Request, token string) bool {
	provided, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	return ok && token != "" && subtle.ConstantTimeCompare([]byte(provided), []byte(token)) == 1
}

// ConfigHandler tells the dashboard whether it is running as the public demo.
func ConfigHandler(mode AccessMode) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !requireMethod(w, r, http.MethodGet) {
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"public_demo": mode == AccessPublicDemo})
	}
}
