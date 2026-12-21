package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
	"github.com/VatsalP117/iris/pkg/db"
)

func TestMCPServer_InitializeListAndCallTools(t *testing.T) {
	repo, err := db.NewSqliteDB(filepath.Join(t.TempDir(), "mcp.db"))
	if err != nil {
		t.Fatalf("NewSqliteDB: %v", err)
	}
	defer repo.Close()

	ctx := context.Background()
	if err := repo.CreateSite(ctx, &core.Site{
		ID: "acme", Name: "Acme", Timezone: "UTC", Domains: []string{"acme.dev"},
	}); err != nil {
		t.Fatalf("CreateSite: %v", err)
	}
	if err := repo.Insert(ctx, &core.Event{
		ID: "e1", EventName: "$pageview", SiteID: "acme", Domain: "acme.dev",
		URL: "https://acme.dev/pricing", Pathname: "/pricing", ScreenWidth: 1440,
		SessionID: "s1", VisitorID: "v1", Timestamp: time.Now().UTC(), Properties: map[string]any{},
	}); err != nil {
		t.Fatalf("Insert: %v", err)
	}

	input := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"iris_list_sites","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"iris_get_overview","arguments":{"site_id":"acme"}}}`,
		`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"iris_run_sql","arguments":{"query":"SELECT COUNT(*) AS cnt FROM events"}}}`,
	}, "\n") + "\n"

	var out bytes.Buffer
	srv := NewServer(repo)
	if err := srv.ServeStdio(ctx, strings.NewReader(input), &out); err != nil {
		t.Fatalf("ServeStdio: %v", err)
	}

	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 5 {
		t.Fatalf("expected 5 JSON-RPC responses (notification ignored), got %d:\n%s", len(lines), out.String())
	}

	var listResp rpcResponse
	if err := json.Unmarshal([]byte(lines[1]), &listResp); err != nil {
		t.Fatalf("decode tools/list: %v", err)
	}
	resultMap := listResp.Result.(map[string]any)
	tools := resultMap["tools"].([]any)
	if len(tools) != 7 {
		t.Fatalf("expected 7 MCP tools, got %d", len(tools))
	}

	if !strings.Contains(lines[3], "/pricing") {
		t.Fatalf("expected iris_get_overview output to contain /pricing, got: %s", lines[3])
	}
	if !strings.Contains(lines[4], `\"cnt\"`) || !strings.Contains(lines[4], `"isError":false`) {
		t.Fatalf("expected iris_run_sql output to contain cnt column, got: %s", lines[4])
	}
}

func TestMCPHTTPHandler_AuthDiscoveryAndToolCall(t *testing.T) {
	repo, err := db.NewSqliteDB(filepath.Join(t.TempDir(), "mcp-http.db"))
	if err != nil {
		t.Fatalf("NewSqliteDB: %v", err)
	}
	defer repo.Close()

	ctx := context.Background()
	_ = repo.CreateSite(ctx, &core.Site{ID: "acme", Name: "Acme", Timezone: "UTC", Domains: []string{"acme.dev"}})
	handler := NewServer(repo).HTTPHandler("secret-token")

	// 1. GET /mcp returns discovery JSON
	getReq := httptest.NewRequest(http.MethodGet, "/mcp", nil)
	getRec := httptest.NewRecorder()
	handler(getRec, getReq)
	if getRec.Code != http.StatusOK || !strings.Contains(getRec.Body.String(), "streamable-http") {
		t.Fatalf("GET /mcp failed: %d %s", getRec.Code, getRec.Body.String())
	}

	// 2. POST /mcp without token returns 401
	unauthReq := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`))
	unauthRec := httptest.NewRecorder()
	handler(unauthRec, unauthReq)
	if unauthRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without bearer token, got %d", unauthRec.Code)
	}

	// 3. POST /mcp with Bearer token executes tools/call
	callReq := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"iris_list_sites","arguments":{}}}`))
	callReq.Header.Set("Authorization", "Bearer secret-token")
	callRec := httptest.NewRecorder()
	handler(callRec, callReq)
	if callRec.Code != http.StatusOK || !strings.Contains(callRec.Body.String(), "acme") {
		t.Fatalf("POST /mcp tools/call failed: %d %s", callRec.Code, callRec.Body.String())
	}

	// 4. Notification returns 202 Accepted
	notifReq := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(`{"jsonrpc":"2.0","method":"notifications/initialized"}`))
	notifReq.Header.Set("Authorization", "Bearer secret-token")
	notifRec := httptest.NewRecorder()
	handler(notifRec, notifReq)
	if notifRec.Code != http.StatusAccepted {
		t.Fatalf("expected 202 for notification, got %d", notifRec.Code)
	}
}
