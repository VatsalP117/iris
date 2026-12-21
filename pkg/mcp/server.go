package mcp

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/VatsalP117/iris/pkg/core"
)

const (
	protocolVersion = "2024-11-05"
	serverName      = "iris-analytics"
	serverVersion   = "3.0.0"
)

type Server struct {
	repo core.EventRepository
}

func NewServer(repo core.EventRepository) *Server {
	return &Server{repo: repo}
}

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      any             `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type rpcResponse struct {
	JSONRPC string    `json:"jsonrpc"`
	ID      any       `json:"id,omitempty"`
	Result  any       `json:"result,omitempty"`
	Error   *rpcError `json:"error,omitempty"`
}

type toolDefinition struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

// ServeStdio serves Model Context Protocol JSON-RPC 2.0 messages over r/w.
func (s *Server) ServeStdio(ctx context.Context, r io.Reader, w io.Writer) error {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	enc := json.NewEncoder(w)

	for scanner.Scan() {
		select {
		case <-ctx.Done():
			return ctx.Err()
		default:
		}
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var req rpcRequest
		if err := json.Unmarshal([]byte(line), &req); err != nil {
			_ = enc.Encode(rpcResponse{
				JSONRPC: "2.0",
				Error:   &rpcError{Code: -32700, Message: "Parse error: " + err.Error()},
			})
			continue
		}
		resp := s.handleRequest(ctx, req)
		if resp != nil {
			if err := enc.Encode(resp); err != nil {
				return err
			}
		}
	}
	return scanner.Err()
}

func (s *Server) handleRequest(ctx context.Context, req rpcRequest) *rpcResponse {
	// Notifications have no ID and expect no response.
	if strings.HasPrefix(req.Method, "notifications/") {
		return nil
	}
	switch req.Method {
	case "initialize":
		return &rpcResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]any{
				"protocolVersion": protocolVersion,
				"capabilities":    map[string]any{"tools": map[string]any{}},
				"serverInfo": map[string]any{
					"name":    serverName,
					"version": serverVersion,
				},
			},
		}
	case "ping":
		return &rpcResponse{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{}}
	case "tools/list":
		return &rpcResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result:  map[string]any{"tools": toolDefinitions()},
		}
	case "tools/call":
		var params struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &params); err != nil {
			return &rpcResponse{
				JSONRPC: "2.0",
				ID:      req.ID,
				Error:   &rpcError{Code: -32602, Message: "Invalid params: " + err.Error()},
			}
		}
		out, isErr := s.callTool(ctx, params.Name, params.Arguments)
		return &rpcResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]any{
				"content": []map[string]any{{"type": "text", "text": out}},
				"isError": isErr,
			},
		}
	default:
		return &rpcResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error:   &rpcError{Code: -32601, Message: "Method not found: " + req.Method},
		}
	}
}

func defaultDateRange(from, to string) (string, string) {
	if from != "" && to != "" {
		return from, to
	}
	now := time.Now().UTC()
	if to == "" {
		to = now.Format("2006-01-02")
	}
	if from == "" {
		from = now.AddDate(0, 0, -29).Format("2006-01-02")
	}
	return from, to
}

func (s *Server) callTool(ctx context.Context, name string, rawArgs json.RawMessage) (string, bool) {
	toJSON := func(v any) (string, bool) {
		b, err := json.MarshalIndent(v, "", "  ")
		if err != nil {
			return err.Error(), true
		}
		return string(b), false
	}

	switch name {
	case "iris_list_sites":
		sites, err := s.repo.GetSites(ctx)
		if err != nil {
			return err.Error(), true
		}
		return toJSON(sites)

	case "iris_get_overview":
		var args struct {
			SiteID   string `json:"site_id"`
			From     string `json:"from"`
			To       string `json:"to"`
			Page     string `json:"page"`
			Referrer string `json:"referrer"`
			Device   string `json:"device"`
		}
		_ = json.Unmarshal(rawArgs, &args)
		if args.SiteID == "" {
			return "site_id is required", true
		}
		from, to := defaultDateRange(args.From, args.To)
		filter := core.QueryFilter{Page: args.Page, Referrer: args.Referrer, Device: args.Device}
		stats, err := s.repo.GetStatsFiltered(ctx, args.SiteID, from, to, filter)
		if err != nil {
			return err.Error(), true
		}
		pages, _ := s.repo.GetTopPagesFiltered(ctx, args.SiteID, from, to, 15, filter)
		referrers, _ := s.repo.GetTopReferrersFiltered(ctx, args.SiteID, from, to, 15, filter)
		devices, _ := s.repo.GetDevicesFiltered(ctx, args.SiteID, from, to, filter)
		return toJSON(map[string]any{
			"site_id":   args.SiteID,
			"window":    map[string]string{"from": from, "to": to},
			"stats":     stats,
			"pages":     pages,
			"referrers": referrers,
			"devices":   devices,
		})

	case "iris_get_vitals":
		var args struct {
			SiteID string `json:"site_id"`
			From   string `json:"from"`
			To     string `json:"to"`
		}
		_ = json.Unmarshal(rawArgs, &args)
		if args.SiteID == "" {
			return "site_id is required", true
		}
		from, to := defaultDateRange(args.From, args.To)
		vitals, err := s.repo.GetVitals(ctx, args.SiteID, from, to)
		if err != nil {
			return err.Error(), true
		}
		score, _ := s.repo.GetPerformanceScore(ctx, args.SiteID, from, to)
		pages, _ := s.repo.GetPagePerformance(ctx, args.SiteID, from, to, 15)
		return toJSON(map[string]any{
			"site_id": args.SiteID,
			"window":  map[string]string{"from": from, "to": to},
			"p75":     vitals,
			"score":   score,
			"pages":   pages,
		})

	case "iris_query_funnel":
		var args core.FunnelQuery
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return err.Error(), true
		}
		if args.SiteID == "" {
			return "site_id is required", true
		}
		args.From, args.To = defaultDateRange(args.From, args.To)
		res, err := s.repo.QueryFunnel(ctx, args)
		if err != nil {
			return err.Error(), true
		}
		return toJSON(res)

	case "iris_get_errors":
		var args struct {
			SiteID string `json:"site_id"`
			From   string `json:"from"`
			To     string `json:"to"`
			Limit  int    `json:"limit"`
		}
		_ = json.Unmarshal(rawArgs, &args)
		if args.SiteID == "" {
			return "site_id is required", true
		}
		from, to := defaultDateRange(args.From, args.To)
		if args.Limit <= 0 {
			args.Limit = 20
		}
		groups, err := s.repo.GetErrorGroups(ctx, args.SiteID, from, to, args.Limit)
		if err != nil {
			return err.Error(), true
		}
		return toJSON(groups)

	case "iris_manage_flags":
		var args struct {
			Action         string `json:"action"` // list, upsert, evaluate
			SiteID         string `json:"site_id"`
			Key            string `json:"key"`
			Name           string `json:"name"`
			Enabled        bool   `json:"enabled"`
			RolloutPercent int    `json:"rollout_percent"`
			DistinctID     string `json:"distinct_id"`
			Pathname       string `json:"pathname"`
		}
		_ = json.Unmarshal(rawArgs, &args)
		if args.SiteID == "" {
			return "site_id is required", true
		}
		switch args.Action {
		case "list", "":
			flags, err := s.repo.ListFeatureFlags(ctx, args.SiteID)
			if err != nil {
				return err.Error(), true
			}
			return toJSON(flags)
		case "upsert":
			flag := &core.FeatureFlag{
				SiteID:         args.SiteID,
				Key:            args.Key,
				Name:           args.Name,
				Enabled:        args.Enabled,
				RolloutPercent: args.RolloutPercent,
			}
			if err := s.repo.UpsertFeatureFlag(ctx, flag); err != nil {
				return err.Error(), true
			}
			return toJSON(flag)
		case "evaluate":
			res, err := s.repo.EvaluateFeatureFlags(ctx, args.SiteID, args.DistinctID, args.Pathname)
			if err != nil {
				return err.Error(), true
			}
			return toJSON(res)
		default:
			return fmt.Sprintf("unknown action %q (use list, upsert, evaluate)", args.Action), true
		}

	case "iris_run_sql":
		var args struct {
			Query   string `json:"query"`
			MaxRows int    `json:"max_rows"`
		}
		_ = json.Unmarshal(rawArgs, &args)
		res, err := s.repo.ExecuteReadOnlySQL(ctx, args.Query, args.MaxRows)
		if err != nil {
			return err.Error(), true
		}
		return toJSON(res)

	default:
		return "unknown tool: " + name, true
	}
}

func toolDefinitions() []toolDefinition {
	return []toolDefinition{
		{
			Name:        "iris_list_sites",
			Description: "List all registered sites in this Iris Analytics SQLite database.",
			InputSchema: map[string]any{"type": "object", "properties": map[string]any{}},
		},
		{
			Name:        "iris_get_overview",
			Description: "Get traffic overview (pageviews, visitors, sessions, bounce rate, avg duration), top pages, referrers, and devices with optional dimension filters.",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"site_id"},
				"properties": map[string]any{
					"site_id":  map[string]any{"type": "string"},
					"from":     map[string]any{"type": "string", "description": "YYYY-MM-DD (defaults to 30 days ago)"},
					"to":       map[string]any{"type": "string", "description": "YYYY-MM-DD (defaults to today)"},
					"page":     map[string]any{"type": "string", "description": "Optional pathname cross-filter"},
					"referrer": map[string]any{"type": "string", "description": "Optional referrer host filter"},
					"device":   map[string]any{"type": "string", "enum": []string{"Mobile", "Tablet", "Desktop"}},
				},
			},
		},
		{
			Name:        "iris_get_vitals",
			Description: "Get real-user Core Web Vitals (p75 LCP, INP, CLS), overall score, and slowest pages to optimize.",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"site_id"},
				"properties": map[string]any{
					"site_id": map[string]any{"type": "string"},
					"from":    map[string]any{"type": "string"},
					"to":      map[string]any{"type": "string"},
				},
			},
		},
		{
			Name:        "iris_query_funnel",
			Description: "Run an ordered multi-step conversion funnel across pageviews and custom events.",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"site_id", "steps"},
				"properties": map[string]any{
					"site_id":        map[string]any{"type": "string"},
					"from":           map[string]any{"type": "string"},
					"to":             map[string]any{"type": "string"},
					"window_minutes": map[string]any{"type": "integer", "default": 30},
					"steps": map[string]any{
						"type": "array",
						"items": map[string]any{
							"type":     "object",
							"required": []string{"type", "match"},
							"properties": map[string]any{
								"type":  map[string]any{"type": "string", "enum": []string{"pageview", "event"}},
								"match": map[string]any{"type": "string"},
								"label": map[string]any{"type": "string"},
							},
						},
					},
				},
			},
		},
		{
			Name:        "iris_get_errors",
			Description: "List top grouped frontend JavaScript exceptions ($exception) with stack trace samples.",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"site_id"},
				"properties": map[string]any{
					"site_id": map[string]any{"type": "string"},
					"from":    map[string]any{"type": "string"},
					"to":      map[string]any{"type": "string"},
					"limit":   map[string]any{"type": "integer", "default": 20},
				},
			},
		},
		{
			Name:        "iris_manage_flags",
			Description: "List, create/toggle, or evaluate Iris feature flags.",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"site_id"},
				"properties": map[string]any{
					"action":          map[string]any{"type": "string", "enum": []string{"list", "upsert", "evaluate"}},
					"site_id":         map[string]any{"type": "string"},
					"key":             map[string]any{"type": "string"},
					"name":            map[string]any{"type": "string"},
					"enabled":         map[string]any{"type": "boolean"},
					"rollout_percent": map[string]any{"type": "integer"},
					"distinct_id":     map[string]any{"type": "string"},
					"pathname":        map[string]any{"type": "string"},
				},
			},
		},
		{
			Name:        "iris_run_sql",
			Description: "Run a read-only SQLite SELECT query (IrisQL) against the Iris database.",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"query"},
				"properties": map[string]any{
					"query":    map[string]any{"type": "string"},
					"max_rows": map[string]any{"type": "integer", "default": 100},
				},
			},
		},
	}
}
