package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAccessMiddleware_Modes(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })
	const token = "secret"

	tests := []struct {
		name   string
		mode   AccessMode
		method string
		path   string
		auth   string
		want   int
	}{
		{"private blocks reads", AccessPrivate, "GET", "/api/overview", "", 401},
		{"private blocks sites", AccessPrivate, "GET", "/api/sites", "", 401},
		{"private blocks live", AccessPrivate, "GET", "/api/live", "", 401},
		{"private blocks sql", AccessPrivate, "POST", "/api/sql", "", 401},
		{"private blocks flag changes", AccessPrivate, "POST", "/api/flags", "", 401},
		{"private blocks unknown routes", AccessPrivate, "GET", "/api/future", "", 401},
		{"private rejects wrong token", AccessPrivate, "GET", "/api/overview", "Bearer nope", 401},
		{"private accepts token", AccessPrivate, "POST", "/api/flags", "Bearer secret", 200},
		{"private keeps ingestion open", AccessPrivate, "POST", "/api/events", "", 200},
		{"private keeps flag evaluation open", AccessPrivate, "GET", "/api/flags/evaluate", "", 200},
		{"private keeps dashboard open", AccessPrivate, "GET", "/", "", 200},
		{"private keeps preflight open", AccessPrivate, "OPTIONS", "/api/overview", "", 200},
		{"public allows reads", AccessPublicDashboard, "GET", "/api/overview", "", 200},
		{"public allows funnel queries", AccessPublicDashboard, "POST", "/api/funnels/query", "", 200},
		{"public blocks sql", AccessPublicDashboard, "POST", "/api/sql", "", 401},
		{"public blocks flag changes", AccessPublicDashboard, "DELETE", "/api/flags", "", 401},
		{"local demo allows changes", AccessLocalDemo, "POST", "/api/flags", "", 200},
		{"public demo allows sql", AccessPublicDemo, "POST", "/api/sql", "", 200},
		{"public demo blocks changes", AccessPublicDemo, "POST", "/api/flags", "", 403},
		{"public demo blocks changes with token", AccessPublicDemo, "POST", "/api/sites", "Bearer secret", 403},
		{"public demo blocks ingestion", AccessPublicDemo, "POST", "/api/event", "", 403},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(test.method, test.path, nil)
			if test.auth != "" {
				request.Header.Set("Authorization", test.auth)
			}
			recorder := httptest.NewRecorder()
			NewAccessMiddleware(test.mode, token, ok).ServeHTTP(recorder, request)
			if recorder.Code != test.want {
				t.Errorf("status = %d, want %d", recorder.Code, test.want)
			}
		})
	}
}

func TestAccessMiddleware_MissingTokenFailsClosed(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })
	request := httptest.NewRequest(http.MethodGet, "/api/overview", nil)
	request.Header.Set("Authorization", "Bearer ")
	recorder := httptest.NewRecorder()
	NewAccessMiddleware(AccessPrivate, "", ok).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want %d", recorder.Code, http.StatusServiceUnavailable)
	}
}
