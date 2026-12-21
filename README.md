# Iris Analytics

**80% of PostHog in a single 13 MB Go + SQLite binary.**

Self-hosted, privacy-first Product OS: web analytics, bounce rate & session duration, click-to-cross-filter, custom events with JSON property breakdowns, multi-step funnels, real-user Core Web Vitals, sub-microsecond feature flags, frontend error tracking, read-only SQL explorer (**IrisQL**), real-time SSE live stream, and a built-in **MCP server** (`iris-server mcp`) — running comfortably on a $5 VPS and backing up with `cp`.

> **Raw facts stay true. Every dashboard view can be rebuilt.**

## What's Inside the Single Binary

- **Go (`net/http`) + SQLite WAL Engine:** Serialized writer, concurrent read pool, in-memory site/domain/timezone & flag caches, hybrid projection fast-path, and deterministic Reliability Lab (`internal/reliability/`).
- **Embedded React Dashboard (`embed.FS`):** Editorial Light + Ink Dark theme, `Cmd+K` command palette, URL-synced deep links, zero external Google Fonts, 9 Product OS views.
- **Embedded Drop-In Tracker (`/t.js`) + npm SDK (`iris-analytics`):** SSR-safe TypeScript SDK with `autocapture` (pageviews, Core Web Vitals, JS errors, rage clicks), declarative `data-iris-event`, batch chunking (`<=50`), offline retry, and `iris.isFeatureEnabled()`.
- **Built-In MCP Server (`iris-server mcp`):** Native JSON-RPC 2.0 stdio MCP server exposing 7 live tools (`iris_list_sites`, `iris_get_overview`, `iris_get_vitals`, `iris_query_funnel`, `iris_get_errors`, `iris_manage_flags`, `iris_run_sql`) for Claude Code, Cursor, and Antigravity.

## Quickstart (60 Seconds)

```bash
IRIS_ADMIN_TOKEN='replace-with-a-long-random-token' docker compose up -d
```

Open `http://localhost:8081` (or register your first site via CLI):

```bash
curl -X POST http://localhost:8081/api/sites \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer replace-with-a-long-random-token' \
  -d '{
    "site_id": "my-app",
    "name": "My App",
    "timezone": "UTC",
    "retention_days": 365,
    "domains": ["localhost", "example.com"]
  }'
```

### Add Tracking (Drop-In Script or npm SDK)

```html
<script defer src="http://localhost:8081/t.js" data-site="my-app" data-errors="true"></script>
```

Or via npm:

```ts
import { Iris } from "iris-analytics";

const iris = new Iris({
  host: "http://localhost:8081",
  siteId: "my-app",
  autocapture: { pageviews: true, webvitals: true, errors: true, rageClicks: true },
  batching: { maxSize: 10, flushInterval: 5000 },
});
iris.start();

iris.track("signup_clicked", { plan: "pro" });
await iris.loadFlags();
if (iris.isFeatureEnabled("new-pricing")) {
  // ...
}
```

## Connect MCP to Your Coding Agent

```json
{
  "mcpServers": {
    "iris": {
      "command": "/path/to/iris-server",
      "args": ["mcp"],
      "env": { "DB_PATH": "/path/to/data/iris.db" }
    }
  }
}
```

## Verified Local Benchmarks (Apple M4)

- **Batched Ingestion (`BenchmarkInsertBatch50`):** `~92,300 events/sec` (`541 µs` per 50-event SQLite WAL batch)
- **Feature Flag Evaluation (`BenchmarkEvaluateFeatureFlags`):** `946 ns/op` (`< 1 µs` from RAM cache)
- **Single Binary Size:** `13 MB` (Go server + React dashboard + `/t.js` + MCP server)

## Project Docs

- Architecture & Engineering Handbook: [`docs/PROJECT_HANDBOOK.md`](docs/PROJECT_HANDBOOK.md)
- v2/v3 Data Architecture: [`docs/09_V2_DATA_ARCHITECTURE.md`](docs/09_V2_DATA_ARCHITECTURE.md)
- Releasing npm packages: [`docs/RELEASING.md`](docs/RELEASING.md)
