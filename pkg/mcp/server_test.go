package mcp

import (
	"bytes"
	"context"
	"encoding/json"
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
